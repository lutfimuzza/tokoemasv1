import { Router } from "express";
import { Prisma } from "@prisma/client";
import { ZodTypeAny, z } from "zod";
import { prisma } from "../config/prisma";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../utils/http";
import { nextSequentialCode } from "../utils/codegen";

/** String opsional: "" / null / undefined -> null */
export const optStr = (max = 191) =>
  z.string().trim().max(max).optional().nullable().transform((v) => v || null);

export const optEmail = () =>
  z
    .string()
    .trim()
    .email("Format email tidak valid")
    .or(z.literal(""))
    .optional()
    .nullable()
    .transform((v) => v || null);

export interface CrudConfig {
  model: "purity" | "customerType" | "itemType" | "serviceType" | "purchaseType" | "supplier" | "paymentMethod" | "bank";
  permission: string; // route path menu yang berhak menulis
  schema: ZodTypeAny;
  search: string[];
  codePrefix?: string; // jika diisi: kode auto-generate (PREFIX-001)
}

export function parsePaging(query: Record<string, unknown>) {
  const all = query.all === "1";
  const page = Math.max(1, parseInt(String(query.page ?? "1"), 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(String(query.pageSize ?? "10"), 10) || 10));
  return { all, page, pageSize };
}

/** Pembacaan terbuka untuk user login (dipakai sebagai opsi dropdown); penulisan butuh permission. */
export function createCrudRouter(cfg: CrudConfig) {
  const r = Router();
  const db = () => (prisma as any)[cfg.model];

  r.get(
    "/",
    asyncHandler(async (req, res) => {
      const q = String(req.query.q ?? "").trim();
      const { all, page, pageSize } = parsePaging(req.query);
      const where = q ? { OR: cfg.search.map((f) => ({ [f]: { contains: q } })) } : {};
      const [rows, total] = await Promise.all([
        db().findMany({
          where,
          orderBy: { code: "asc" },
          ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        }),
        db().count({ where }),
      ]);
      res.json({ success: true, data: rows, meta: { page, pageSize: all ? total : pageSize, total } });
    })
  );

  r.post(
    "/",
    requirePermission(cfg.permission),
    validate({ body: cfg.schema }),
    asyncHandler(async (req, res) => {
      let row;
      if (cfg.codePrefix) {
        for (let i = 0; ; i++) {
          try {
            row = await prisma.$transaction(async (tx) => {
              const code = await nextSequentialCode(tx, cfg.model as "supplier", cfg.codePrefix!);
              return (tx as any)[cfg.model].create({ data: { ...req.body, code } });
            });
            break;
          } catch (e) {
            const dup = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
            if (!(dup && i < 2)) throw e;
          }
        }
      } else {
        row = await db().create({ data: req.body });
      }
      res.status(201).json({ success: true, data: row });
    })
  );

  r.put(
    "/:id",
    requirePermission(cfg.permission),
    validate({ body: cfg.schema }),
    asyncHandler(async (req, res) => {
      const row = await db().update({ where: { id: req.params.id }, data: req.body });
      res.json({ success: true, data: row });
    })
  );

  r.delete(
    "/:id",
    requirePermission(cfg.permission),
    asyncHandler(async (req, res) => {
      await db().delete({ where: { id: req.params.id } });
      res.json({ success: true });
    })
  );

  return r;
}
