import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../utils/http";
import { createCrudRouter, optEmail, optStr } from "./crud";

export const masterRouter = Router();

const code = (max = 20) => z.string().trim().min(1, "Kode wajib diisi").max(max).transform((v) => v.toUpperCase());
const name = (max = 100) => z.string().trim().min(1, "Nama wajib diisi").max(max);

masterRouter.put(
  "/kadar/bulk-price",
  requirePermission("/master/kadar", "/pos"),
  validate({
    body: z.object({
      items: z
        .array(
          z.object({
            id: z.string().min(1),
            sellPrice: z.coerce.number().min(0),
            laborPerGram: z.coerce.number().min(0).optional(),
          })
        )
        .min(1),
    }),
  }),
  asyncHandler(async (req, res) => {
    const items = req.body.items as { id: string; sellPrice: number; laborPerGram?: number }[];
    await prisma.$transaction(
      items.map((it) =>
        prisma.purity.update({
          where: { id: it.id },
          data: {
            sellPrice: it.sellPrice,
            ...(it.laborPerGram !== undefined ? { laborPerGram: it.laborPerGram } : {}),
          },
        })
      )
    );
    res.json({ success: true });
  })
);

masterRouter.use(
  "/kadar",
  createCrudRouter({
    model: "purity",
    permission: "/master/kadar",
    search: ["code"],
    schema: z.object({
      code: code(),
      percent: z.coerce.number().min(0).max(100),
      sellPrice: z.coerce.number().min(0),
      laborPerGram: z.coerce.number().min(0).default(0),
    }),
  })
);

masterRouter.use(
  "/jenis-konsumen",
  createCrudRouter({
    model: "customerType",
    permission: "/master/jenis-konsumen",
    search: ["code", "name"],
    schema: z.object({ code: code(), name: name(), isMember: z.coerce.boolean().default(false) }),
  })
);

masterRouter.use(
  "/jenis-barang",
  createCrudRouter({
    model: "itemType",
    permission: "/master/jenis-barang",
    search: ["code", "name"],
    schema: z.object({ code: code(), name: name() }),
  })
);

masterRouter.use(
  "/jenis-layanan",
  createCrudRouter({
    model: "serviceType",
    permission: "/master/jenis-layanan",
    search: ["code", "name"],
    schema: z.object({ code: code(), name: name() }),
  })
);

masterRouter.use(
  "/jenis-pembelian",
  createCrudRouter({
    model: "purchaseType",
    permission: "/master/jenis-pembelian",
    search: ["code", "name"],
    schema: z.object({ code: code(), name: name(), mode: z.enum(["BUYBACK", "SUPPLIER", "BARANG_LUAR"]) }),
  })
);

masterRouter.use(
  "/supplier",
  createCrudRouter({
    model: "supplier",
    permission: "/master/supplier",
    codePrefix: "SUP",
    search: ["code", "name", "phone", "email"],
    schema: z.object({ name: name(150), email: optEmail(), phone: optStr(30), address: optStr(2000) }),
  })
);

masterRouter.use(
  "/jenis-pembayaran",
  createCrudRouter({
    model: "paymentMethod",
    permission: "/master/jenis-pembayaran",
    codePrefix: "PAY",
    search: ["code", "name"],
    schema: z.object({ name: name(), type: z.enum(["BANK", "NON_BANK"]) }),
  })
);

masterRouter.use(
  "/bank",
  createCrudRouter({
    model: "bank",
    permission: "/master/bank",
    codePrefix: "BNK",
    search: ["code", "name", "accountHolder"],
    schema: z.object({
      name: name(),
      accountNumber: z.string().trim().min(1, "Nomor rekening wajib diisi").max(50),
      accountHolder: z.string().trim().min(1, "Nama pemilik wajib diisi").max(100),
    }),
  })
);
