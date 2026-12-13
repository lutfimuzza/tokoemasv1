"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Gem, Landmark, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { useToken } from "@/components/pos/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface SummaryData {
  period: { from: string; to: string };
  accounts: {
    cashIn: number;
    cashOut: number;
    cashBalance: number;
    totalBankBalance: number;
    otherBankBalance: number;
    totalLiquid: number;
    banks: {
      id: string;
      code: string;
      name: string;
      accountNumber: string;
      accountHolder: string;
      inAmount: number;
      outAmount: number;
      balance: number;
    }[];
  };
  periodSummary: {
    salesTotal: number;
    salesTunai: number;
    salesBank: number;
    servicesTotal: number;
    servicesTunai: number;
    servicesBank: number;
    manualInTotal: number;
    totalIncome: number;
    buybackTotal: number;
    supplierTotal: number;
    barangLuarTotal: number;
    manualOutTotal: number;
    withdrawalTotal?: number;
    totalExpense: number;
    netCashflow: number;
  };
  assets: {
    stockAssetValue: number;
    stockWeight: number;
    stockByType: {
      itemTypeId: string;
      code: string;
      name: string;
      quantity: number;
      itemCount: number;
      weight: number;
      value: number;
    }[];
    totalWealth: number;
  };
}

function jakartaYmd(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export default function RingkasanKeuanganPage() {
  const token = useToken();
  const [from, setFrom] = useState(() => `${jakartaYmd(0).slice(0, 8)}01`);
  const [to, setTo] = useState(() => jakartaYmd(0));
  const [data, setData] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [assetDetailsOpen, setAssetDetailsOpen] = useState(false);
  const [assetTypeFilter, setAssetTypeFilter] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/finance/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, token);
      setData(res.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const assetTypes = data?.assets.stockByType ?? [];
  const visibleAssetTypes = assetTypeFilter
    ? assetTypes.filter((type) => type.itemTypeId === assetTypeFilter)
    : assetTypes;
  const visibleAssetWeight = visibleAssetTypes.reduce((sum, type) => sum + type.weight, 0);
  const visibleAssetValue = visibleAssetTypes.reduce((sum, type) => sum + type.value, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Ringkasan Keuangan</h1>
          <p className="text-sm text-muted-foreground">
            Saldo Kas Tunai, rincian saldo per Bank, arus kas periode, dan total aset toko.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => { const t = jakartaYmd(0); setFrom(t); setTo(t); }}>
              Hari Ini
            </Button>
            <Button size="sm" variant="outline" onClick={() => { setFrom(jakartaYmd(6)); setTo(jakartaYmd(0)); }}>
              7 Hari
            </Button>
            <Button size="sm" variant="outline" onClick={() => { const t = jakartaYmd(0); setFrom(`${t.slice(0, 8)}01`); setTo(t); }}>
              Bulan Ini
            </Button>
          </div>
          <div>
            <Label className="text-xs">Dari</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36" />
          </div>
          <div>
            <Label className="text-xs">Sampai</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36" />
          </div>
        </div>
      </div>

      {loading || !data ? (
        <Card className="grid place-items-center p-12 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </Card>
      ) : (
        <>
          {/* Kartu Posisi Saldo & Kekayaan */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Saldo Kas Tunai (Laci)</span>
                <Wallet className="size-4 text-amber-600" />
              </div>
              <p className="mt-1.5 text-2xl font-bold">{rupiah(data.accounts.cashBalance)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Masuk {rupiah(data.accounts.cashIn)} · Keluar {rupiah(data.accounts.cashOut)}
              </p>
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Total Saldo Bank</span>
                <Landmark className="size-4 text-amber-600" />
              </div>
              <p className="mt-1.5 text-2xl font-bold">{rupiah(data.accounts.totalBankBalance)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {data.accounts.banks.length} rekening terdaftar
              </p>
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Nilai Aset Stok Emas</span>
                <Gem className="size-4 text-amber-600" />
              </div>
              <p className="mt-1.5 text-2xl font-bold">{rupiah(data.assets.stockAssetValue)}</p>
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{data.assets.stockWeight.toFixed(3)} gram · nilai estimasi</span>
                <Button size="sm" variant="ghost" className="h-auto p-0 text-[11px] text-primary" onClick={() => setAssetDetailsOpen(true)}>
                  Rincian aset
                </Button>
              </div>
            </Card>

            <Card className="p-4 ring-1 ring-amber-500/30">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Total Aset (Uang + Emas)</span>
                <Wallet className="size-4 text-primary" />
              </div>
              <p className="gold-text mt-1.5 text-2xl font-bold">{rupiah(data.assets.totalWealth)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Likuid (Kas+Bank): {rupiah(data.accounts.totalLiquid)}
              </p>
            </Card>
          </div>

          {/* Rincian Saldo per Rekening Bank */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div>
                <h2 className="font-semibold">Rincian Saldo per Bank</h2>
                <p className="text-xs text-muted-foreground">Akumulasi pemasukan &amp; pengeluaran setiap rekening bank s/d {data.period.to}.</p>
              </div>
              <Link href="/keuangan/arus-kas" className="text-xs font-medium text-primary hover:underline">
                Lihat Arus Kas →
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-3 font-medium">Bank</th>
                    <th className="px-4 py-3 font-medium">No. Rekening / Atas Nama</th>
                    <th className="px-4 py-3 text-right font-medium">Total Masuk</th>
                    <th className="px-4 py-3 text-right font-medium">Total Keluar</th>
                    <th className="px-4 py-3 text-right font-medium">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {data.accounts.banks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted-foreground">
                        Belum ada rekening bank di Data Master → Bank.
                      </td>
                    </tr>
                  ) : (
                    data.accounts.banks.map((b) => (
                      <tr key={b.id} className="border-b last:border-0 hover:bg-primary/5">
                        <td className="px-4 py-3 font-semibold">{b.name} <span className="text-xs font-normal text-muted-foreground">({b.code})</span></td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">{b.accountNumber} · {b.accountHolder}</td>
                        <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400">+ {rupiah(b.inAmount)}</td>
                        <td className="px-4 py-3 text-right text-rose-600 dark:text-rose-400">- {rupiah(b.outAmount)}</td>
                        <td className="px-4 py-3 text-right font-bold">{rupiah(b.balance)}</td>
                      </tr>
                    ))
                  )}
                  {data.accounts.otherBankBalance !== 0 && (
                    <tr className="border-t bg-muted/30">
                      <td className="px-4 py-2.5 text-xs font-medium" colSpan={4}>Transaksi Bank tanpa pilihan rekening</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{rupiah(data.accounts.otherBankBalance)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Pemasukan vs Pengeluaran Periode */}
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
                  <ArrowDownLeft className="size-4" /> Pemasukan Periode
                </h2>
                <span className="text-lg font-bold text-emerald-600">{rupiah(data.periodSummary.totalIncome)}</span>
              </div>
              <div className="space-y-2 border-t pt-3 text-sm">
                <div className="flex justify-between">
                  <span>Penjualan POS <span className="text-xs text-muted-foreground">(Tunai {rupiah(data.periodSummary.salesTunai)} · Bank {rupiah(data.periodSummary.salesBank)})</span></span>
                  <span className="font-medium">{rupiah(data.periodSummary.salesTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Layanan Toko <span className="text-xs text-muted-foreground">(Tunai {rupiah(data.periodSummary.servicesTunai)} · Bank {rupiah(data.periodSummary.servicesBank)})</span></span>
                  <span className="font-medium">{rupiah(data.periodSummary.servicesTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pemasukan Operasional / Modal</span>
                  <span className="font-medium">{rupiah(data.periodSummary.manualInTotal)}</span>
                </div>
              </div>
            </Card>

            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-400">
                  <ArrowUpRight className="size-4" /> Pengeluaran Periode
                </h2>
                <span className="text-lg font-bold text-rose-600">{rupiah(data.periodSummary.totalExpense)}</span>
              </div>
              <div className="space-y-2 border-t pt-3 text-sm">
                <div className="flex justify-between">
                  <span>Buyback Konsumen</span>
                  <span className="font-medium">{rupiah(data.periodSummary.buybackTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pembelian Supplier</span>
                  <span className="font-medium">{rupiah(data.periodSummary.supplierTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pembelian Barang Lain</span>
                  <span className="font-medium">{rupiah(data.periodSummary.barangLuarTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pengeluaran Operasional</span>
                  <span className="font-medium">{rupiah(data.periodSummary.manualOutTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Kas Keluar (Penarikan Dana)</span>
                  <span className="font-medium">{rupiah(data.periodSummary.withdrawalTotal ?? 0)}</span>
                </div>
              </div>
            </Card>
          </div>

          <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
            <span className="text-sm font-medium">Arus Kas Bersih Periode ({data.period.from} s/d {data.period.to})</span>
            <span className={`text-xl font-bold ${data.periodSummary.netCashflow >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
              {data.periodSummary.netCashflow >= 0 ? "+ " : ""}{rupiah(data.periodSummary.netCashflow)}
            </span>
          </Card>

          <Dialog open={assetDetailsOpen} onClose={() => setAssetDetailsOpen(false)} title="Rincian Aset Stok Emas" size="lg">
            <div className="space-y-4">
              <div>
                <Label className="text-xs">Filter jenis barang</Label>
                <Select value={assetTypeFilter} onChange={(event) => setAssetTypeFilter(event.target.value)}>
                  <option value="">Semua jenis barang</option>
                  {assetTypes.map((type) => (
                    <option key={type.itemTypeId} value={type.itemTypeId}>{type.name}</option>
                  ))}
                </Select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Card className="p-3">
                  <p className="text-xs text-muted-foreground">Total Berat</p>
                  <p className="mt-1 font-bold">{visibleAssetWeight.toFixed(3)} gram</p>
                </Card>
                <Card className="p-3">
                  <p className="text-xs text-muted-foreground">Estimasi Nilai</p>
                  <p className="mt-1 font-bold">{rupiah(visibleAssetValue)}</p>
                </Card>
              </div>
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                      <th className="p-3">Jenis Barang</th>
                      <th className="p-3 text-right">Jumlah Stok</th>
                      <th className="p-3 text-right">Berat</th>
                      <th className="p-3 text-right">Estimasi Nilai</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleAssetTypes.length ? visibleAssetTypes.map((type) => (
                      <tr key={type.itemTypeId} className="border-b last:border-0">
                        <td className="p-3 font-medium">{type.name}</td>
                        <td className="p-3 text-right">{type.quantity} pcs ({type.itemCount} kode)</td>
                        <td className="p-3 text-right">{type.weight.toFixed(3)} gram</td>
                        <td className="p-3 text-right font-semibold">{rupiah(type.value)}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">Tidak ada stok untuk jenis ini.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">Nilai dihitung dari berat stok × harga jual kadar saat ini.</p>
            </div>
          </Dialog>
        </>
      )}
    </div>
  );
}
