import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { authenticate } from "../middleware/auth";
import { auditInterceptor } from "../middleware/auditInterceptor";
import { requirePermission } from "../middleware/rbac";
import { processImages, removeImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { D, retryUnique } from "../utils/stock";
import { optStr } from "./crud";

export const cmsRouter = Router();

const DEFAULT_WA_TEMPLATE =
  "Halo {storeName}, saya ingin konfirmasi pesanan web:\nNo. Order: {orderNo}\nNama: {customerName}\nNo. HP: {customerPhone}\n\nDaftar Barang:\n{items}\n\nEstimasi Total: {total}\nCatatan: {note}";

function normalizeWaPhone(raw?: string | null) {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  if (digits.startsWith("8")) return `62${digits}`;
  return digits;
}

function formatRupiah(n: number) {
  return `Rp ${Math.round(n).toLocaleString("id-ID")}`;
}

function buildWaMessage(
  template: string,
  vars: Record<"storeName" | "orderNo" | "customerName" | "customerPhone" | "items" | "total" | "note", string>
) {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{${k}}`, v);
  }
  return out;
}

async function nextWebOrderNo(tx: Prisma.TransactionClient) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const prefix = `WEB-${ymd}-`;
  const last = await tx.webOrder.findFirst({
    where: { orderNo: { startsWith: prefix } },
    orderBy: { orderNo: "desc" },
    select: { orderNo: true },
  });
  const seq = last ? parseInt(last.orderNo.slice(prefix.length), 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

/* ============================== PUBLIK (FRONT STORE) ============================== */
cmsRouter.get(
  "/public",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const itemTypeId = String(req.query.itemTypeId ?? "").trim();

    const [store, banners, itemTypes, products] = await Promise.all([
      prisma.storeSetting.findUnique({ where: { id: 1 } }),
      prisma.cmsBanner.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      }),
      prisma.itemType.findMany({ orderBy: { name: "asc" } }),
      prisma.item.findMany({
        where: {
          status: "READY",
          stock: { gt: 0 },
          cmsVisible: true,
          ...(itemTypeId ? { itemTypeId } : {}),
          ...(q
            ? {
                OR: [
                  { series: { contains: q } },
                  { code: { contains: q } },
                  { itemType: { name: { contains: q } } },
                  { purity: { code: { contains: q } } },
                ],
              }
            : {}),
        },
        include: {
          itemType: { select: { id: true, name: true } },
          purity: { select: { id: true, code: true, sellPrice: true, laborPerGram: true } },
          branch: { select: { id: true, name: true } },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 120,
      }),
    ]);

    res.json({
      success: true,
      data: {
        cmsEnabled: Boolean(store?.cmsEnabled),
        cmsTitle: store?.cmsTitle ?? store?.name ?? "Toko Emas",
        cmsSubtitle: store?.cmsSubtitle ?? "Koleksi Perhiasan Emas Pilihan",
        store: store
          ? {
              name: store.name,
              address: store.address,
              phone: store.phone,
              email: store.email,
              sidebarLogo: store.sidebarLogo,
              loginLogo: store.loginLogo,
              favicon: store.favicon,
            }
          : null,
        banners,
        itemTypes,
        products,
      },
    });
  })
);

const publicOrderBody = z.object({
  customerName: z.string().trim().min(1, "Nama wajib diisi").max(150),
  customerPhone: z.string().trim().min(6, "No. HP/WhatsApp minimal 6 digit").max(30),
  note: optStr(255),
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        qty: z.coerce.number().int().min(1),
      })
    )
    .min(1, "Keranjang masih kosong"),
});

cmsRouter.post(
  "/public/orders",
  validate({ body: publicOrderBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof publicOrderBody>;
    if (new Set(b.items.map((i) => i.itemId)).size !== b.items.length) {
      throw new HttpError(422, "Barang yang sama muncul lebih dari sekali");
    }

    const store = await prisma.storeSetting.findUnique({ where: { id: 1 } });
    if (!store?.cmsEnabled) throw new HttpError(403, "Front Store CMS sedang nonaktif");

    const order = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const orderNo = await nextWebOrderNo(tx);
        let estimatedTotal = D(0);
        const lineCreates: Prisma.WebOrderItemCreateWithoutWebOrderInput[] = [];

        for (const l of b.items) {
          const item = await tx.item.findUnique({ where: { id: l.itemId }, include: { purity: true } });
          if (!item || item.status !== "READY" || !item.cmsVisible) {
            throw new HttpError(404, "Salah satu produk tidak tersedia");
          }
          if (item.stock < l.qty) {
            throw new HttpError(409, `Stok ${item.series} tersisa ${item.stock}`);
          }

          const pricePerGram = D(item.purity.sellPrice);
          const labor = D(item.purity.laborPerGram ?? 0).mul(item.weight).mul(l.qty).toDecimalPlaces(2);
          const subtotal = pricePerGram.mul(item.weight).mul(l.qty).add(labor).toDecimalPlaces(2);
          estimatedTotal = estimatedTotal.add(subtotal);

          lineCreates.push({
            item: { connect: { id: item.id } },
            qty: l.qty,
            weight: item.weight,
            pricePerGram,
            labor,
            subtotal,
          });
        }

        // Hubungkan dengan customer jika no HP sudah terdaftar, atau buat baru dengan tipe UMUM
        const cleanPhone = b.customerPhone.trim();
        let customer = await tx.customer.findFirst({ where: { phone: cleanPhone } });
        if (!customer) {
          const umumType =
            (await tx.customerType.findFirst({ where: { code: "UMUM" } })) ??
            (await tx.customerType.findFirst({ where: { isMember: false } })) ??
            (await tx.customerType.findFirst());
          if (umumType) {
            customer = await tx.customer.create({
              data: {
                name: b.customerName.trim(),
                phone: cleanPhone,
                customerTypeId: umumType.id,
              },
            });
          }
        }

        return tx.webOrder.create({
          data: {
            orderNo,
            customerId: customer?.id ?? null,
            customerName: b.customerName.trim(),
            customerPhone: cleanPhone,
            note: b.note ?? null,
            estimatedTotal: estimatedTotal.toDecimalPlaces(2),
            status: "BARU",
            items: { create: lineCreates },
          },
          include: {
            items: { include: { item: { include: { purity: true, itemType: true } } } },
          },
        });
      })
    );

    const itemsText = order.items
      .map(
        (it, idx) =>
          `${idx + 1}. ${it.item.series} (${it.item.purity.code}, ${Number(it.weight)}g) x${it.qty}\n   Harga: ${formatRupiah(Number(it.pricePerGram))}/gr | Ongkos: ${formatRupiah(Number(it.labor))} | Subtotal: ${formatRupiah(Number(it.subtotal))}`
      )
      .join("\n");

    const waText = buildWaMessage(store.waTemplate || DEFAULT_WA_TEMPLATE, {
      storeName: store.name,
      orderNo: order.orderNo,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      items: itemsText,
      total: formatRupiah(Number(order.estimatedTotal)),
      note: order.note || "-",
    });

    const ownerPhone = normalizeWaPhone(store.phone);
    const waUrl = ownerPhone ? `https://wa.me/${ownerPhone}?text=${encodeURIComponent(waText)}` : "";

    res.status(201).json({
      success: true,
      data: { order, waUrl, waText, ownerPhone },
    });
  })
);

/* ============================== ADMIN CMS (TERPROTEKSI) ============================== */
cmsRouter.use(authenticate, auditInterceptor);

// 1. Pengaturan Front Store (ON/OFF)
cmsRouter.get(
  "/settings",
  requirePermission("/cms/pengaturan"),
  asyncHandler(async (_req, res) => {
    const s = await prisma.storeSetting.findUnique({ where: { id: 1 } });
    res.json({
      success: true,
      data: {
        cmsEnabled: Boolean(s?.cmsEnabled),
        cmsTitle: s?.cmsTitle ?? "",
        cmsSubtitle: s?.cmsSubtitle ?? "",
      },
    });
  })
);

cmsRouter.put(
  "/settings",
  requirePermission("/cms/pengaturan"),
  validate({
    body: z.object({
      cmsEnabled: z.coerce.boolean(),
      cmsTitle: optStr(150),
      cmsSubtitle: optStr(255),
    }),
  }),
  asyncHandler(async (req, res) => {
    const s = await prisma.storeSetting.upsert({
      where: { id: 1 },
      update: req.body,
      create: { id: 1, name: "Toko Emas", ...req.body },
    });
    res.json({
      success: true,
      data: { cmsEnabled: s.cmsEnabled, cmsTitle: s.cmsTitle ?? "", cmsSubtitle: s.cmsSubtitle ?? "" },
    });
  })
);

// 2. Banner Carousel
cmsRouter.get(
  "/banners",
  requirePermission("/cms/banner"),
  asyncHandler(async (_req, res) => {
    const banners = await prisma.cmsBanner.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] });
    res.json({ success: true, data: banners });
  })
);

const bannerBody = z.object({
  title: optStr(150),
  subtitle: optStr(255),
  linkUrl: optStr(255),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.union([z.boolean(), z.string()]).transform((v) => v === true || v === "true" || v === "1"),
});

cmsRouter.post(
  "/banners",
  requirePermission("/cms/banner"),
  uploadMemory.single("image"),
  processImages("cms"),
  validate({ body: bannerBody }),
  asyncHandler(async (req, res) => {
    const saved = (req as any).savedImages as Record<string, string>;
    if (!saved?.image) throw new HttpError(400, "Gambar banner wajib diupload");
    const banner = await prisma.cmsBanner.create({
      data: { ...req.body, image: saved.image },
    });
    res.status(201).json({ success: true, data: banner });
  })
);

cmsRouter.put(
  "/banners/:id",
  requirePermission("/cms/banner"),
  uploadMemory.single("image"),
  processImages("cms"),
  validate({ body: bannerBody }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const old = await prisma.cmsBanner.findUnique({ where: { id } });
    if (!old) throw new HttpError(404, "Banner tidak ditemukan");
    const saved = (req as any).savedImages as Record<string, string>;
    const banner = await prisma.cmsBanner.update({
      where: { id },
      data: { ...req.body, ...(saved?.image ? { image: saved.image } : {}) },
    });
    if (saved?.image) await removeImage(old.image);
    res.json({ success: true, data: banner });
  })
);

cmsRouter.delete(
  "/banners/:id",
  requirePermission("/cms/banner"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const old = await prisma.cmsBanner.findUnique({ where: { id } });
    if (!old) throw new HttpError(404, "Banner tidak ditemukan");
    await prisma.cmsBanner.delete({ where: { id } });
    await removeImage(old.image);
    res.json({ success: true });
  })
);

// 3. Produk Front Store (default tampil, bisa toggle tampil/sembunyi)
cmsRouter.get(
  "/products",
  requirePermission("/cms/produk"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const visible = String(req.query.visible ?? "");
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));

    const where: Prisma.ItemWhereInput = {
      status: "READY",
      ...(visible === "true" ? { cmsVisible: true } : visible === "false" ? { cmsVisible: false } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q } },
              { series: { contains: q } },
              { itemType: { name: { contains: q } } },
              { purity: { code: { contains: q } } },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.item.findMany({
        where,
        include: {
          itemType: { select: { name: true } },
          purity: { select: { code: true, sellPrice: true } },
          branch: { select: { name: true } },
        },
        orderBy: [{ cmsVisible: "desc" }, { updatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.item.count({ where }),
    ]);

    res.json({ success: true, data, meta: { page, pageSize, total } });
  })
);

cmsRouter.patch(
  "/products/:id",
  requirePermission("/cms/produk"),
  validate({ body: z.object({ cmsVisible: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const item = await prisma.item.update({
      where: { id },
      data: { cmsVisible: req.body.cmsVisible },
    });
    res.json({ success: true, data: item });
  })
);

// 4. CRM -> WhatsApp Template
cmsRouter.get(
  "/wa-template",
  requirePermission("/crm/whatsapp-template"),
  asyncHandler(async (_req, res) => {
    const s = await prisma.storeSetting.findUnique({ where: { id: 1 } });
    res.json({
      success: true,
      data: {
        waTemplate: s?.waTemplate ?? DEFAULT_WA_TEMPLATE,
        ownerPhone: s?.phone ?? "",
        storeName: s?.name ?? "Toko Emas",
      },
    });
  })
);

cmsRouter.put(
  "/wa-template",
  requirePermission("/crm/whatsapp-template"),
  validate({ body: z.object({ waTemplate: z.string().trim().min(1, "Template wajib diisi").max(4000) }) }),
  asyncHandler(async (req, res) => {
    const s = await prisma.storeSetting.upsert({
      where: { id: 1 },
      update: { waTemplate: req.body.waTemplate },
      create: { id: 1, name: "Toko Emas", waTemplate: req.body.waTemplate },
    });
    res.json({ success: true, data: { waTemplate: s.waTemplate } });
  })
);

// 5. Transaksi Web (Daftar Pesanan dari Front Store + link ke POS)
cmsRouter.get(
  "/orders",
  requirePermission("/penjualan/web"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const status = String(req.query.status ?? "").trim();
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));

    const where: Prisma.WebOrderWhereInput = {
      ...(status ? { status: status as any } : {}),
      ...(q
        ? {
            OR: [
              { orderNo: { contains: q } },
              { customerName: { contains: q } },
              { customerPhone: { contains: q } },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.webOrder.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, phone: true, memberNo: true } },
          sale: { select: { id: true, invoiceNo: true } },
          items: {
            include: {
              item: {
                include: {
                  purity: { select: { code: true, sellPrice: true, laborPerGram: true } },
                  itemType: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.webOrder.count({ where }),
    ]);

    res.json({ success: true, data, meta: { page, pageSize, total } });
  })
);

cmsRouter.get(
  "/orders/:id",
  asyncHandler(async (req, res) => {
    const perms = req.user?.permissions ?? [];
    if (!perms.includes("/penjualan/web") && !perms.includes("/pos")) {
      throw new HttpError(403, "Anda tidak memiliki akses ke pesanan web");
    }
    const order = await prisma.webOrder.findUnique({
      where: { id: String(req.params.id) },
      include: {
        customer: { select: { id: true, name: true, phone: true, memberNo: true, customerType: { select: { name: true } } } },
        sale: { select: { id: true, invoiceNo: true } },
        items: {
          include: {
            item: {
              include: {
                purity: true,
                itemType: true,
                branch: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!order) throw new HttpError(404, "Pesanan web tidak ditemukan");
    res.json({ success: true, data: order });
  })
);

cmsRouter.patch(
  "/orders/:id",
  requirePermission("/penjualan/web"),
  validate({
    body: z.object({
      status: z.enum(["BARU", "DIPROSES_POS", "SELESAI", "BATAL"]).optional(),
      customerId: z.string().nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const updated = await prisma.webOrder.update({
      where: { id },
      data: req.body,
      include: {
        customer: { select: { id: true, name: true, phone: true, memberNo: true } },
      },
    });
    res.json({ success: true, data: updated });
  })
);
