import { Request } from "express";
import { prisma } from "../config/prisma";
import { HttpError } from "../utils/http";

/**
 * Ambil filter cabang untuk operasi BACA (GET).
 * - Non-SUPERADMIN: wajib sesuai cabang user.
 * - SUPERADMIN: bisa pilih cabang via header `x-branch-id` / query `branchId`, atau `undefined` (semua cabang).
 */
export function getReadBranchId(req: Request): string | undefined {
  const u = req.user!;
  if (u.roleCode !== "SUPERADMIN") {
    if (!u.branchId) throw new HttpError(403, "Akun Anda belum terdaftar di cabang manapun");
    return u.branchId;
  }
  const h = String(req.headers["x-branch-id"] ?? req.query.branchId ?? "").trim();
  if (!h || h === "ALL") return undefined;
  return h;
}

/**
 * Ambil branchId wajib untuk operasi TULIS (tambah barang, mutasi, POS).
 * - Non-SUPERADMIN: wajib cabang user.
 * - SUPERADMIN: pakai cabang yang dipilih (`x-branch-id`), atau `branchId` user, atau cabang aktif pertama.
 */
export async function getWriteBranchId(req: Request): Promise<string> {
  const u = req.user!;
  if (u.roleCode !== "SUPERADMIN") {
    if (!u.branchId) throw new HttpError(403, "Akun Anda belum terdaftar di cabang manapun");
    return u.branchId;
  }
  const h = String(req.headers["x-branch-id"] ?? "").trim();
  if (h && h !== "ALL") {
    const b = await prisma.branch.findUnique({ where: { id: h }, select: { id: true } });
    if (!b) throw new HttpError(422, "Cabang tidak ditemukan");
    return b.id;
  }
  if (u.branchId) return u.branchId;
  const first = await prisma.branch.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!first) throw new HttpError(422, "Belum ada cabang aktif. Buat cabang terlebih dahulu.");
  return first.id;
}
