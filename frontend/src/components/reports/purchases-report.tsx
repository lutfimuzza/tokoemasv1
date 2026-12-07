"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, Loader2, Receipt, Search, ShoppingBag, Truck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { STATUS_LABEL, type ItemStatus, type Option } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/crud/crud-page";
import { ItemThumb } from "@/components/inventory/item-bits";

interface PurchaseRow {
  id: string;
  invoiceNo: string;
  date: string;
  totalQty: number;
  totalWeight: string;
  totalPrice: string;
  note?: string | null;
  purchaseType: { id: string; code: string; name: string; mode: string };
  supplier?: { name: string; code: string } | null;
  customer?: { name: string; memberNo?: string | null } | null;
  user: { name: string };
  items: {
    id: string;
    weight: string;
    qty: number;
    buyPricePerGram: string;
    labor?: string;
    deduction: string;
    subtotal: string;
    targetStatus: ItemStatus;
    item: { code: string; series: string; image?: string | null; itemType: { name: string }; purity: { code: string } };
    refSaleItem?: { sale: { invoiceNo: string } } | null;
  }[];
}

function PurchaseDetailContent({ purchase }: { purchase: PurchaseRow }) {
  const partner = purchase.supplier
    ? `${purchase.supplier.code} · ${purchase.supplier.name}`
    : purchase.customer
      ? `${purchase.customer.name}${purchase.customer.memberNo ? ` (${purchase.customer.memberNo})` : ""}`
      : "Umum";

  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-white/40 p-3.5 dark:bg-white/5 sm:grid-cols-4">
        <div>
          <div className="text-xs text-muted-foreground">No. Faktur</div>
          <div className="whitespace-nowrap font-semibold">{purchase.invoiceNo}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Jenis Pembelian</div>
          <div className="font-medium">{purchase.purchaseType.name}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Operator</div>
          <div className="font-medium">{purchase.user.name}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{purchase.supplier ? "Supplier" : "Konsumen"}</div>
          <div className="font-medium">{partner}</div>
        </div>
      </div>

      <div className="space-y-2.5">
        {purchase.items.map((it) => (
          <div key={it.id} className="flex flex-col justify-between gap-3 rounded-2xl border bg-white/35 p-3.5 dark:bg-white/5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-3">
              <ItemThumb image={it.item.image} className="size-14" />
              <div className="min-w-0">
                <div className="font-semibold">{it.item.series}</div>
                <div className="text-xs text-muted-foreground">
                  {it.item.code} · {it.item.itemType.name} · {it.item.purity.code} · {gram(it.weight)} × {it.qty}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge tone="muted">{STATUS_LABEL[it.targetStatus]}</Badge>
                  {it.refSaleItem?.sale?.invoiceNo && (
                    <Badge tone="gold">Ref: {it.refSaleItem.sale.invoiceNo}</Badge>
                  )}
                </div>
              </div>
            </div>
            <div className="w-full shrink-0 space-y-1 border-t pt-2 text-xs sm:w-52 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Harga Beli/g</span><span className="whitespace-nowrap">{rupiah(it.buyPricePerGram)}</span></div>
              {(Number(it.labor ?? 0) > 0 || purchase.purchaseType.mode === "SUPPLIER") && (
                <div className="flex justify-between gap-3"><span className="text-muted-foreground">Ongkos</span><span className="whitespace-nowrap">+ {rupiah(it.labor ?? 0)}</span></div>
              )}
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Potongan</span><span className="whitespace-nowrap">- {rupiah(it.deduction)}</span></div>
              <div className="flex justify-between gap-3 border-t pt-1 font-semibold"><span>Subtotal</span><span className="whitespace-nowrap">{rupiah(it.subtotal)}</span></div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <span className="text-xs text-muted-foreground">{purchase.note ? `Catatan: ${purchase.note}` : ""}</span>
        <div className="flex items-center gap-4">
          <span className="text-xs text-muted-foreground">{purchase.totalQty} barang · {gram(purchase.totalWeight)}</span>
          <span className="text-base font-bold text-amber-700 dark:text-amber-300">Total {rupiah(purchase.totalPrice)}</span>
        </div>
      </div>
    </div>
  );
}

export function PurchasesReport({ mode }: { mode: "modal" | "accordion" }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";

  const [types, setTypes] = useState<Option[]>([]);
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [typeId, setTypeId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [meta, setMeta] = useState({ total: 0, pageSize: 10 });
  const [summary, setSummary] = useState<{
    totalTransactions: number;
    totalAmount: string | number;
    totalWeight: string | number;
    totalQty: number;
  }>({ totalTransactions: 0, totalAmount: 0, totalWeight: 0, totalQty: 0 });
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PurchaseRow | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!token) return;
    apiFetch("/master/jenis-pembelian?all=1", token)
      .then((r) => setTypes(r.data))
      .catch(() => undefined);
  }, [token]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDq(q);
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "10", q: dq });
      if (typeId) qs.set("purchaseTypeId", typeId);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiFetch(`/reports/purchases?${qs}`, token);
      setRows(res.data);
      setMeta(res.meta);
      if (res.summary) setSummary(res.summary);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, dq, typeId, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (id: string) => setExpanded((s) => ({ ...s, [id]: !s[id] }));
  const fmtDate = (d: string) => new Date(d).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {mode === "modal" ? "Daftar Pembelian" : "Ringkasan Pembelian"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "modal"
              ? "Klik tombol Detail untuk melihat item, referensi faktur jual (buyback), dan potongan."
              : "Klik baris transaksi untuk membuka rincian item di bawahnya."}
          </p>
        </div>
        <Button asChild>
          <Link href="/pos?mode=supplier"><Truck /> Pembelian Supplier</Link>
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari faktur, konsumen, operator..." className="pl-9" />
        </div>
        <Select value={typeId} onChange={(e) => { setTypeId(e.target.value); setPage(1); }}>
          <option value="">Semua jenis pembelian</option>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} aria-label="Dari tanggal" />
        <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} aria-label="Sampai tanggal" />
      </div>

      {mode === "accordion" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <span>Total Transaksi</span>
              <Receipt className="size-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-300">{summary.totalTransactions}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {summary.totalQty} barang · {gram(summary.totalWeight)}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <span>Total Pembelian</span>
              <ShoppingBag className="size-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-300">{rupiah(summary.totalAmount)}</div>
            <div className="mt-1 text-xs text-muted-foreground">Akumulasi seluruh pembelian terfilter</div>
          </Card>
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">No. Faktur</th>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Jenis Pembelian</th>
                <th className="px-4 py-3 font-medium">Operator</th>
                <th className="px-4 py-3 text-right font-medium">Barang</th>
                <th className="px-4 py-3 text-right font-medium">Total Berat</th>
                <th className="px-4 py-3 text-right font-medium">Total Beli</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const isOpen = !!expanded[p.id];
                return (
                  <Fragment key={p.id}>
                    <tr
                      onClick={mode === "accordion" ? () => toggle(p.id) : undefined}
                      className={cn(
                        "border-b transition-colors last:border-0 hover:bg-primary/5",
                        mode === "accordion" && "cursor-pointer",
                        isOpen && "bg-primary/5"
                      )}
                    >
                      <td className="px-4 py-3 font-medium">{p.invoiceNo}</td>
                      <td className="whitespace-nowrap px-4 py-3">{fmtDate(p.date)}</td>
                      <td className="px-4 py-3"><Badge tone={p.purchaseType.mode === "BUYBACK" ? "gold" : "muted"}>{p.purchaseType.name}</Badge></td>
                      <td className="px-4 py-3">{p.user.name}</td>
                      <td className="px-4 py-3 text-right">{p.totalQty}</td>
                      <td className="px-4 py-3 text-right">{gram(p.totalWeight)}</td>
                      <td className="px-4 py-3 text-right font-semibold">{rupiah(p.totalPrice)}</td>
                      <td className="px-4 py-2 text-right">
                        {mode === "modal" ? (
                          <Button variant="outline" size="sm" onClick={() => setSelected(p)}>
                            <Eye /> Detail
                          </Button>
                        ) : (
                          <ChevronDown className={cn("ml-auto size-4 transition-transform duration-200", isOpen && "rotate-180")} />
                        )}
                      </td>
                    </tr>
                    {mode === "accordion" && isOpen && (
                      <tr className="border-b bg-white/20 dark:bg-white/[0.02]">
                        <td colSpan={8} className="p-4">
                          <PurchaseDetailContent purchase={p} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* HP: kartu */}
        <div className="divide-y md:hidden">
          {rows.map((p) => {
            const isOpen = !!expanded[p.id];
            return (
              <div key={p.id} className="p-4">
                <div
                  onClick={mode === "accordion" ? () => toggle(p.id) : undefined}
                  className={cn("space-y-2", mode === "accordion" && "cursor-pointer")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{p.invoiceNo}</span>
                    <Badge tone={p.purchaseType.mode === "BUYBACK" ? "gold" : "muted"}>{p.purchaseType.name}</Badge>
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{fmtDate(p.date)}</span>
                    <span>{p.user.name}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{p.totalQty} barang · {gram(p.totalWeight)}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="gold-text font-semibold">{rupiah(p.totalPrice)}</span>
                    {mode === "modal" ? (
                      <Button variant="outline" size="sm" onClick={() => setSelected(p)}>
                        <Eye /> Detail
                      </Button>
                    ) : (
                      <ChevronDown className={cn("size-4 transition-transform duration-200", isOpen && "rotate-180")} />
                    )}
                  </div>
                </div>
                {mode === "accordion" && isOpen && (
                  <div className="mt-3 border-t pt-3">
                    <PurchaseDetailContent purchase={p} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
        {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Belum ada transaksi pembelian.</p>}

        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <span>{meta.total} faktur · Halaman {page}/{totalPages}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft /></Button>
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight /></Button>
          </div>
        </div>
      </Card>

      <Dialog open={!!selected} onClose={() => setSelected(null)} size="xl" title={`Detail Pembelian ${selected?.invoiceNo ?? ""}`}>
        {selected && <PurchaseDetailContent purchase={selected} />}
      </Dialog>
    </div>
  );
}
