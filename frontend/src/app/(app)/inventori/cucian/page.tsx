"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Flame, History, Loader2, Plus, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram } from "@/lib/format";
import { STATUS_LABEL, type Item, type ItemStatus } from "@/lib/types";
import { ItemThumb } from "@/components/inventory/item-bits";
import { ItemPicker } from "@/components/inventory/item-picker";
import { useToken } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

interface LaundryItem extends Item {
  sourceItem?: {
    id: string;
    code: string;
    series: string;
    weight: string | number;
    stock: number;
    status: string;
  } | null;
}

interface LaundryHistory {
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

export default function KelolaCucianPage() {
  const token = useToken();
  const [tab, setTab] = useState<"active" | "history">("active");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<LaundryItem[]>([]);
  const [history, setHistory] = useState<LaundryHistory[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal selesai cuci / lebur
  const [target, setTarget] = useState<{ item: LaundryItem; toStatus: "READY" | "LEBUR" } | null>(null);
  const [qty, setQty] = useState("1");
  const [newWeight, setNewWeight] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // Modal kirim etalase -> cuci poles
  const [sendOpen, setSendOpen] = useState(false);
  const [sendItem, setSendItem] = useState<Item | null>(null);
  const [sendQty, setSendQty] = useState("1");
  const [sendNote, setSendNote] = useState("");

  async function load() {
    if (!token) return;
    setLoading(true);
    try {
      const r = await apiFetch(`/inventory/laundry?q=${encodeURIComponent(q)}`, token);
      setRows(r.data ?? []);
      setHistory(r.history ?? []);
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

  const totalQty = useMemo(() => rows.reduce((s, r) => s + r.stock, 0), [rows]);
  const totalWeight = useMemo(() => rows.reduce((s, r) => s + Number(r.totalWeight), 0), [rows]);

  function openProcess(item: LaundryItem, toStatus: "READY" | "LEBUR") {
    setTarget({ item, toStatus });
    setQty(String(item.stock));
    setNewWeight(String(Number(item.weight)));
    setNote("");
  }

  async function submitProcess(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    if (!target) return;
    const n = Number(qty);
    const w = Number(newWeight);
    if (!Number.isInteger(n) || n < 1 || n > target.item.stock) {
      return toast.error(`Jumlah harus 1–${target.item.stock}`);
    }
    if (!(w > 0)) return toast.error("Berat harus > 0");

    savingRef.current = true;
    setSaving(true);
    try {
      await apiFetch("/inventory/status", token, {
        method: "POST",
        body: JSON.stringify({
          itemId: target.item.id,
          qty: n,
          toStatus: target.toStatus,
          newWeight: w,
          note: note.trim() || undefined,
        }),
      });
      toast.success(
        target.toStatus === "READY"
          ? "Barang selesai dicuci dan masuk Etalase"
          : "Barang dipindahkan ke status Lebur"
      );
      setTarget(null);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function submitSend(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    if (!sendItem) return toast.error("Pilih barang etalase terlebih dahulu");
    const n = Number(sendQty);
    if (!Number.isInteger(n) || n < 1 || n > sendItem.stock) {
      return toast.error(`Jumlah harus 1–${sendItem.stock}`);
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await apiFetch("/inventory/status", token, {
        method: "POST",
        body: JSON.stringify({
          itemId: sendItem.id,
          qty: n,
          toStatus: "CUCI_POLES",
          note: sendNote.trim() || undefined,
        }),
      });
      toast.success(`${sendItem.code} dikirim ke Cuci / Poles`);
      setSendOpen(false);
      setSendItem(null);
      setSendQty("1");
      setSendNote("");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const oldW = target ? Number(target.item.weight) : 0;
  const nextW = Number(newWeight) || 0;
  const sameW = target && Math.abs(oldW - nextW) < 0.0005;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kelola Cucian</h1>
          <p className="text-sm text-muted-foreground">
            Daftar khusus barang yang sedang dalam proses Cuci / Poles beserta asal barangnya.
          </p>
        </div>
        <Button onClick={() => setSendOpen(true)}>
          <Plus className="size-4" /> Cuci Barang Etalase
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Jenis Barang Dicuci</p>
          <p className="mt-1 text-2xl font-bold">{rows.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Qty Cucian</p>
          <p className="mt-1 text-2xl font-bold">{totalQty} pcs</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Berat Cucian</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400">{gram(totalWeight)}</p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 rounded-2xl bg-muted/60 p-1">
          <button
            type="button"
            onClick={() => setTab("active")}
            className={`rounded-xl px-4 py-1.5 text-sm font-medium transition ${
              tab === "active" ? "gold-gradient" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Sedang Dicuci ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-sm font-medium transition ${
              tab === "history" ? "gold-gradient" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <History className="size-3.5" /> Riwayat Cucian ({history.length})
          </button>
        </div>

        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kode atau seri cucian..." className="pl-9" />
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
                  <th className="px-4 py-3 font-medium">Qty / Berat</th>
                  <th className="px-4 py-3 font-medium">Alur Status</th>
                  <th className="px-4 py-3 font-medium">Operator</th>
                  <th className="px-4 py-3 font-medium">Catatan</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-muted-foreground">
                      <Loader2 className="mx-auto size-5 animate-spin" />
                    </td>
                  </tr>
                ) : history.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-muted-foreground">
                      Belum ada riwayat cucian.
                    </td>
                  </tr>
                ) : (
                  history.map((h) => {
                    const statusLabel =
                      h.fromStatus && h.toStatus
                        ? `${STATUS_LABEL[h.fromStatus]} → ${STATUS_LABEL[h.toStatus]}`
                        : h.toStatus
                          ? `Masuk ${STATUS_LABEL[h.toStatus]}`
                          : h.fromStatus
                            ? `Keluar ${STATUS_LABEL[h.fromStatus]}`
                            : "-";
                    return (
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
                        <td className="whitespace-nowrap px-4 py-2.5 font-medium">
                          {h.qty} pcs · {gram(Number(h.item.weight) * h.qty)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant={h.toStatus === "READY" ? "gold" : "muted"}>{statusLabel}</Badge>
                        </td>
                        <td className="px-4 py-2.5">{h.user.name}</td>
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">{h.note ?? "-"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="divide-y md:hidden">
            {history.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">Belum ada riwayat cucian.</p>
            ) : (
              history.map((h) => (
                <div key={h.id} className="space-y-1 p-4 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{h.item.code} · {h.item.series}</span>
                    <Badge variant={h.toStatus === "READY" ? "gold" : "muted"}>
                      {h.fromStatus && h.toStatus
                        ? `${STATUS_LABEL[h.fromStatus]} → ${STATUS_LABEL[h.toStatus]}`
                        : h.toStatus
                          ? STATUS_LABEL[h.toStatus]
                          : "-"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {new Date(h.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })} · {h.qty} pcs · {gram(Number(h.item.weight) * h.qty)} · {h.user.name}
                  </p>
                  {h.note && <p className="text-xs text-muted-foreground">{h.note}</p>}
                </div>
              ))
            )}
          </div>
        </Card>
      ) : (
      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Barang</th>
                <th className="px-4 py-3 font-medium">Asal Barang</th>
                <th className="px-4 py-3 font-medium">Berat</th>
                <th className="px-4 py-3 font-medium">Qty</th>
                <th className="px-4 py-3 font-medium">Total Berat</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    <Sparkles className="mx-auto mb-1 size-8 opacity-40" />
                    Tidak ada barang yang sedang dicuci / poles.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <ItemThumb image={r.image} className="size-10" />
                        <div>
                          <div className="font-semibold">{r.code}</div>
                          <div className="text-xs text-muted-foreground">
                            {r.series} · {r.purity.code}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {r.sourceItem ? (
                        <Badge variant="gold">Dari Etalase: {r.sourceItem.code}</Badge>
                      ) : (
                        <Badge variant="muted">Buyback / Supplier / Langsung</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">{gram(r.weight)}</td>
                    <td className="px-4 py-3 font-medium">{r.stock}</td>
                    <td className="px-4 py-3 font-semibold">{gram(r.totalWeight)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" onClick={() => openProcess(r, "READY")}>
                          <ArrowRight className="size-3.5" /> Masuk Etalase
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openProcess(r, "LEBUR")}>
                          <Flame className="size-3.5 text-destructive" /> Lebur
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((r) => (
            <div key={r.id} className="space-y-2 p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{r.code} · {r.series}</p>
                  <p className="text-xs text-muted-foreground">{r.purity.code} · {gram(r.weight)} × {r.stock} ({gram(r.totalWeight)})</p>
                </div>
                {r.sourceItem ? (
                  <Badge variant="gold">Dari {r.sourceItem.code}</Badge>
                ) : (
                  <Badge variant="muted">Non-Etalase</Badge>
                )}
              </div>
              <div className="flex gap-2">
                <Button size="sm" className="flex-1" onClick={() => openProcess(r, "READY")}>
                  <ArrowRight className="size-3.5" /> Masuk Etalase
                </Button>
                <Button size="sm" variant="outline" onClick={() => openProcess(r, "LEBUR")}>
                  <Flame className="size-3.5 text-destructive" /> Lebur
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
      )}

      {/* Dialog Selesai Cuci / Lebur */}
      <Dialog
        open={!!target}
        onClose={() => setTarget(null)}
        title={target?.toStatus === "READY" ? "Selesai Cuci → Masuk Etalase" : "Pindahkan ke Lebur (Final)"}
      >
        {target && (
          <form onSubmit={submitProcess} className="space-y-4">
            <div className="rounded-xl border bg-muted/40 p-3 text-sm">
              <p className="font-semibold">{target.item.code} · {target.item.series}</p>
              <p className="text-xs text-muted-foreground">
                Berat awal: {gram(target.item.weight)} · Stok cucian: {target.item.stock} pcs
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Jumlah (pcs)</Label>
                <Input type="number" min={1} max={target.item.stock} value={qty} onChange={(e) => setQty(e.target.value)} />
              </div>
              <div>
                <Label>Berat Setelah Poles (gram)</Label>
                <Input type="number" step="0.001" min={0.001} value={newWeight} onChange={(e) => setNewWeight(e.target.value)} />
              </div>
            </div>

            <div>
              <Label>Catatan (opsional)</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Keterangan hasil poles..." />
            </div>

            {target.toStatus === "READY" ? (
              <p className="rounded-lg bg-primary/10 p-2.5 text-xs">
                {sameW && target.item.sourceItem
                  ? `Berat sama (${gram(oldW)}): +${qty} pcs akan otomatis kembali ke stok asal (${target.item.sourceItem.code}).`
                  : sameW
                    ? `Berat sama (${gram(oldW)}): status barang ${target.item.code} diubah menjadi Ready (Etalase).`
                    : Number(qty) === target.item.stock
                      ? `Berat berubah (${gram(oldW)} → ${gram(nextW)}): berat & status ${target.item.code} langsung diperbarui (kode tetap ${target.item.code}).`
                      : `Berat berubah & sebagian stok dipindah: akan dibuat kode barang baru dengan berat ${gram(nextW)}.`}
              </p>
            ) : (
              <p className="rounded-lg bg-destructive/10 p-2.5 text-xs text-destructive">
                Perhatian: Barang yang diubah ke status <b>Lebur</b> bersifat final dan tidak bisa dimasukkan ke Etalase lagi.
              </p>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setTarget(null)}>Batal</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" />} Simpan
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* Dialog Kirim Etalase -> Cuci/Poles */}
      <Dialog open={sendOpen} onClose={() => setSendOpen(false)} title="Kirim Barang Etalase ke Cuci / Poles">
        <form onSubmit={submitSend} className="space-y-4">
          <ItemPicker
            value={sendItem}
            onChange={(i) => {
              setSendItem(i);
              setSendQty("1");
            }}
            params="status=READY&inStock=1"
          />
          <div>
            <Label>Jumlah yang Dicuci</Label>
            <Input
              type="number"
              min={1}
              max={sendItem?.stock ?? 1}
              value={sendQty}
              onChange={(e) => setSendQty(e.target.value)}
            />
          </div>
          <div>
            <Label>Catatan (opsional)</Label>
            <Input value={sendNote} onChange={(e) => setSendNote(e.target.value)} placeholder="Mis. poles kusam..." />
          </div>
          {sendItem && (
            <p className="rounded-lg bg-primary/10 p-2.5 text-xs">
              {Number(sendQty) < sendItem.stock
                ? `Sebagian stok (${sendQty} dari ${sendItem.stock}) dikirim ke Cuci/Poles dengan mencatat asal ${sendItem.code}. Jika nanti beratnya sama saat selesai poles, akan kembali +${sendQty} ke ${sendItem.code}.`
                : `Seluruh stok ${sendItem.code} dipindah ke Cuci/Poles (kode tetap ${sendItem.code}).`}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSendOpen(false)}>Batal</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Kirim ke Cucian
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
