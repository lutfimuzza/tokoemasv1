import { NextFunction, Request, Response } from "express";
import { AuditAction } from "@prisma/client";
import { writeAudit } from "../utils/audit";

const methodMap: Record<string, AuditAction> = {
  POST: "CREATE",
  PUT: "UPDATE",
  PATCH: "UPDATE",
  DELETE: "DELETE",
};

const SENSITIVE = ["password", "newPassword", "currentPassword", "token"];
const redact = (o: any): any => {
  if (!o || typeof o !== "object") return o;
  const c: any = Array.isArray(o) ? [] : {};
  for (const k of Object.keys(o)) c[k] = SENSITIVE.includes(k) ? "***" : redact(o[k]);
  return c;
};

/** Otomatis mencatat mutasi (POST/PUT/PATCH/DELETE) yang sukses. Login/logout dicatat manual di modul auth. */
export function auditInterceptor(req: Request, res: Response, next: NextFunction) {
  const action = methodMap[req.method];
  if (!action || req.originalUrl.startsWith("/api/auth/")) return next();

  const body = redact(req.body);
  res.on("finish", () => {
    if (res.statusCode >= 400 || !req.user) return;
    const segs = req.originalUrl.split("?")[0].replace(/^\/api\//, "").split("/");
    const nested = segs[0] === "master"; // /api/master/<slug>/<id>
    const branchHeader = String(req.headers["x-branch-id"] ?? "").trim();
    const branchId =
      req.user.roleCode === "SUPERADMIN" ? (branchHeader && branchHeader !== "ALL" ? branchHeader : null) : req.user.branchId;
    writeAudit({
      userId: req.user.id,
      branchId,
      action,
      module: nested ? `master/${segs[1]}` : segs[0],
      recordId: (nested ? segs[2] : segs[1]) ?? null,
      detail: { method: req.method, path: req.originalUrl, body },
      ip: req.ip,
    });
  });
  next();
}
