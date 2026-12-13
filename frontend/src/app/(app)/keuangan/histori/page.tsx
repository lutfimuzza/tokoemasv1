"use client";

import { useCallback, useEffect, useState } from "react";
import { Calendar, Eye, History, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { useToken } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

type HistorySource = "SALE" | "PURCHASE" | "SERVICE" | "MANUAL" | "SHIFT";

interface HistoryDetail {
  id: string;
  time: string;
  reference: string;
  source: HistorySource;
  category: string;
  direction: "MASUK" | "KELUAR";
  amount: number;
  paymentMethod: string;
  bank: string | null;
  partner: string | null;
  operator: string;
  note: string | null;
}

interface DailyFinanceRow {
  date: string;
  openingCash: number;
  openingModal: number;
  sales: number;
  purchases: number;
  services: number;
  cashIn: number;
  cashOut: number;
  cashWithdrawal: number;
  bankIn: number;
  bankOut: number;
  closingCash: number;
  detailCount: number;
  details: HistoryDetail[];
}

function jakartaYmd(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatTanggal(ymd: string) {
  return new Date(`${ymd}T00:00:00+07:00`).toLocaleDateString("id-ID", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function HistoriKeuanganPage() {
  const token = useToken();
  const [from, setFrom] = useState(() => `${jakartaYmd(0).slice(0, 8)}01`);
  const [to, setTo] = useState(() => jakartaYmd(0));
  const [rows, setRows] = useState<DailyFinanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<DailyFinanceRow | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ data: DailyFinanceRow[] }>(
        `/finance/daily-history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        token
      );
      setRows(res.data);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const totals = rows.reduce(
    (sum, row) => ({
      sales: sum.sales + row.sales,
      purchases: sum.purchases + row.purchases,
      services: sum.services + row.services,
    }),
    { sales: 0, purchases: 0, services: 0 }
  );
  const latestCash = rows[0]?.closingCash ?? 0;

  function setPreset(days: number) {
    setFrom(jakartaYmd(days - 1));
    setTo(jakartaYmd(0));
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Histori Keuangan</h1>
          <p className="text-sm text-muted-foreground">
            Saldo kas harian dan rincian transaksi penjualan, pembelian, layanan, kas, serta bank.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex gap-1">
            {[7, 30].map((days) => (
              <Button key={days} type="button" size="sm" variant="outline" onClick={() => setPreset(days)}>
                {days} Hari
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const today = jakartaYmd(0);
                setFrom(`${today.slice(0, 8)}01`);
                setTo(today);
              }}
            >
              Bulan Ini
            </Button>
          </div>
          <div>
            <Label className="text-xs">Dari</Label>
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="h-9 w-36" />
          </div>
          <div>
            <Label className="text-xs">Sampai</Label>
            <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="h-9 w-36" />
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Saldo Kas Akhir</p>
          <p className="mt-1 text-xl font-bold">{rupiah(latestCash)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Pada tanggal terbaru di rentang</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Penjualan Tunai</p>
          <p className="mt-1 text-xl font-bold text-emerald-600">{rupiah(totals.sales)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Pembelian</p>
          <p className="mt-1 text-xl font-bold text-rose-600">{rupiah(totals.purchases)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Layanan Tunai</p>
          <p className="mt-1 text-xl font-bold text-emerald-600">{rupiah(totals.services)}</p>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        Kolom Modal Awal menampilkan modal shift pertama tiap cabang per hari. Semua pembukaan shift tercatat di detail dan memperbarui saldo kas tanpa menjumlahkan modal berulang. Pembayaran bank ditampilkan terpisah.
        Pesanan web belum dihitung sebagai uang masuk sampai dicatat sebagai transaksi penjualan.
      </p>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[1250px] text-sm">
          <thead className="border-b border-border/60 text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-3">Tanggal</th>
              <th className="p-3 text-right">Uang Awal</th>
              <th className="p-3 text-right">Modal Awal Hari</th>
              <th className="p-3 text-right">Penjualan</th>
              <th className="p-3 text-right">Pembelian</th>
              <th className="p-3 text-right">Layanan</th>
              <th className="p-3 text-right">Kas Masuk</th>
              <th className="p-3 text-right">Pengeluaran</th>
              <th className="p-3 text-right">Penarikan</th>
              <th className="p-3 text-right">Bank Masuk</th>
              <th className="p-3 text-right">Bank Keluar</th>
              <th className="p-3 text-right">Uang Akhir</th>
              <th className="p-3 text-right">Detail</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={13} className="p-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={13} className="p-8 text-center text-muted-foreground">
                  <History className="mx-auto mb-1 size-8 opacity-40" />
                  Tidak ada histori pada rentang tanggal ini.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.date} className="border-b border-border/40 last:border-0 hover:bg-muted/30">
                  <td className="whitespace-nowrap p-3 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-muted-foreground" />
                      {formatTanggal(row.date)}
                    </span>
                  </td>
                  <td className="p-3 text-right font-medium">{rupiah(row.openingCash)}</td>
                  <td className="p-3 text-right font-medium text-emerald-600 dark:text-emerald-400">{rupiah(row.openingModal)}</td>
                  <td className="p-3 text-right text-emerald-600 dark:text-emerald-400">{rupiah(row.sales)}</td>
                  <td className="p-3 text-right text-rose-600 dark:text-rose-400">{rupiah(row.purchases)}</td>
                  <td className="p-3 text-right text-emerald-600 dark:text-emerald-400">{rupiah(row.services)}</td>
                  <td className="p-3 text-right text-emerald-600 dark:text-emerald-400">{rupiah(row.cashIn)}</td>
                  <td className="p-3 text-right text-rose-600 dark:text-rose-400">{rupiah(row.cashOut)}</td>
                  <td className="p-3 text-right text-rose-600 dark:text-rose-400">{rupiah(row.cashWithdrawal)}</td>
                  <td className="p-3 text-right text-emerald-600 dark:text-emerald-400">{rupiah(row.bankIn)}</td>
                  <td className="p-3 text-right text-rose-600 dark:text-rose-400">{rupiah(row.bankOut)}</td>
                  <td className="p-3 text-right font-bold text-violet-700 dark:text-violet-300">{rupiah(row.closingCash)}</td>
                  <td className="p-3 text-right">
                    <Button
                      size="sm"
                      variant={row.detailCount ? "outline" : "ghost"}
                      disabled={!row.detailCount}
                      onClick={() => setSelected(row)}
                    >
                      <Eye className="size-3.5" />
                      Detail ({row.detailCount})
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <div className="flex items-start gap-2 text-xs text-muted-foreground">
        <Wallet className="mt-0.5 size-3.5 shrink-0" />
        Penjualan dan layanan bank masuk ke kolom Bank Masuk, tidak menambah saldo kas tunai.
      </div>

      <Dialog
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Detail Histori Keuangan — ${formatTanggal(selected.date)}` : ""}
        size="xl"
      >
        {selected && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 p-3 text-sm sm:grid-cols-4 lg:grid-cols-5">
              <div><span className="text-xs text-muted-foreground">Uang Awal</span><p className="font-semibold">{rupiah(selected.openingCash)}</p></div>
              <div><span className="text-xs text-muted-foreground">Modal Awal Hari</span><p className="font-semibold text-emerald-600">{rupiah(selected.openingModal)}</p></div>
              <div><span className="text-xs text-muted-foreground">Kas Masuk</span><p className="font-semibold text-emerald-600">{rupiah(selected.cashIn + selected.sales + selected.services)}</p></div>
              <div><span className="text-xs text-muted-foreground">Kas Keluar</span><p className="font-semibold text-rose-600">{rupiah(selected.purchases + selected.cashOut + selected.cashWithdrawal)}</p></div>
              <div><span className="text-xs text-muted-foreground">Uang Akhir</span><p className="font-bold">{rupiah(selected.closingCash)}</p></div>
            </div>
            <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
              {selected.details.map((detail) => (
                <div key={detail.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={detail.direction === "MASUK" ? "gold" : "muted"}>{detail.category}</Badge>
                      <span className="text-xs font-semibold">{detail.reference}</span>
                      <span className="text-xs text-muted-foreground">
                        {new Date(detail.time).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {detail.partner ?? "—"} · {detail.paymentMethod}{detail.bank ? ` · ${detail.bank}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Operator: {detail.operator}{detail.note ? ` · ${detail.note}` : ""}
                    </p>
                  </div>
                  <div className={`shrink-0 font-bold ${detail.direction === "MASUK" ? "text-emerald-600" : "text-rose-600"}`}>
                    {detail.direction === "MASUK" ? "+" : "-"} {rupiah(detail.amount)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
