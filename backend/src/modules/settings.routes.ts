import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { authenticate } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { processImages, removeImage, uploadMemory } from "../middleware/upload";
import { auditInterceptor } from "../middleware/auditInterceptor";
import { asyncHandler } from "../utils/http";

export const settingsRouter = Router();

// Publik: dipakai halaman login / metadata
settingsRouter.get(
  "/store/public",
  asyncHandler(async (_req, res) => {
    const s = await prisma.storeSetting.findUnique({ where: { id: 1 } });
    res.json({ success: true, data: s });
  })
);

const storeBody = z.object({
  name: z.string().min(1).max(150),
  address: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
});

settingsRouter.put(
  "/store",
  authenticate,
  auditInterceptor,
  requirePermission("/pengaturan/toko"),
  uploadMemory.fields([
    { name: "sidebarLogo", maxCount: 1 },
    { name: "loginLogo", maxCount: 1 },
    { name: "favicon", maxCount: 1 },
  ]),
  processImages("store"),
  validate({ body: storeBody }),
  asyncHandler(async (req, res) => {
    const saved = (req as any).savedImages as Record<string, string>;
    const old = await prisma.storeSetting.findUnique({ where: { id: 1 } });
    const data = { ...req.body, email: req.body.email || null, ...saved };
    const s = await prisma.storeSetting.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    for (const k of Object.keys(saved)) await removeImage((old as any)?.[k]);
    res.json({ success: true, data: s });
  })
);

settingsRouter.get(
  "/printer",
  authenticate,
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: await prisma.printerSetting.findUnique({ where: { id: 1 } }) });
  })
);

const printerBody = z.object({
  type: z.enum(["STANDARD", "THERMAL"]),
  paperSize: z.enum(["A4", "A5", "LETTER", "HALF_LETTER", "58MM", "80MM"]),
  header: z.string().max(2000).optional().nullable().transform((v) => v || null),
  footer: z.string().max(2000).optional().nullable().transform((v) => v || null),
  showLogo: z.coerce.boolean(),
  showPurity: z.coerce.boolean(),
  showLabor: z.coerce.boolean().default(true),
  showDiscount: z.coerce.boolean().default(true),
  showItemPhoto: z.coerce.boolean(),
  showSignature: z.coerce.boolean(),
  customWidthMm: z.coerce.number().int().min(50).max(400).default(210),
  customHeightMm: z.coerce.number().int().min(40).max(400).default(99),
  customOffsetX: z.coerce.number().int().min(-50).max(50).default(0),
  customOffsetY: z.coerce.number().int().min(-50).max(50).default(0),
});

settingsRouter.put(
  "/printer",
  authenticate,
  auditInterceptor,
  requirePermission("/pengaturan/printer"),
  validate({ body: printerBody }),
  asyncHandler(async (req, res) => {
    const p = await prisma.printerSetting.upsert({
      where: { id: 1 },
      update: req.body,
      create: { id: 1, ...req.body },
    });
    res.json({ success: true, data: p });
  })
);
