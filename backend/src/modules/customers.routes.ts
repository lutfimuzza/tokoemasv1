import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { nextMemberNo } from "../utils/codegen";
import { optEmail, optStr, parsePaging } from "./crud";

export const customersRouter = Router();
const PERM = "/crm/customer";

const body = z.object({
  name: z.string().trim().min(1, "Nama wajib diisi").max(150),
  phone: optStr(30),
  email: optEmail(),
  address: optStr(2000),
  customerTypeId: z.string().min(1, "Jenis pelanggan wajib dipilih"),
});

const include = { customerType: { select: { id: true, code: true, name: true, isMember: true } } };

customersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { all, page, pageSize } = parsePaging(req.query);
    const where: Prisma.CustomerWhereInput = {
      ...(req.query.memberOnly === "1" ? { memberNo: { not: null } } : {}),
      ...(q
        ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }, { email: { contains: q } }, { memberNo: { contains: q } }] }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        include,
        orderBy: { createdAt: "desc" },
        ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
      }),
      prisma.customer.count({ where }),
    ]);
    res.json({ success: true, data: rows, meta: { page, pageSize: all ? total : pageSize, total } });
  })
);

/** Nomor member dibuat otomatis hanya jika jenis pelanggan isMember = true. */
customersRouter.post(
  "/",
  requirePermission(PERM, "/pos"),
  validate({ body }),
  asyncHandler(async (req, res) => {
    const row = await prisma.$transaction(async (tx) => {
      const type = await tx.customerType.findUnique({ where: { id: req.body.customerTypeId } });
      if (!type) throw new HttpError(422, "Jenis pelanggan tidak ditemukan");
      const memberNo = type.isMember ? await nextMemberNo(tx) : null;
      return tx.customer.create({ data: { ...req.body, memberNo }, include });
    });
    res.status(201).json({ success: true, data: row });
  })
);

customersRouter.put(
  "/:id",
  requirePermission(PERM),
  validate({ body }),
  asyncHandler(async (req, res) => {
    const row = await prisma.$transaction(async (tx) => {
      const id = String(req.params.id);
      const cur = await tx.customer.findUniqueOrThrow({ where: { id } });
      const type = await tx.customerType.findUnique({ where: { id: req.body.customerTypeId } });
      if (!type) throw new HttpError(422, "Jenis pelanggan tidak ditemukan");
      // Naik ke tipe member -> beri nomor. Nomor yang sudah ada tidak pernah dicabut/diubah.
      const memberNo = cur.memberNo ?? (type.isMember ? await nextMemberNo(tx) : null);
      return tx.customer.update({ where: { id }, data: { ...req.body, memberNo }, include });
    });
    res.json({ success: true, data: row });
  })
);

customersRouter.delete(
  "/:id",
  requirePermission(PERM),
  asyncHandler(async (req, res) => {
    await prisma.customer.delete({ where: { id: String(req.params.id) } });
    res.json({ success: true });
  })
);

customersRouter.get(
  "/:id/history",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const customer = await prisma.customer.findUniqueOrThrow({ where: { id }, include });
    const [sales, purchases] = await Promise.all([
      prisma.sale.findMany({
        where: { customerId: id },
        orderBy: { date: "desc" },
        include: {
          user: { select: { name: true } },
          paymentMethod: { select: { name: true } },
          items: { include: { item: { select: { image: true, itemType: { select: { name: true } } } } } },
        },
      }),
      prisma.purchase.findMany({
        where: { customerId: id },
        orderBy: { date: "desc" },
        include: {
          purchaseType: { select: { code: true, name: true, mode: true } },
          user: { select: { name: true } },
          items: {
            include: {
              item: { select: { code: true, series: true, image: true, purity: { select: { code: true } }, itemType: { select: { name: true } } } },
              refSaleItem: { select: { sale: { select: { invoiceNo: true } } } },
            },
          },
        },
      }),
    ]);
    res.json({ success: true, data: { customer, sales, purchases } });
  })
);
