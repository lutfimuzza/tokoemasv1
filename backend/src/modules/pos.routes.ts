import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { saveImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { nextInvoiceNo, nextItemCode } from "../utils/codegen";
import { adjustStock, D, findOrCreateItemInStatus, retryUnique } from "../utils/stock";
import { optStr } from "./crud";

export const posRouter = Router();
posRouter.use(requirePermission("/pos"));

const requireOpenCashShift = asyncHandler(async (req, _res, next) => {
  const branchId = await getWriteBranchId(req);
  const shift = await prisma.cashShift.findFirst({
    where: { branchId, status: "OPEN" },
    select: { id: true },
  });
  if (!shift) throw new HttpError(409, "Kasir belum dibuka. Buka kasir terlebih dahulu sebelum transaksi POS.");
  next();
});

const money = (n: Prisma.Decimal) => n.toDecimalPlaces(2);
const num = (min = 0) => z.coerce.number().min(min);
const TARGET = z.enum(["CUCI_POLES", "LEBUR"]);

const saleInclude = {
  branch: { select: { id: true, code: true, name: true } },
  customer: { select: { id: true, name: true, memberNo: true } },
  user: { select: { name: true } },
  paymentMethod: true,
  bank: true,
  items: { include: { item: { select: { image: true, itemType: { select: { name: true } } } } } },
} satisfies Prisma.SaleInclude;

const purchaseInclude = {
  branch: { select: { id: true, code: true, name: true } },
  purchaseType: true,
  supplier: { select: { id: true, code: true, name: true } },
  customer: { select: { id: true, name: true } },
  user: { select: { name: true } },
  items: true,
} satisfies Prisma.PurchaseInclude;

/* ============================== UPLOAD FOTO PENJUALAN ============================== */
posRouter.post(
  "/upload-photo",
  uploadMemory.single("photo"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, "File foto tidak ditemukan");
    const url = await saveImage(req.file, { folder: "sales" });
    res.json({ success: true, data: { url } });
  })
);

/* ============================== MODE PENJUALAN ============================== */
const saleBody = z.object({
  customerId: z.string().optional().nullable(),
  webOrderId: z.string().optional().nullable(),
  paymentMethodId: z.string().min(1, "Pilih metode pembayaran"),
  bankId: z.string().optional().nullable(),
  paidAmount: num().optional(),
  note: optStr(255),
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        qty: z.coerce.number().int().min(1),
        pricePerGram: z.coerce.number().positive("Harga per gram harus lebih dari 0").optional(),
        labor: num().default(0),
        discount: num().default(0),
        image: optStr(255),
      })
    )
    .min(1, "Keranjang kosong"),
});

posRouter.post(
  "/sale",
  requireOpenCashShift,
  validate({ body: saleBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof saleBody>;
    if (new Set(b.items.map((i) => i.itemId)).size !== b.items.length) throw new HttpError(422, "Barang yang sama muncul lebih dari sekali");
    const branchId = await getWriteBranchId(req);

    const sale = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const pm = await tx.paymentMethod.findUnique({ where: { id: b.paymentMethodId } });
        if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
        if (pm.type === "BANK" && !b.bankId) throw new HttpError(422, "Pilih bank untuk pembayaran ini");

        const invoiceNo = await nextInvoiceNo(tx, "sale");
        let subtotal = D(0);
        let discount = D(0);
        let total = D(0);
        const lines: Prisma.SaleItemCreateWithoutSaleInput[] = [];
        const moves: { itemId: string; qty: number; weight: Prisma.Decimal.Value }[] = [];

        for (const l of b.items) {
          const item = await tx.item.findUnique({ where: { id: l.itemId }, include: { purity: true } });
          if (!item) throw new HttpError(404, "Barang tidak ditemukan");
          if (item.branchId && item.branchId !== branchId) throw new HttpError(403, `${item.code} bukan stok cabang ini`);
          if (item.status !== "READY") throw new HttpError(409, `${item.code} bukan stok etalase (READY)`);
          await adjustStock(tx, item.id, -l.qty); // atomik; gagal bila stok kurang

          const price = l.pricePerGram === undefined ? item.purity.sellPrice : D(l.pricePerGram);
          const lineSub = money(D(price).mul(item.weight).mul(l.qty).add(l.labor));
          const lineTotal = lineSub.sub(l.discount);
          if (lineTotal.lt(0)) throw new HttpError(422, `Diskon ${item.code} melebihi subtotal`);

          subtotal = subtotal.add(lineSub);
          discount = discount.add(l.discount);
          total = total.add(lineTotal);
          moves.push({ itemId: item.id, qty: l.qty, weight: item.weight });
          lines.push({
            item: { connect: { id: item.id } },
            series: item.series,
            itemCode: item.code,
            purityCode: item.purity.code,
            image: l.image || null,
            weight: item.weight,
            qty: l.qty,
            pricePerGram: price,
            labor: l.labor,
            discount: l.discount,
            subtotal: lineSub,
            total: lineTotal,
          });
        }

        const created = await tx.sale.create({
          data: {
            branchId,
            invoiceNo,
            customerId: b.customerId || null,
            userId: req.user!.id,
            paymentMethodId: pm.id,
            bankId: pm.type === "BANK" ? b.bankId : null,
            subtotal,
            discount,
            total,
            paidAmount: b.paidAmount ?? total,
            note: b.note,
            items: { create: lines },
          },
          include: saleInclude,
        });
        await tx.stockMovement.createMany({
          data: moves.map((m) => ({
            branchId, itemId: m.itemId, type: "PENJUALAN" as const, qty: m.qty, weightDelta: D(m.weight).mul(m.qty).negated(), fromStatus: "READY" as const,
            refType: "SALE", refId: created.id, userId: req.user!.id,
          })),
        });
        if (b.webOrderId) {
          await tx.webOrder.updateMany({
            where: { id: b.webOrderId },
            data: { status: "SELESAI", saleId: created.id, ...(b.customerId ? { customerId: b.customerId } : {}) },
          });
        }
        return created;
      })
    );
    res.status(201).json({ success: true, data: sale });
  })
);

/* ============================== MODE BUYBACK ============================== */
/** Cari / scan No. Faktur Penjualan: kembalikan item + sisa qty yang masih bisa di-buyback. */
posRouter.get(
  "/sale-lookup",
  asyncHandler(async (req, res) => {
    const no = String(req.query.invoiceNo ?? "").trim();
    if (!no) throw new HttpError(422, "No. faktur wajib diisi");
    const branchId = getReadBranchId(req);
    const sale = await prisma.sale.findFirst({
      where: { invoiceNo: no, ...(branchId ? { branchId } : {}) },
      include: {
        customer: { select: { id: true, name: true, memberNo: true } },
        user: { select: { name: true } },
        paymentMethod: { select: { name: true } },
        items: {
          include: {
            item: { select: { image: true, itemType: { select: { name: true } }, purity: { select: { code: true, sellPrice: true } } } },
            buybackItems: { select: { qty: true } },
          },
        },
      },
    });
    if (!sale) throw new HttpError(404, "Faktur tidak ditemukan");
    const items = sale.items.map(({ buybackItems, ...si }) => {
      const boughtBackQty = buybackItems.reduce((s, x) => s + x.qty, 0);
      return { ...si, boughtBackQty, remaining: si.qty - boughtBackQty };
    });
    res.json({ success: true, data: { ...sale, items } });
  })
);

const buybackBody = z.object({
  note: optStr(255),
  items: z
    .array(z.object({ saleItemId: z.string().min(1), qty: z.coerce.number().int().min(1), buyPricePerGram: num(), deduction: num().default(0), targetStatus: TARGET.default("CUCI_POLES") }))
    .min(1, "Pilih minimal satu barang"),
});

posRouter.post(
  "/buyback",
  requireOpenCashShift,
  validate({ body: buybackBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof buybackBody>;
    if (new Set(b.items.map((i) => i.saleItemId)).size !== b.items.length) throw new HttpError(422, "Item faktur muncul lebih dari sekali");
    const branchId = await getWriteBranchId(req);

    const purchase = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const ptype = await tx.purchaseType.findFirst({ where: { mode: "BUYBACK" } });
        if (!ptype) throw new HttpError(422, "Master Jenis Pembelian dengan mode Buyback belum dibuat");

        const saleItems = await tx.saleItem.findMany({
          where: { id: { in: b.items.map((i) => i.saleItemId) } },
          include: { sale: true, item: { include: { purity: true, itemType: true } }, buybackItems: { select: { qty: true } } },
        });
        if (saleItems.length !== b.items.length) throw new HttpError(404, "Item faktur tidak ditemukan");
        const saleIds = new Set(saleItems.map((s) => s.saleId));
        if (saleIds.size > 1) throw new HttpError(422, "Buyback hanya untuk satu faktur penjualan per transaksi");
        if (saleItems[0].sale.branchId && saleItems[0].sale.branchId !== branchId)
          throw new HttpError(403, "Faktur penjualan bukan milik cabang ini");
        const customerId = saleItems[0].sale.customerId;

        const invoiceNo = await nextInvoiceNo(tx, "purchase");
        let totalQty = 0;
        let totalWeight = D(0);
        let totalPrice = D(0);
        const lines: Prisma.PurchaseItemUncheckedCreateWithoutPurchaseInput[] = [];
        const moves: { itemId: string; qty: number; weight: Prisma.Decimal.Value; toStatus: "CUCI_POLES" | "LEBUR" }[] = [];

        for (const l of b.items) {
          const si = saleItems.find((s) => s.id === l.saleItemId)!;
          const remaining = si.qty - si.buybackItems.reduce((s, x) => s + x.qty, 0);
          if (l.qty > remaining) throw new HttpError(409, `${si.itemCode}: sisa yang bisa di-buyback hanya ${remaining}`);

          const sub = money(D(l.buyPricePerGram).mul(si.weight).mul(l.qty).sub(l.deduction));
          if (sub.lt(0)) throw new HttpError(422, `Potongan ${si.itemCode} melebihi harga beli`);

          // Barang buyback masuk ke penampungan (status CUCI_POLES/LEBUR) dengan auto-merge jika seri/kadar/berat sama.
          const newItem = await findOrCreateItemInStatus(tx, {
            branchId,
            series: si.item.series,
            itemTypeId: si.item.itemTypeId,
            purityId: si.item.purityId,
            weight: si.weight,
            qty: l.qty,
            status: l.targetStatus,
            image: si.item.image,
          });
          totalQty += l.qty;
          totalWeight = totalWeight.add(D(si.weight).mul(l.qty));
          totalPrice = totalPrice.add(sub);
          moves.push({ itemId: newItem.id, qty: l.qty, weight: si.weight, toStatus: l.targetStatus });
          lines.push({
            itemId: newItem.id,
            refSaleItemId: si.id,
            weight: si.weight,
            qty: l.qty,
            buyPricePerGram: l.buyPricePerGram,
            deduction: l.deduction,
            subtotal: sub,
            targetStatus: l.targetStatus,
          });
        }

        const created = await tx.purchase.create({
          data: {
            branchId,
            invoiceNo,
            purchaseTypeId: ptype.id,
            customerId,
            userId: req.user!.id,
            totalQty,
            totalWeight,
            totalPrice,
            note: b.note,
            items: { create: lines },
          },
          include: purchaseInclude,
        });
        await tx.stockMovement.createMany({
          data: moves.map((m) => ({
            branchId, itemId: m.itemId, type: "PEMBELIAN" as const, qty: m.qty, weightDelta: D(m.weight).mul(m.qty), toStatus: m.toStatus,
            refType: "PURCHASE", refId: created.id, userId: req.user!.id,
          })),
        });
        return created;
      })
    );
    res.status(201).json({ success: true, data: purchase });
  })
);

/* ============================== MODE BUYBACK NOTA LAMA ============================== */
const buybackManualBody = z.object({
  customerId: z.string().optional().nullable(),
  oldInvoiceNo: optStr(60),
  note: optStr(255),
  items: z
    .array(
      z.object({
        series: z.string().trim().min(1, "Seri wajib diisi").max(100),
        itemTypeId: z.string().min(1),
        purityId: z.string().min(1),
        weight: z.coerce.number().positive(),
        qty: z.coerce.number().int().min(1),
        buyPricePerGram: num(),
        deduction: num().default(0),
        targetStatus: TARGET.default("CUCI_POLES"),
      })
    )
    .min(1, "Tambahkan minimal satu barang"),
});

posRouter.post(
  "/buyback-manual",
  requireOpenCashShift,
  validate({ body: buybackManualBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof buybackManualBody>;
    const branchId = await getWriteBranchId(req);
    const purchase = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const ptype = await tx.purchaseType.findFirst({ where: { mode: "BUYBACK" } });
        if (!ptype) throw new HttpError(422, "Master Jenis Pembelian dengan mode Buyback belum dibuat");

        const invoiceNo = await nextInvoiceNo(tx, "purchase");
        let totalQty = 0;
        let totalWeight = D(0);
        let totalPrice = D(0);
        const lines: Prisma.PurchaseItemUncheckedCreateWithoutPurchaseInput[] = [];
        const moves: { itemId: string; qty: number; weight: Prisma.Decimal.Value; toStatus: "CUCI_POLES" | "LEBUR" }[] = [];

        for (const l of b.items) {
          const [purity, type] = await Promise.all([
            tx.purity.findUnique({ where: { id: l.purityId } }),
            tx.itemType.findUnique({ where: { id: l.itemTypeId } }),
          ]);
          if (!purity || !type) throw new HttpError(422, "Kadar atau jenis barang tidak ditemukan");
          const sub = money(D(l.buyPricePerGram).mul(l.weight).mul(l.qty).sub(l.deduction));
          if (sub.lt(0)) throw new HttpError(422, `Potongan ${l.series} melebihi harga beli`);

          const code = await nextItemCode(tx, purity.code, type.code);
          const item = await tx.item.create({
            data: {
              branchId,
              code,
              series: l.series,
              itemTypeId: l.itemTypeId,
              purityId: l.purityId,
              weight: l.weight,
              stock: l.qty,
              totalWeight: D(l.weight).mul(l.qty),
              status: l.targetStatus,
            },
          });
          totalQty += l.qty;
          totalWeight = totalWeight.add(D(l.weight).mul(l.qty));
          totalPrice = totalPrice.add(sub);
          moves.push({ itemId: item.id, qty: l.qty, weight: l.weight, toStatus: l.targetStatus });
          lines.push({
            itemId: item.id,
            weight: l.weight,
            qty: l.qty,
            buyPricePerGram: l.buyPricePerGram,
            deduction: l.deduction,
            subtotal: sub,
            targetStatus: l.targetStatus,
          });
        }

        const fullNote = [b.oldInvoiceNo ? `Nota Lama: ${b.oldInvoiceNo}` : null, b.note].filter(Boolean).join(" · ") || null;
        const created = await tx.purchase.create({
          data: {
            branchId,
            invoiceNo,
            purchaseTypeId: ptype.id,
            customerId: b.customerId || null,
            userId: req.user!.id,
            totalQty,
            totalWeight,
            totalPrice,
            note: fullNote,
            items: { create: lines },
          },
          include: purchaseInclude,
        });
        await tx.stockMovement.createMany({
          data: moves.map((m) => ({
            branchId,
            itemId: m.itemId,
            type: "PEMBELIAN" as const,
            qty: m.qty,
            weightDelta: D(m.weight).mul(m.qty),
            toStatus: m.toStatus,
            refType: "PURCHASE",
            refId: created.id,
            note: b.oldInvoiceNo ? `Buyback Nota Lama (${b.oldInvoiceNo})` : "Buyback Nota Lama",
            userId: req.user!.id,
          })),
        });
        return created;
      })
    );
    res.status(201).json({ success: true, data: purchase });
  })
);

/* ============================== MODE PEMBELIAN BARANG LAIN ============================== */
const otherBody = z.object({
  customerId: z.string().optional().nullable(),
  note: optStr(255),
  items: z
    .array(
      z.object({
        series: z.string().trim().min(1, "Seri wajib diisi").max(100),
        itemTypeId: z.string().min(1),
        purityId: z.string().min(1),
        weight: z.coerce.number().positive(),
        qty: z.coerce.number().int().min(1),
        buyPricePerGram: num(),
        labor: num().default(0),
        deduction: num().default(0),
        targetStatus: TARGET.default("CUCI_POLES"),
      })
    )
    .min(1, "Tambahkan minimal satu barang"),
});

posRouter.post(
  "/purchase-other",
  requireOpenCashShift,
  validate({ body: otherBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof otherBody>;
    const branchId = await getWriteBranchId(req);
    const purchase = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const ptype = await tx.purchaseType.findFirst({ where: { mode: "BARANG_LUAR" } });
        if (!ptype) throw new HttpError(422, "Master Jenis Pembelian dengan mode Barang Luar belum dibuat");

        const invoiceNo = await nextInvoiceNo(tx, "purchase");
        let totalQty = 0;
        let totalWeight = D(0);
        let totalPrice = D(0);
        const lines: Prisma.PurchaseItemUncheckedCreateWithoutPurchaseInput[] = [];
        const moves: { itemId: string; qty: number; weight: Prisma.Decimal.Value; toStatus: "CUCI_POLES" | "LEBUR" }[] = [];

        for (const l of b.items) {
          const [purity, type] = await Promise.all([
            tx.purity.findUnique({ where: { id: l.purityId } }),
            tx.itemType.findUnique({ where: { id: l.itemTypeId } }),
          ]);
          if (!purity || !type) throw new HttpError(422, "Kadar atau jenis barang tidak ditemukan");
          const sub = money(D(l.buyPricePerGram).mul(l.weight).mul(l.qty).sub(l.deduction));
          if (sub.lt(0)) throw new HttpError(422, `Potongan ${l.series} melebihi harga beli`);

          const code = await nextItemCode(tx, purity.code, type.code);
          const item = await tx.item.create({
            data: {
              branchId, code, series: l.series, itemTypeId: l.itemTypeId, purityId: l.purityId,
              weight: l.weight, stock: l.qty, totalWeight: D(l.weight).mul(l.qty), status: l.targetStatus,
            },
          });
          totalQty += l.qty;
          totalWeight = totalWeight.add(D(l.weight).mul(l.qty));
          totalPrice = totalPrice.add(sub);
          moves.push({ itemId: item.id, qty: l.qty, weight: l.weight, toStatus: l.targetStatus });
          lines.push({
            itemId: item.id, weight: l.weight, qty: l.qty, buyPricePerGram: l.buyPricePerGram,
            deduction: l.deduction, subtotal: sub, targetStatus: l.targetStatus,
          });
        }

        const created = await tx.purchase.create({
          data: {
            branchId, invoiceNo, purchaseTypeId: ptype.id, customerId: b.customerId || null, userId: req.user!.id,
            totalQty, totalWeight, totalPrice, note: b.note, items: { create: lines },
          },
          include: purchaseInclude,
        });
        await tx.stockMovement.createMany({
          data: moves.map((m) => ({
            branchId, itemId: m.itemId, type: "PEMBELIAN" as const, qty: m.qty, weightDelta: D(m.weight).mul(m.qty), toStatus: m.toStatus,
            refType: "PURCHASE", refId: created.id, userId: req.user!.id,
          })),
        });
        return created;
      })
    );
    res.status(201).json({ success: true, data: purchase });
  })
);

/* ============================== MODE PEMBELIAN SUPPLIER ============================== */
const supplierBody = z.object({
  supplierId: z.string().min(1, "Pilih supplier"),
  note: optStr(255),
  items: z
    .array(
      z.object({
        itemId: z.string().optional().nullable(), // jika diisi: restok barang existing
        series: z.string().trim().max(100).optional(),
        itemTypeId: z.string().optional(),
        purityId: z.string().optional(),
        weight: z.coerce.number().positive().optional(),
        qty: z.coerce.number().int().min(1),
        buyPricePerGram: num(),
        labor: num().default(0),
        deduction: num().default(0),
        targetStatus: z.enum(["READY", "CUCI_POLES", "LEBUR"]).default("READY"),
      })
    )
    .min(1, "Tambahkan minimal satu barang"),
});

posRouter.post(
  "/purchase-supplier",
  requireOpenCashShift,
  validate({ body: supplierBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof supplierBody>;
    const branchId = await getWriteBranchId(req);

    const purchase = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const [ptype, supplier] = await Promise.all([
          tx.purchaseType.findFirst({ where: { mode: "SUPPLIER" } }),
          tx.supplier.findUnique({ where: { id: b.supplierId } }),
        ]);
        if (!ptype) throw new HttpError(422, "Master Jenis Pembelian dengan mode Supplier belum dibuat");
        if (!supplier) throw new HttpError(404, "Supplier tidak ditemukan");

        const invoiceNo = await nextInvoiceNo(tx, "purchase");
        let totalQty = 0;
        let totalWeight = D(0);
        let totalPrice = D(0);
        const lines: Prisma.PurchaseItemUncheckedCreateWithoutPurchaseInput[] = [];
        const moves: { itemId: string; qty: number; weight: Prisma.Decimal.Value; toStatus: "READY" | "CUCI_POLES" | "LEBUR" }[] = [];

        for (const l of b.items) {
          let itemId: string;
          let weight: Prisma.Decimal;
          let status: "READY" | "CUCI_POLES" | "LEBUR";
          let label: string;

          if (l.itemId) {
            const existing = await tx.item.findUnique({ where: { id: l.itemId } });
            if (!existing) throw new HttpError(404, "Barang tidak ditemukan");
            if (existing.branchId && existing.branchId !== branchId) throw new HttpError(403, `${existing.code} bukan stok cabang ini`);
            const updated = await adjustStock(tx, existing.id, l.qty);
            itemId = updated.id;
            weight = updated.weight;
            status = updated.status;
            label = updated.series;
          } else {
            if (!l.series?.trim() || !l.itemTypeId || !l.purityId || !l.weight) {
              throw new HttpError(422, "Lengkapi seri, jenis barang, kadar, dan berat untuk barang baru");
            }
            const [purity, type] = await Promise.all([
              tx.purity.findUnique({ where: { id: l.purityId } }),
              tx.itemType.findUnique({ where: { id: l.itemTypeId } }),
            ]);
            if (!purity || !type) throw new HttpError(422, "Kadar atau jenis barang tidak ditemukan");
            const code = await nextItemCode(tx, purity.code, type.code);
            const createdItem = await tx.item.create({
              data: {
                branchId,
                code,
                series: l.series.trim(),
                itemTypeId: l.itemTypeId,
                purityId: l.purityId,
                weight: l.weight,
                stock: l.qty,
                totalWeight: D(l.weight).mul(l.qty),
                status: l.targetStatus,
              },
            });
            itemId = createdItem.id;
            weight = createdItem.weight;
            status = createdItem.status;
            label = createdItem.series;
          }

          const sub = money(D(l.buyPricePerGram).mul(weight).mul(l.qty).add(l.labor).sub(l.deduction));
          if (sub.lt(0)) throw new HttpError(422, `Potongan ${label} melebihi harga beli`);

          totalQty += l.qty;
          totalWeight = totalWeight.add(D(weight).mul(l.qty));
          totalPrice = totalPrice.add(sub);
          moves.push({ itemId, qty: l.qty, weight, toStatus: status });
          lines.push({
            itemId,
            weight,
            qty: l.qty,
            buyPricePerGram: l.buyPricePerGram,
            labor: l.labor,
            deduction: l.deduction,
            subtotal: sub,
            targetStatus: status,
          });
        }

        const created = await tx.purchase.create({
          data: {
            branchId,
            invoiceNo,
            purchaseTypeId: ptype.id,
            supplierId: supplier.id,
            userId: req.user!.id,
            totalQty,
            totalWeight,
            totalPrice,
            note: b.note,
            items: { create: lines },
          },
          include: purchaseInclude,
        });
        await tx.stockMovement.createMany({
          data: moves.map((m) => ({
            branchId,
            itemId: m.itemId,
            type: "PEMBELIAN" as const,
            qty: m.qty,
            weightDelta: D(m.weight).mul(m.qty),
            toStatus: m.toStatus,
            refType: "PURCHASE",
            refId: created.id,
            userId: req.user!.id,
          })),
        });
        return created;
      })
    );
    res.status(201).json({ success: true, data: purchase });
  })
);

/* ============================== MODE PEMBELIAN BARANG LAIN ============================== */
