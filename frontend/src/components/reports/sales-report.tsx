"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, Loader2, Printer, Receipt, Search, Wallet } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { assetUrl } from "@/lib/api";
import { gram, rupiah } from "@/lib/format";
import { printCustomReceipt, printDualReceipt, type PrinterConfig } from "@/lib/print-receipt";
import type { Option } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/crud/crud-page";
import { ItemThumb } from "@/components/inventory/item-bits";

interface SaleRow {
  id: string;
  invoiceNo: string;
  date: string;
  subtotal: string;
  discount: string;
  total: string;
  paidAmount: string;
  note?: string | null;
  customer?: { name: string; memberNo?: string | null } | null;
  user: { name: string };
  paymentMethod: { name: string };
  bank?: { name: string; accountNumber: string } | null;
  items: {
    id: string;
    series: string;
    itemCode: string;
    purityCode: string;
    image?: string | null;
    weight: string;
    qty: number;
    pricePerGram: string;
    labor: string;
    discount: string;
    subtotal: string;
    total: string;
    boughtBackQty: number;
    isBoughtBack: boolean;
    item: { image?: string | null; itemType: { name: string } };
  }[];
}

function SaleDetailContent({
  sale,
  onPrint,
  onPrintCustom,
  onPreview,
}: {
  sale: SaleRow;
  onPrint: (s: SaleRow) => void;
  onPrintCustom: (s: SaleRow) => void;
  onPreview: (url: string, title: string) => void;
}) {
  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-white/40 p-3.5 dark:bg-white/5 sm:grid-cols-4">
        <div>
          <div className="text-xs text-muted-foreground">No. Faktur</div>
          <div className="whitespace-nowrap font-semibold">{sale.invoiceNo}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Operator</div>
          <div className="font-medium">{sale.user.name}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Konsumen</div>
          <div className="font-medium">
            {sale.customer ? `${sale.customer.name}${sale.customer.memberNo ? ` (${sale.customer.memberNo})` : ""}` : "Umum"}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Metode Pembayaran</div>
          <div className="font-medium">
            {sale.paymentMethod.name}
            {sale.bank ? ` · ${sale.bank.name}` : ""}
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {sale.items.map((it) => (
          <div key={it.id} className="flex flex-col justify-between gap-3 rounded-2xl border bg-white/35 p-3.5 dark:bg-white/5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-3">
              {it.item.image ? (
                <button
                  type="button"
                  onClick={() => onPreview(assetUrl(it.item.image)!, `${it.series} (Data Barang)`)}
                  className="shrink-0 rounded-xl transition-transform hover:scale-105"
                  title="Lihat foto barang"
                >
                  <ItemThumb image={it.item.image} className="size-14" />
                </button>
              ) : (
                <ItemThumb image={it.item.image} className="size-14" />
              )}
              {it.image && (
                <button
                  type="button"
                  onClick={() => onPreview(assetUrl(it.image)!, `${it.series} (Real Pict)`)}
                  className="shrink-0 text-center transition-transform hover:scale-105"
                  title="Klik untuk memperbesar Real Pict"
                >
                  <ItemThumb image={it.image} className="size-14 ring-2 ring-primary/60" />
                  <span className="text-[9px] font-medium text-amber-700 dark:text-amber-300">Real Pict</span>
                </button>
              )}
              <div className="min-w-0">
                <div className="font-semibold">{it.series}</div>
                <div className="text-xs text-muted-foreground">
                  {it.itemCode} · {it.item.itemType.name} · {it.purityCode} · {gram(it.weight)} × {it.qty}
                </div>
                <div className="mt-1.5">
                  {it.isBoughtBack ? (
                    <Badge tone="gold">Sudah Buyback ({it.boughtBackQty}/{it.qty})</Badge>
                  ) : (
                    <Badge tone="green">Belum Buyback</Badge>
                  )}
                </div>
              </div>
            </div>
            <div className="w-full shrink-0 space-y-1 border-t pt-2 text-xs sm:w-52 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Harga Jual/g</span><span className="whitespace-nowrap">{rupiah(it.pricePerGram)}</span></div>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Ongkos</span><span className="whitespace-nowrap">{rupiah(it.labor)}</span></div>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Subtotal</span><span className="whitespace-nowrap">{rupiah(it.subtotal)}</span></div>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Diskon</span><span className="whitespace-nowrap">- {rupiah(it.discount)}</span></div>
              <div className="flex justify-between gap-3 border-t pt-1 font-semibold"><span>Total Item</span><span className="whitespace-nowrap">{rupiah(it.total)}</span></div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col-reverse gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onPrint(sale)}>
            <Printer /> Cetak Nota (2 Rangkap)
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => onPrintCustom(sale)}>
            <Printer /> Cetak Nota Custom
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-x-4">
          {sale.note && <span className="col-span-2 text-muted-foreground sm:col-span-1">Catatan: {sale.note}</span>}
          <span className="text-muted-foreground">Subtotal {rupiah(sale.subtotal)}</span>
          <span className="text-right text-muted-foreground sm:text-left">Diskon {rupiah(sale.discount)}</span>
          <span className="text-muted-foreground">
            Dibayar <b className="text-foreground">{rupiah(Number(sale.paidAmount || sale.total))}</b>
          </span>
          <span className="text-right text-muted-foreground sm:text-left">
            Kembalian <b className="text-emerald-700 dark:text-emerald-300">{rupiah(Math.max(0, Number(sale.paidAmount || sale.total) - Number(sale.total)))}</b>
          </span>
          <span className="col-span-2 text-right text-base font-bold text-amber-700 dark:text-amber-300 sm:col-span-1">Total {rupiah(sale.total)}</span>
        </div>
      </div>
    </div>
  );
}

export function SalesReport({ mode }: { mode: "modal" | "accordion" }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";

  const [methods, setMethods] = useState<Option[]>([]);
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [methodId, setMethodId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [meta, setMeta] = useState({ total: 0, pageSize: 10 });
  const [summary, setSummary] = useState<{
    totalTransactions: number;
    totalAmount: string | number;
    byPaymentMethod: { id: string; name: string; count: number; total: string | number }[];
  }>({ totalTransactions: 0, totalAmount: 0, byPaymentMethod: [] });
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SaleRow | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    apiFetch("/master/jenis-pembayaran?all=1", token)
      .then((r) => setMethods(r.data))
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
      if (methodId) qs.set("paymentMethodId", methodId);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiFetch(`/reports/sales?${qs}`, token);
      setRows(res.data);
      setMeta(res.meta);
      if (res.summary) setSummary(res.summary);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, dq, methodId, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (id: string) => setExpanded((s) => ({ ...s, [id]: !s[id] }));
  const fmtDate = (d: string) => new Date(d).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));

  async function handlePrint(sale: SaleRow, custom = false) {
    try {
      const [sRes, pRes] = await Promise.all([
        apiFetch("/settings/store/public", token),
        apiFetch<{ data: PrinterConfig }>("/settings/printer", token),
      ]);
      if (custom) printCustomReceipt(sale, pRes.data);
      else printDualReceipt(sale, sRes.data ?? { name: "Toko Emas" }, pRes.data);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {mode === "modal" ? "Daftar Penjualan" : "Ringkasan Penjualan"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {mode === "modal"
            ? "Klik tombol Detail untuk melihat rincian faktur dan status buyback."
            : "Klik baris faktur untuk membuka rincian item di bawahnya."}
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari faktur, konsumen, operator..." className="pl-9" />
        </div>
        <Select value={methodId} onChange={(e) => { setMethodId(e.target.value); setPage(1); }}>
          <option value="">Semua metode pembayaran</option>
          {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select>
        <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} aria-label="Dari tanggal" />
        <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} aria-label="Sampai tanggal" />
      </div>

      {mode === "accordion" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <span>Total Transaksi</span>
              <Receipt className="size-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-300">{summary.totalTransactions}</div>
            <div className="mt-1 text-xs text-muted-foreground">Sesuai filter aktif</div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <span>Total Jenis Pembayaran</span>
              <Wallet className="size-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-300">{summary.byPaymentMethod.length}</div>
            <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {summary.byPaymentMethod.length === 0
                ? "Belum ada data"
                : summary.byPaymentMethod.map((pm) => (
                    <div key={pm.id} className="flex justify-between gap-2">
                      <span>{pm.name} ({pm.count}×)</span>
                      <span className="font-medium text-foreground">{rupiah(pm.total)}</span>
                    </div>
                  ))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <span>Total Pembayaran</span>
              <Wallet className="size-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-300">{rupiah(summary.totalAmount)}</div>
            <div className="mt-1 text-xs text-muted-foreground">Akumulasi seluruh faktur terfilter</div>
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
                <th className="px-4 py-3 font-medium">Konsumen</th>
                <th className="px-4 py-3 font-medium">Metode Pembayaran</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const isOpen = !!expanded[s.id];
                return (
                  <Fragment key={s.id}>
                    <tr
                      onClick={mode === "accordion" ? () => toggle(s.id) : undefined}
                      className={cn(
                        "border-b transition-colors last:border-0 hover:bg-primary/5",
                        mode === "accordion" && "cursor-pointer",
                        isOpen && "bg-primary/5"
                      )}
                    >
                      <td className="px-4 py-3 font-medium">{s.invoiceNo}</td>
                      <td className="whitespace-nowrap px-4 py-3">{fmtDate(s.date)}</td>
                      <td className="px-4 py-3">{s.customer?.name ?? "Umum"}</td>
                      <td className="px-4 py-3">
                        <Badge tone="muted">{s.paymentMethod.name}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">{rupiah(s.total)}</td>
                      <td className="px-4 py-2 text-right">
                        {mode === "modal" ? (
                          <Button variant="outline" size="sm" onClick={() => setSelected(s)}>
                            <Eye /> Detail
                          </Button>
                        ) : (
                          <ChevronDown className={cn("ml-auto size-4 transition-transform duration-200", isOpen && "rotate-180")} />
                        )}
                      </td>
                    </tr>
                    {mode === "accordion" && isOpen && (
                      <tr className="border-b bg-white/20 dark:bg-white/[0.02]">
                        <td colSpan={6} className="p-4">
                          <SaleDetailContent sale={s} onPrint={(x) => handlePrint(x, false)} onPrintCustom={(x) => handlePrint(x, true)} onPreview={(url, title) => setPreviewImg({ url, title })} />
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
          {rows.map((s) => {
            const isOpen = !!expanded[s.id];
            return (
              <div key={s.id} className="p-4">
                <div
                  onClick={mode === "accordion" ? () => toggle(s.id) : undefined}
                  className={cn("space-y-2", mode === "accordion" && "cursor-pointer")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{s.invoiceNo}</span>
                    <Badge tone="muted">{s.paymentMethod.name}</Badge>
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{fmtDate(s.date)}</span>
                    <span>{s.customer?.name ?? "Umum"}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="gold-text font-semibold">{rupiah(s.total)}</span>
                    {mode === "modal" ? (
                      <Button variant="outline" size="sm" onClick={() => setSelected(s)}>
                        <Eye /> Detail
                      </Button>
                    ) : (
                      <ChevronDown className={cn("size-4 transition-transform duration-200", isOpen && "rotate-180")} />
                    )}
                  </div>
                </div>
                {mode === "accordion" && isOpen && (
                  <div className="mt-3 border-t pt-3">
                    <SaleDetailContent sale={s} onPrint={(x) => handlePrint(x, false)} onPrintCustom={(x) => handlePrint(x, true)} onPreview={(url, title) => setPreviewImg({ url, title })} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
        {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Belum ada transaksi penjualan.</p>}

        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <span>{meta.total} faktur · Halaman {page}/{totalPages}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft /></Button>
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight /></Button>
          </div>
        </div>
      </Card>

      <Dialog open={!!selected} onClose={() => setSelected(null)} size="xl" title={`Detail Penjualan ${selected?.invoiceNo ?? ""}`}>
        {selected && <SaleDetailContent sale={selected} onPrint={(x) => handlePrint(x, false)} onPrintCustom={(x) => handlePrint(x, true)} onPreview={(url, title) => setPreviewImg({ url, title })} />}
      </Dialog>

      <Dialog open={!!previewImg} onClose={() => setPreviewImg(null)} size="lg" title={previewImg?.title ?? "Preview Foto"}>
        {previewImg && (
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewImg.url} alt={previewImg.title} className="max-h-[75dvh] w-auto rounded-2xl object-contain shadow-lg" />
          </div>
        )}
      </Dialog>
    </div>
  );
}
