import multer from "multer";
import path from "path";
import fs from "fs/promises";
import crypto from "crypto";
import { NextFunction, Request, Response } from "express";
import { HttpError } from "../utils/http";

export const UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");

export const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    file.mimetype.startsWith("image/") ? cb(null, true) : cb(new HttpError(400, "File harus berupa gambar")),
});

export interface ProcessOptions {
  folder: "items" | "store" | "sales" | "cms" | "services";
  maxWidth?: number;
  quality?: number;
}

/** Kompres ke WebP & simpan ke /uploads/<folder>. Fallback simpan file asli jika sharp tidak tersedia. */
export async function saveImage(file: Express.Multer.File, opt: ProcessOptions): Promise<string> {
  const dir = path.join(UPLOAD_ROOT, opt.folder);
  await fs.mkdir(dir, { recursive: true });
  const base = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  try {
    const sharp = (await import("sharp")).default;
    const name = `${base}.webp`;
    await sharp(file.buffer)
      .rotate()
      .resize({ width: opt.maxWidth ?? 1200, withoutEnlargement: true })
      .webp({ quality: opt.quality ?? 80 })
      .toFile(path.join(dir, name));
    return `/uploads/${opt.folder}/${name}`;
  } catch {
    const ext = file.mimetype.split("/")[1]?.replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "jpg";
    const name = `${base}.${ext}`;
    await fs.writeFile(path.join(dir, name), file.buffer);
    return `/uploads/${opt.folder}/${name}`;
  }
}

export async function removeImage(publicPath?: string | null) {
  if (!publicPath?.startsWith("/uploads/")) return;
  await fs.unlink(path.join(process.cwd(), publicPath)).catch(() => undefined);
}

/** Middleware: proses req.file / req.files (fields) -> req.savedImages[field] */
export const processImages =
  (folder: ProcessOptions["folder"]) => async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const saved: Record<string, string> = {};
      if (req.file) saved[req.file.fieldname] = await saveImage(req.file, { folder });
      if (req.files && !Array.isArray(req.files))
        for (const [field, arr] of Object.entries(req.files))
          if (arr[0]) saved[field] = await saveImage(arr[0], { folder });
      (req as any).savedImages = saved;
      next();
    } catch (e) {
      next(e);
    }
  };
