"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpFromLine, Flame, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram } from "@/lib/format";
import { STATUS_LABEL, type Item, type ItemStatus } from "@/lib/types";
import { ItemThumb } from "@/components/inventory/item-bits";
import { useToken } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface LeburHistory {
  id: string;
  type: string;
  qty: number;
  fromStatus?: ItemStatus | null;
  toStatus?: ItemStatus | null;
  note?: string | null;
  createdAt: string;
  item: { code: string; series: string; image?: string | null; weight: string | number; purity: { code: string } };
  user: { name: string };
}

export default function DataLeburPage() {
  const token = useToken();
  const [tab, setTab] = useState<"history" | "active">("history");
  const [q, setQ] = useState("");
  const [history, setHistory] = useState<LeburHistory[]>([]);
  const [activeItems, setActiveItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    if (!token) return;
    setLoading(true);
    try {
      const r = await apiFetch(`/inventory/lebur?q=${encodeURIComponent(q)}`, token);
      setHistory(r.data ?? []);
      setActiveItems(r.activeItems ?? []);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [token, q]);

  const totalQty = useMemo(() => history.reduce((s, h) => s + h.qty, 0), [history]);
  const totalWeight = useMemo(() => history.reduce((s, h) => s + Number(h.item.weight) * h.qty, 0), [history]);

  async function releaseStock(item: Item) {
    if (!confirm(`Keluarkan semua stok lebur ${item.code} (${item.stock} pcs · ${gram(item.totalWeight)})?`)) return;
    setBusyId(item.id);
    try {
      await apiFetch("/inventory/out", token, {
        method: "POST",
        body: JSON.stringify({ itemId: item.id, qty: item.stock, note: "Keluarkan stok lebur" }),
      });
      toast.success(`${item.code} dikeluarkan dari stok`);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Data Lebur</h1>
        <p className="text-sm text-muted-foreground">
          Rekap seluruh barang yang dilebur dari Etalase, Cuci/Poles, maupun Buyback / Beli Lain.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Catatan Lebur</p>
          <p className="mt-1 text-2xl font-bold">{history.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Qty Dilebur</p>
          <p className="mt-1 text-2xl font-bold">{totalQty} pcs</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Berat Dilebur</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400">{gram(totalWeight)}</p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 rounded-2xl bg-muted/60 p-1">
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-sm font-medium transition ${
              tab === "history" ? "gold-gradient" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Flame className="size-3.5" /> Riwayat Lebur ({history.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("active")}
            className={`rounded-xl px-4 py-1.5 text-sm font-medium transition ${
              tab === "active" ? "gold-gradient" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Stok Lebur Aktif ({activeItems.length})
          </button>
        </div>

        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kode atau seri..." className="pl-9" />
        </div>
      </div>

      {tab === "history" ? (
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Waktu</th>
                  <th className="px-4 py-3 font-medium">Barang</th>
                  <th className="px-4 py-3 font-medium">Asal Status</th>
                  <th className="px-4 py-3 font-medium">Qty</th>
                  <th className="px-4 py-3 font-medium">Total Berat</th>
                  <th className="px-4 py-3 font-medium">Operator</th>
                  <th className="px-4 py-3 font-medium">Catatan</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      <Loader2 className="mx-auto size-5 animate-spin" />
                    </td>
                  </tr>
                ) : history.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      <Flame className="mx-auto mb-1 size-8 opacity-40" />
                      Belum ada data barang yang dilebur.
                    </td>
                  </tr>
                ) : (
                  history.map((h) => (
                    <tr key={h.id} className="border-b last:border-0 hover:bg-primary/5">
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                        {new Date(h.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <ItemThumb image={h.item.image} className="size-9" />
                          <div>
                            <div className="font-medium">{h.item.code}</div>
                            <div className="text-xs text-muted-foreground">
                              {h.item.series} · {h.item.purity.code}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant="muted">
                          {h.fromStatus ? STATUS_LABEL[h.fromStatus] : h.type === "PEMBELIAN" ? "Pembelian" : "-"} → Lebur
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 font-medium">{h.qty}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-amber-700 dark:text-amber-400">
                        {gram(Number(h.item.weight) * h.qty)}
                      </td>
                      <td className="px-4 py-2.5">{h.user.name}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">{h.note ?? "-"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="divide-y md:hidden">
            {history.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">Belum ada data barang yang dilebur.</p>
            ) : (
              history.map((h) => (
                <div key={h.id} className="space-y-1 p-4 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{h.item.code} · {h.item.series}</span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">{gram(Number(h.item.weight) * h.qty)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {new Date(h.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })} · {h.qty} pcs · {h.user.name}
                  </p>
                  {h.note && <p className="text-xs text-muted-foreground">{h.note}</p>}
                </div>
              ))
            )}
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y">
            {activeItems.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">Tidak ada stok berstatus Lebur yang aktif.</p>
            ) : (
              activeItems.map((it) => (
                <div key={it.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                  <div className="flex items-center gap-3">
                    <ItemThumb image={it.image} className="size-10" />
                    <div>
                      <p className="font-semibold">{it.code} · {it.series}</p>
                      <p className="text-xs text-muted-foreground">
                        {it.purity.code} · {gram(it.weight)} × {it.stock} pcs = <b>{gram(it.totalWeight)}</b>
                      </p>
                    </div>
                  </div>
                  <Button size="sm" variant="outline" disabled={busyId === it.id} onClick={() => releaseStock(it)}>
                    <ArrowUpFromLine className="size-3.5" /> Keluarkan Stok
                  </Button>
                </div>
              ))
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
