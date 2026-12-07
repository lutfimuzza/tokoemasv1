import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { MulterError } from "multer";
import { HttpError } from "../utils/http";

export function notFound(_req: Request, _res: Response, next: NextFunction) {
  next(new HttpError(404, "Endpoint tidak ditemukan"));
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError)
    return res.status(err.status).json({ success: false, message: err.message, errors: err.details });
  if (err instanceof MulterError) return res.status(400).json({ success: false, message: err.message });
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return res.status(409).json({ success: false, message: "Data duplikat", errors: err.meta });
    if (err.code === "P2025") return res.status(404).json({ success: false, message: "Data tidak ditemukan" });
    if (err.code === "P2003")
      return res.status(409).json({ success: false, message: "Data masih digunakan oleh data lain" });
  }
  console.error(err);
  res.status(500).json({ success: false, message: "Terjadi kesalahan server" });
}
