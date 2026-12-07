import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { processImages, removeImage, uploadMemory } from "../middleware/upload";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { retryUnique } from "../utils/stock";
import { optStr, parsePaging } from "./crud";

export const servicesRouter = Router();
const PERM = "/layanan";

const serviceInclude = {
  branch: { select: { id: true, code: true, name: true } },
  serviceType: { select: { id: true, code: true, name: true } },
  itemType: { select: { id: true, code: true, name: true } },
  customer: { select: { id: true, name: true, phone: true, memberNo: true } },
  paymentMethod: { select: { id: true, name: true, type: true } },
  bank: { select: { id: true, name: true, accountNumber: true } },
  user: { select: { name: true } },
} satisfies Prisma.ServiceOrderInclude;

async function nextServiceNo(tx: Prisma.TransactionClient) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const prefix = `LYN-${ymd}-`;
  const last = await tx.serviceOrder.findFirst({
    where: { serviceNo: { startsWith: prefix } },
    orderBy: { serviceNo: "desc" },
    select: { serviceNo: true },
  });
  const seq = last ? parseInt(last.serviceNo.slice(prefix.length), 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

servicesRouter.get(
  "/",
  requirePermission(PERM),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const status = z.enum(["PROSES", "SELESAI", "DIAMBIL", "BATAL"]).safeParse(req.query.status);
    const serviceTypeId = String(req.query.serviceTypeId ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const branchId = getReadBranchId(req);

    const where: Prisma.ServiceOrderWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(status.success ? { status: status.data } : {}),
      ...(serviceTypeId ? { serviceTypeId } : {}),
      ...(q
        ? {
            OR: [
              { serviceNo: { contains: q } },
              { customer: { name: { contains: q } } },
              { customer: { phone: { contains: q } } },
              { note: { contains: q } },
            ],
          }
        : {}),
    };

    const [rows, total, agg, prosesCount, selesaiCount] = await Promise.all([
      prisma.serviceOrder.findMany({
        where,
        include: serviceInclude,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.serviceOrder.count({ where }),
      prisma.serviceOrder.aggregate({
        where: { ...where, status: { not: "BATAL" } },
        _sum: { fee: true, weight: true },
      }),
      prisma.serviceOrder.count({ where: { ...where, status: "PROSES" } }),
      prisma.serviceOrder.count({ where: { ...where, status: { in: ["SELESAI", "DIAMBIL"] } } }),
    ]);

    res.json({
      success: true,
      data: rows,
      meta: { page, pageSize, total },
      summary: {
        totalCount: total,
        totalFee: agg._sum.fee ?? 0,
        totalWeight: agg._sum.weight ?? 0,
        prosesCount,
        selesaiCount,
      },
    });
  })
);

const serviceBody = z.object({
  serviceTypeId: z.string().min(1, "Pilih jenis layanan"),
  itemTypeId: z.string().min(1, "Pilih jenis barang"),
  customerId: z.string().optional().nullable().transform((v) => v || null),
  paymentMethodId: z.string().min(1, "Pilih metode pembayaran"),
  bankId: z.string().optional().nullable().transform((v) => v || null),
  weight: z.coerce.number().positive("Berat harus > 0"),
  fee: z.coerce.number().min(0, "Biaya layanan minimal 0"),
  status: z.enum(["PROSES", "SELESAI", "DIAMBIL", "BATAL"]).default("PROSES"),
  note: optStr(255),
});

servicesRouter.post(
  "/",
  requirePermission(PERM),
  uploadMemory.single("photo"),
  processImages("services"),
  validate({ body: serviceBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof serviceBody>;
    const branchId = await getWriteBranchId(req);
    const saved = (req as any).savedImages as Record<string, string>;

    const created = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const pm = await tx.paymentMethod.findUnique({ where: { id: b.paymentMethodId } });
        if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
        if (pm.type === "BANK" && !b.bankId) throw new HttpError(422, "Pilih bank untuk pembayaran ini");

        const serviceNo = await nextServiceNo(tx);
        return tx.serviceOrder.create({
          data: {
            serviceNo,
            branchId,
            serviceTypeId: b.serviceTypeId,
            itemTypeId: b.itemTypeId,
            customerId: b.customerId,
            paymentMethodId: b.paymentMethodId,
            bankId: pm.type === "BANK" ? b.bankId : null,
            userId: req.user!.id,
            weight: b.weight,
            fee: b.fee,
            status: b.status,
            photo: saved?.photo ?? null,
            note: b.note ?? null,
          },
          include: serviceInclude,
        });
      })
    );

    res.status(201).json({ success: true, data: created });
  })
);

servicesRouter.put(
  "/:id",
  requirePermission(PERM),
  uploadMemory.single("photo"),
  processImages("services"),
  validate({ body: serviceBody }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const b = req.body as z.infer<typeof serviceBody>;
    const saved = (req as any).savedImages as Record<string, string>;

    const old = await prisma.serviceOrder.findUnique({ where: { id } });
    if (!old) throw new HttpError(404, "Data layanan tidak ditemukan");

    const pm = await prisma.paymentMethod.findUnique({ where: { id: b.paymentMethodId } });
    if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
    if (pm.type === "BANK" && !b.bankId) throw new HttpError(422, "Pilih bank untuk pembayaran ini");

    const updated = await prisma.serviceOrder.update({
      where: { id },
      data: {
        serviceTypeId: b.serviceTypeId,
        itemTypeId: b.itemTypeId,
        customerId: b.customerId,
        paymentMethodId: b.paymentMethodId,
        bankId: pm.type === "BANK" ? b.bankId : null,
        weight: b.weight,
        fee: b.fee,
        status: b.status,
        note: b.note ?? null,
        ...(saved?.photo ? { photo: saved.photo } : {}),
      },
      include: serviceInclude,
    });

    if (saved?.photo) await removeImage(old.photo);
    res.json({ success: true, data: updated });
  })
);

servicesRouter.patch(
  "/:id/status",
  requirePermission(PERM),
  validate({ body: z.object({ status: z.enum(["PROSES", "SELESAI", "DIAMBIL", "BATAL"]) }) }),
  asyncHandler(async (req, res) => {
    const updated = await prisma.serviceOrder.update({
      where: { id: String(req.params.id) },
      data: { status: req.body.status },
      include: serviceInclude,
    });
    res.json({ success: true, data: updated });
  })
);

servicesRouter.delete(
  "/:id",
  requirePermission(PERM),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const old = await prisma.serviceOrder.findUnique({ where: { id } });
    if (!old) throw new HttpError(404, "Data layanan tidak ditemukan");
    await prisma.serviceOrder.delete({ where: { id } });
    await removeImage(old.photo);
    res.json({ success: true });
  })
);
