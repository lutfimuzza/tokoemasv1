import { NextFunction, Request, Response } from "express";
import { HttpError } from "../utils/http";

/** Izinkan jika role memiliki salah satu route path (permission) yang diminta. SUPERADMIN bypass. */
export const requirePermission =
  (...paths: string[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const u = req.user;
    if (!u) return next(new HttpError(401, "Belum login"));
    if (u.roleCode === "SUPERADMIN") return next();
    if (paths.some((p) => u.permissions.includes(p))) return next();
    next(new HttpError(403, "Anda tidak memiliki akses"));
  };
