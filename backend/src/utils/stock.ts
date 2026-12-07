import { ItemStatus, Prisma } from "@prisma/client";
import { nextItemCode } from "./codegen";
import { HttpError } from "./http";

type Tx = Prisma.TransactionClient;
export const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

/**
 * Ubah stok secara atomik + sinkronkan totalWeight (= stock * weight).
 * delta negatif memakai updateMany bersyarat agar stok tidak pernah minus walau ada transaksi bersamaan.
 */
export async function adjustStock(tx: Tx, itemId: string, delta: number) {
  const exists = await tx.item.findUnique({ where: { id: itemId }, select: { id: true, code: true } });
  if (!exists) throw new HttpError(404, "Barang tidak ditemukan");
  if (delta < 0) {
    const r = await tx.item.updateMany({
      where: { id: itemId, stock: { gte: -delta } },
      data: { stock: { decrement: -delta } },
    });
    if (r.count === 0) throw new HttpError(409, `Stok ${exists.code} tidak mencukupi`);
  } else if (delta > 0) {
    await tx.item.update({ where: { id: itemId }, data: { stock: { increment: delta } } });
  }
  const cur = await tx.item.findUniqueOrThrow({ where: { id: itemId } });
  return tx.item.update({ where: { id: itemId }, data: { totalWeight: D(cur.weight).mul(cur.stock) } });
}

/** Ulangi transaksi bila kode unik (faktur/kode barang) bentrok akibat request bersamaan. */
export async function retryUnique<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const dup = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
      if (!(dup && i < tries - 1)) throw e;
    }
  }
}

/**
 * Cari barang dengan (branchId + series + itemTypeId + purityId + weight + status) yang sama.
 * Jika sudah ada, tambah stoknya (auto-merge) agar tidak membuat kode baru terus-menerus.
 * Jika belum ada, buat baris barang baru dengan kode otomatis.
 */
export async function findOrCreateItemInStatus(
  tx: Tx,
  p: {
    branchId: string | null;
    series: string;
    itemTypeId: string;
    purityId: string;
    weight: Prisma.Decimal.Value;
    qty: number;
    status: ItemStatus;
    image?: string | null;
  }
) {
  const existing = await tx.item.findFirst({
    where: {
      branchId: p.branchId,
      series: p.series,
      itemTypeId: p.itemTypeId,
      purityId: p.purityId,
      weight: p.weight,
      status: p.status,
    },
    orderBy: { createdAt: "asc" },
  });

  if (existing) {
    const updated = await adjustStock(tx, existing.id, p.qty);
    if (!existing.image && p.image) {
      return tx.item.update({ where: { id: existing.id }, data: { image: p.image } });
    }
    return updated;
  }

  const [purity, type] = await Promise.all([
    tx.purity.findUniqueOrThrow({ where: { id: p.purityId } }),
    tx.itemType.findUniqueOrThrow({ where: { id: p.itemTypeId } }),
  ]);
  const code = await nextItemCode(tx, purity.code, type.code);
  return tx.item.create({
    data: {
      branchId: p.branchId,
      code,
      series: p.series,
      image: p.image ?? null,
      itemTypeId: p.itemTypeId,
      purityId: p.purityId,
      weight: p.weight,
      stock: p.qty,
      totalWeight: D(p.weight).mul(p.qty),
      status: p.status,
    },
  });
}
