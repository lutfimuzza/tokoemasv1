import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { removeImage, saveImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { nextItemCode } from "../utils/codegen";
import { D, retryUnique } from "../utils/stock";
import { parsePaging } from "./crud";

export const itemsRouter = Router();
const PERM = "/inventori/stok";
const STATUS = z.enum(["READY", "CUCI_POLES", "LEBUR"]);

const base = z.object({
  series: z.string().trim().min(1, "Seri wajib diisi").max(100),
  itemTypeId: z.string().min(1, "Pilih jenis barang"),
  purityId: z.string().min(1, "Pilih kadar"),
  weight: z.coerce.number().positive("Berat harus > 0").max(9999999.999),
});
const createSchema = base.extend({
  stock: z.coerce.number().int().min(0).default(0),
  status: STATUS.default("READY"),
});

export const itemInclude = {
  branch: { select: { id: true, code: true, name: true } },
  itemType: { select: { id: true, code: true, name: true } },
  purity: { select: { id: true, code: true, percent: true, sellPrice: true, laborPerGram: true } },
} satisfies Prisma.ItemInclude;

/** Hapus file gambar hanya bila tidak dipakai barang lain (buyback membagi gambar yang sama). */
async function cleanupImage(path: string | null | undefined, exceptId?: string) {
  if (!path) return;
  const used = await prisma.item.count({ where: { image: path, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (!used) await removeImage(path);
}

// Baca: terbuka untuk user login (POS memakai ini). Tulis: butuh hak akses menu Stok Barang.
itemsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);
    const status = STATUS.safeParse(req.query.status);
    const branchId = getReadBranchId(req);
    const where: Prisma.ItemWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(status.success ? { status: status.data } : {}),
      ...(req.query.itemTypeId ? { itemTypeId: String(req.query.itemTypeId) } : {}),
      ...(req.query.purityId ? { purityId: String(req.query.purityId) } : {}),
      ...(req.query.inStock === "1" ? { stock: { gt: 0 } } : {}),
      ...(q ? { OR: [{ code: { contains: q } }, { series: { contains: q } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.item.findMany({
        where,
        include: itemInclude,
        orderBy: { createdAt: "desc" },
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
      }),
      prisma.item.count({ where }),
    ]);
    res.json({ success: true, data: rows, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

itemsRouter.post(
  "/",
  requirePermission(PERM),
  uploadMemory.single("image"),
  validate({ body: createSchema }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof createSchema>;
    const branchId = await getWriteBranchId(req);
    const image = req.file ? await saveImage(req.file, { folder: "items" }) : null;
    try {
      const item = await retryUnique(() =>
        prisma.$transaction(async (tx) => {
          const [purity, type] = await Promise.all([
            tx.purity.findUnique({ where: { id: b.purityId } }),
            tx.itemType.findUnique({ where: { id: b.itemTypeId } }),
          ]);
          if (!purity || !type) throw new HttpError(422, "Kadar atau jenis barang tidak ditemukan");
          const code = await nextItemCode(tx, purity.code, type.code);
          const created = await tx.item.create({
            data: {
              branchId,
              code,
              series: b.series,
              image,
              itemTypeId: b.itemTypeId,
              purityId: b.purityId,
              weight: b.weight,
              stock: b.stock,
              totalWeight: D(b.weight).mul(b.stock),
              status: b.status,
            },
            include: itemInclude,
          });
          if (b.stock > 0)
            await tx.stockMovement.create({
              data: {
                branchId,
                itemId: created.id,
                type: "MASUK",
                qty: b.stock,
                weightDelta: D(b.weight).mul(b.stock),
                toStatus: b.status,
                refType: "MANUAL",
                note: "Stok awal",
                userId: req.user!.id,
              },
            });
          return created;
        })
      );
      res.status(201).json({ success: true, data: item });
    } catch (e) {
      await removeImage(image);
      throw e;
    }
  })
);

itemsRouter.put(
  "/:id",
  requirePermission(PERM),
  uploadMemory.single("image"),
  validate({ body: base }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const b = req.body as z.infer<typeof base>;
    const branchId = getReadBranchId(req);
    const old = await prisma.item.findUniqueOrThrow({ where: { id } });
    if (branchId && old.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
    const image = req.file ? await saveImage(req.file, { folder: "items" }) : undefined;
    try {
      const item = await prisma.$transaction(async (tx) => {
        const updated = await tx.item.update({
          where: { id },
          data: { ...b, ...(image ? { image } : {}), totalWeight: D(b.weight).mul(old.stock) },
          include: itemInclude,
        });
        const weightDelta = D(b.weight).sub(old.weight).mul(old.stock);
        if (!weightDelta.isZero() && old.stock > 0) {
          await tx.stockMovement.create({
            data: {
              branchId: old.branchId,
              itemId: old.id,
              type: "UBAH_STATUS",
              qty: old.stock,
              weightDelta,
              fromStatus: old.status,
              toStatus: old.status,
              refType: "MANUAL",
              note: `Penyesuaian berat ${old.weight.toFixed(3)} → ${D(b.weight).toFixed(3)} g`,
              userId: req.user!.id,
            },
          });
        }
        return updated;
      });
      if (image) await cleanupImage(old.image, id);
      res.json({ success: true, data: item });
    } catch (e) {
      await removeImage(image);
      throw e;
    }
  })
);

itemsRouter.delete(
  "/:id",
  requirePermission(PERM),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const branchId = getReadBranchId(req);
    const item = await prisma.item.findUniqueOrThrow({ where: { id } });
    if (branchId && item.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
    await prisma.$transaction(async (tx) => {
      if (item.stock > 0) throw new HttpError(409, "Barang masih memiliki stok. Keluarkan stok sebelum menghapus barang.");
      const [s, p] = await Promise.all([tx.saleItem.count({ where: { itemId: id } }), tx.purchaseItem.count({ where: { itemId: id } })]);
      if (s + p > 0) throw new HttpError(409, "Barang sudah memiliki riwayat transaksi dan tidak dapat dihapus");
      if (item.branchId) {
        const baseline = await tx.inventoryHistoryBaseline.findUnique({ where: { branchId: item.branchId } });
        if (baseline) {
          const movements = await tx.stockMovement.count({
            where: { itemId: id, createdAt: { gt: baseline.startedAt } },
          });
          if (movements > 0) throw new HttpError(409, "Barang sudah memiliki histori stok dan tidak dapat dihapus");
        }
      }
      await tx.stockMovement.deleteMany({ where: { itemId: id } });
      await tx.item.delete({ where: { id } });
    });
    await cleanupImage(item.image);
    res.json({ success: true });
  })
);
