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
  const h = String(req.headers["x-branch-id"] ?? req.query.branchId ?? "").trim();
  if (u.roleCode !== "SUPERADMIN") {
    if (u.branchId) return u.branchId;
    if (!h || h === "ALL") throw new HttpError(403, "Pilih cabang terlebih dahulu");
    return h;
  }
  if (!h || h === "ALL") return undefined;
  return h;
}

/**
 * Ambil branchId wajib untuk operasi TULIS (tambah barang, mutasi, POS).
 * - Non-SUPERADMIN: jika terikat 1 cabang pakai cabang user; jika akses semua cabang wajib kirim `x-branch-id` (bukan ALL).
 * - SUPERADMIN: pakai cabang yang dipilih (`x-branch-id`), atau `branchId` user, atau cabang aktif pertama.
 */
export async function getWriteBranchId(req: Request): Promise<string> {
  const u = req.user!;
  const h = String(req.headers["x-branch-id"] ?? "").trim();
  if (u.roleCode !== "SUPERADMIN") {
    if (u.branchId) return u.branchId;
    if (!h || h === "ALL") throw new HttpError(403, "Pilih cabang terlebih dahulu");
    const b = await prisma.branch.findFirst({ where: { id: h, isActive: true }, select: { id: true } });
    if (!b) throw new HttpError(422, "Cabang tidak ditemukan atau tidak aktif");
    return b.id;
  }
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
