import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { adjustStock, D, findOrCreateItemInStatus, retryUnique } from "../utils/stock";
import { itemInclude } from "./items.routes";
import { optStr, parsePaging } from "./crud";

export const inventoryRouter = Router();
const PERM = "/inventori/kelola";
const STATUS = z.enum(["READY", "CUCI_POLES", "LEBUR"]);

inventoryRouter.get(
  "/movements",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const type = z.enum(["MASUK", "KELUAR", "UBAH_STATUS", "PENJUALAN", "PEMBELIAN"]).safeParse(req.query.type);
    const branchId = getReadBranchId(req);
    const where: Prisma.StockMovementWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(type.success ? { type: type.data } : {}),
      ...(q ? { item: { OR: [{ code: { contains: q } }, { series: { contains: q } }] } } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        include: {
          branch: { select: { code: true, name: true } },
          item: { select: { code: true, series: true, image: true } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.stockMovement.count({ where }),
    ]);
    res.json({ success: true, data: rows, meta: { page, pageSize, total } });
  })
);

const qtyBody = z.object({
  itemId: z.string().min(1, "Pilih barang"),
  qty: z.coerce.number().int().min(1, "Jumlah minimal 1"),
  note: optStr(255),
});

inventoryRouter.post(
  "/in",
  requirePermission(PERM),
  validate({ body: qtyBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof qtyBody>;
    const branchId = await getWriteBranchId(req);
    const item = await prisma.$transaction(async (tx) => {
      const target = await tx.item.findUniqueOrThrow({ where: { id: b.itemId }, select: { branchId: true } });
      if (target.branchId && target.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
      const updated = await adjustStock(tx, b.itemId, b.qty);
      await tx.stockMovement.create({
        data: { branchId: updated.branchId ?? branchId, itemId: b.itemId, type: "MASUK", qty: b.qty, toStatus: updated.status, refType: "MANUAL", note: b.note, userId: req.user!.id },
      });
      return tx.item.findUniqueOrThrow({ where: { id: b.itemId }, include: itemInclude });
    });
    res.json({ success: true, data: item });
  })
);

inventoryRouter.post(
  "/out",
  requirePermission(PERM),
  validate({ body: qtyBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof qtyBody>;
    const branchId = await getWriteBranchId(req);
    const item = await prisma.$transaction(async (tx) => {
      const target = await tx.item.findUniqueOrThrow({ where: { id: b.itemId }, select: { branchId: true } });
      if (target.branchId && target.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
      const updated = await adjustStock(tx, b.itemId, -b.qty);
      await tx.stockMovement.create({
        data: { branchId: updated.branchId ?? branchId, itemId: b.itemId, type: "KELUAR", qty: b.qty, fromStatus: updated.status, refType: "MANUAL", note: b.note, userId: req.user!.id },
      });
      return tx.item.findUniqueOrThrow({ where: { id: b.itemId }, include: itemInclude });
    });
    res.json({ success: true, data: item });
  })
);

const statusBody = qtyBody.extend({
  toStatus: STATUS,
  newWeight: z.coerce.number().positive("Berat harus > 0").max(9999999.999).optional(),
});

/**
 * Pindahkan status (mis. CUCI_POLES -> READY setelah selesai poles, atau -> LEBUR).
 * Mendukung penimbangan ulang (newWeight) untuk mencatat penyusutan cuci/poles,
 * dan otomatis menggabungkan (auto-merge) ke baris tujuan yang sudah ada jika seri, jenis, kadar, & berat sama.
 */
inventoryRouter.post(
  "/status",
  requirePermission(PERM),
  validate({ body: statusBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof statusBody>;
    const branchId = await getWriteBranchId(req);
    const result = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const item = await tx.item.findUnique({ where: { id: b.itemId } });
        if (!item) throw new HttpError(404, "Barang tidak ditemukan");
        if (item.branchId && item.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
        if (item.status === b.toStatus) throw new HttpError(422, "Status tujuan sama dengan status saat ini");
        if (b.qty > item.stock) throw new HttpError(409, `Stok ${item.code} tidak mencukupi`);

        const effBranchId = item.branchId ?? branchId;
        const targetWeight = b.newWeight !== undefined ? D(b.newWeight) : item.weight;
        const shrinkagePerItem = D(item.weight).sub(targetWeight);
        const totalShrinkage = shrinkagePerItem.mul(b.qty);

        let note = b.note ?? "";
        if (!shrinkagePerItem.eq(0)) {
          const info = shrinkagePerItem.gt(0)
            ? `Susut ${totalShrinkage.toFixed(3)} g (${D(item.weight).toFixed(3)} → ${targetWeight.toFixed(3)} g)`
            : `Selisih +${totalShrinkage.abs().toFixed(3)} g (${D(item.weight).toFixed(3)} → ${targetWeight.toFixed(3)} g)`;
          note = note ? `${note} · ${info}` : info;
        }

        await adjustStock(tx, item.id, -b.qty);
        const target = await findOrCreateItemInStatus(tx, {
          branchId: effBranchId,
          series: item.series,
          itemTypeId: item.itemTypeId,
          purityId: item.purityId,
          weight: targetWeight,
          qty: b.qty,
          status: b.toStatus,
          image: item.image,
        });

        await tx.stockMovement.create({
          data: {
            branchId: effBranchId,
            itemId: target.id,
            type: "UBAH_STATUS",
            qty: b.qty,
            fromStatus: item.status,
            toStatus: b.toStatus,
            refType: "MANUAL",
            note: note || null,
            userId: req.user!.id,
          },
        });
        return tx.item.findUniqueOrThrow({ where: { id: target.id }, include: itemInclude });
      })
    );
    res.json({ success: true, data: result });
  })
);
