import { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** Generate kode berurutan, mis. SUP-001. Panggil di dalam prisma.$transaction. */
export async function nextSequentialCode(
  tx: Tx,
  model: "supplier" | "paymentMethod" | "bank",
  prefix: string,
  pad = 3
): Promise<string> {
  // @ts-expect-error delegate dinamis
  const last = await tx[model].findFirst({
    where: { code: { startsWith: `${prefix}-` } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const n = last ? parseInt(last.code.split("-").pop() || "0", 10) + 1 : 1;
  return `${prefix}-${String(n).padStart(pad, "0")}`;
}

/** Nomor faktur: INV/PJ-20261129-0001 */
export async function nextInvoiceNo(tx: Tx, kind: "sale" | "purchase"): Promise<string> {
  const prefix = kind === "sale" ? "PJ" : "PB";
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const base = `${prefix}-${ymd}-`;
  // @ts-expect-error delegate dinamis
  const last = await tx[kind].findFirst({
    where: { invoiceNo: { startsWith: base } },
    orderBy: { invoiceNo: "desc" },
    select: { invoiceNo: true },
  });
  const n = last ? parseInt(last.invoiceNo.slice(base.length), 10) + 1 : 1;
  return `${base}${String(n).padStart(4, "0")}`;
}

/** Nomor member: MBR-000001 */
export async function nextMemberNo(tx: Tx): Promise<string> {
  const last = await tx.customer.findFirst({
    where: { memberNo: { startsWith: "MBR-" } },
    orderBy: { memberNo: "desc" },
    select: { memberNo: true },
  });
  const n = last?.memberNo ? parseInt(last.memberNo.slice(4), 10) + 1 : 1;
  return `MBR-${String(n).padStart(6, "0")}`;
}

/** Kode barang: [Kode Kadar][Kode Jenis][Nomor unik 4 digit] */
export async function nextItemCode(tx: Tx, purityCode: string, itemTypeCode: string): Promise<string> {
  const base = `${purityCode}${itemTypeCode}`;
  const rows = await tx.item.findMany({ where: { code: { startsWith: base } }, select: { code: true } });
  let max = 0;
  for (const r of rows) {
    const suffix = r.code.slice(base.length);
    if (/^\d{4,}$/.test(suffix)) max = Math.max(max, parseInt(suffix, 10));
  }
  return `${base}${String(max + 1).padStart(4, "0")}`;
}
