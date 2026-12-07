"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, Loader2, Repeat } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram } from "@/lib/format";
import { STATUS_LABEL, type Item, type ItemStatus } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/crud/crud-page";
import { ItemPicker } from "@/components/inventory/item-picker";
import { ItemThumb } from "@/components/inventory/item-bits";

type Mode = "in" | "out" | "status";

const MODE_META: Record<Mode, { title: string; hint: string }> = {
  in: { title: "Barang Masuk", hint: "Tambah stok barang yang sudah terdaftar." },
  out: { title: "Barang Keluar", hint: "Kurangi stok (rusak, hilang, dipindahkan, dll.)." },
  status: { title: "Ubah Status Barang", hint: "Mis. CUCI_POLES → READY setelah selesai poles, atau → LEBUR." },
};

const TYPE_LABEL: Record<string, string> = {
  MASUK: "Masuk", KELUAR: "Keluar", UBAH_STATUS: "Ubah Status", PENJUALAN: "Penjualan", PEMBELIAN: "Pembelian",
};

function MovementForm({ mode, onDone, onCancel }: { mode: Mode; onDone: () => void; onCancel: () => void }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [item, setItem] = useState<Item | null>(null);
  const [qty, setQty] = useState("1");
  const [toStatus, setToStatus] = useState<ItemStatus | "">("");
  const [newWeight, setNewWeight] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const pickerParams = mode === "out" || mode === "status" ? "inStock=1" : "";
  const statusOptions = (Object.keys(STATUS_LABEL) as ItemStatus[]).filter((s) => s !== item?.status);
  const oldW = item ? Number(item.weight) : 0;
  const newW = Number(newWeight);
  const diffW = item && newWeight && newW > 0 ? oldW - newW : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!item) return toast.error("Pilih barang terlebih dahulu");
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 1) return toast.error("Jumlah minimal 1");
    if (mode !== "in" && n > item.stock) return toast.error(`Stok hanya ${item.stock}`);
    if (mode === "status" && !toStatus) return toast.error("Pilih status tujuan");
    if (mode === "status" && newWeight && !(newW > 0)) return toast.error("Berat setelah poles harus > 0");

    setSaving(true);
    try {
      await apiFetch(`/inventory/${mode}`, token, {
        method: "POST",
        body: JSON.stringify({
          itemId: item.id,
          qty: n,
          note,
          ...(mode === "status" ? { toStatus, ...(newWeight ? { newWeight: newW } : {}) } : {}),
        }),
      });
      toast.success(`${MODE_META[mode].title} berhasil`);
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">{MODE_META[mode].hint}</p>
      <ItemPicker
        value={item}
        onChange={(i) => {
          setItem(i);
          setToStatus("");
          setNewWeight(i ? String(Number(i.weight)) : "");
        }}
        params={pickerParams}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="qty">Jumlah</Label>
          <Input id="qty" type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        {mode === "status" && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="toStatus">Status Tujuan</Label>
              <Select id="toStatus" value={toStatus} onChange={(e) => setToStatus(e.target.value as ItemStatus)} disabled={!item}>
                <option value="">Pilih...</option>
                {statusOptions.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="newWeight">Berat Setelah Poles / Timbang Ulang (gram)</Label>
              <Input
                id="newWeight"
                type="number"
                step="0.001"
                min={0.001}
                inputMode="decimal"
                disabled={!item}
                value={newWeight}
                onChange={(e) => setNewWeight(e.target.value)}
              />
              {diffW > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Susut tercatat: {gram(diffW)} / pcs (total {gram(diffW * (Number(qty) || 1))}).
                </p>
              )}
            </div>
          </>
        )}
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="note">Catatan</Label>
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opsional" />
        </div>
      </div>
      {mode === "status" && item && (
        <p className="rounded-lg bg-primary/10 p-2 text-xs">
          Jika di status tujuan sudah ada barang dengan seri, kadar, dan berat yang sama, stok akan digabung otomatis tanpa membuat kode baru.
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>Batal</Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="animate-spin" />}
          Simpan
        </Button>
      </div>
    </form>
  );
}

export function ManagePage() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [mode, setMode] = useState<Mode | null>(null);
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<any[]>([]);
  const [meta, setMeta] = useState({ total: 0, pageSize: 10 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/inventory/movements?page=${page}&pageSize=10&type=${type}`, token);
      setRows(res.data);
      setMeta(res.meta);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, type]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));
  const fmtDate = (d: string) => new Date(d).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
  const statusText = (r: any) =>
    r.fromStatus && r.toStatus ? `${STATUS_LABEL[r.fromStatus as ItemStatus]} → ${STATUS_LABEL[r.toStatus as ItemStatus]}` : r.toStatus ? STATUS_LABEL[r.toStatus as ItemStatus] : r.fromStatus ? STATUS_LABEL[r.fromStatus as ItemStatus] : "-";

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Kelola Barang</h1>
        <p className="text-sm text-muted-foreground">Mutasi barang masuk, keluar, dan perpindahan status.</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <Button size="lg" onClick={() => setMode("in")}><ArrowDownToLine /> Barang Masuk</Button>
        <Button size="lg" variant="outline" onClick={() => setMode("out")}><ArrowUpFromLine /> Barang Keluar</Button>
        <Button size="lg" variant="outline" onClick={() => setMode("status")}><Repeat /> Ubah Status</Button>
      </div>

      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Riwayat Mutasi</h2>
        <Select className="max-w-44" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
          <option value="">Semua jenis</option>
          {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                {["Waktu", "Barang", "Jenis", "Qty", "Status", "Operator", "Catatan"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                  <td className="whitespace-nowrap px-4 py-2.5">{fmtDate(r.createdAt)}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <ItemThumb image={r.item.image} className="size-9" />
                      <div><div className="font-medium">{r.item.code}</div><div className="text-xs text-muted-foreground">{r.item.series}</div></div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5"><Badge tone={r.type === "MASUK" || r.type === "PEMBELIAN" ? "green" : r.type === "UBAH_STATUS" ? "gold" : "muted"}>{TYPE_LABEL[r.type]}</Badge></td>
                  <td className="px-4 py-2.5 font-medium">{r.qty}</td>
                  <td className="px-4 py-2.5 text-xs">{statusText(r)}</td>
                  <td className="px-4 py-2.5">{r.user.name}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{r.note ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="divide-y md:hidden">
          {rows.map((r) => (
            <div key={r.id} className="space-y-1.5 p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{r.item.code} · {r.item.series}</span>
                <Badge tone={r.type === "MASUK" || r.type === "PEMBELIAN" ? "green" : r.type === "UBAH_STATUS" ? "gold" : "muted"}>{TYPE_LABEL[r.type]}</Badge>
              </div>
              <div className="flex justify-between text-muted-foreground"><span>{fmtDate(r.createdAt)}</span><span>Qty {r.qty}</span></div>
              <div className="text-xs">{statusText(r)} · {r.user.name}</div>
              {r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}
            </div>
          ))}
        </div>
        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
        {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Belum ada mutasi.</p>}
        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <span>{meta.total} data · Halaman {page}/{totalPages}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft /></Button>
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight /></Button>
          </div>
        </div>
      </Card>

      <Dialog open={!!mode} onClose={() => setMode(null)} title={mode ? MODE_META[mode].title : ""}>
        {mode && <MovementForm key={mode} mode={mode} onDone={() => { setMode(null); setPage(1); load(); }} onCancel={() => setMode(null)} />}
      </Dialog>
    </div>
  );
}
