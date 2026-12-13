"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { STATUS_LABEL, type Item, type ItemStatus, type Option } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { ItemPicker } from "@/components/inventory/item-picker";
import { Field, SuccessDialog, usePosLookups, useToken } from "@/components/pos/shared";

interface Line {
  key: number;
  mode: "new" | "existing";
  existing: Item | null;
  series: string;
  itemTypeId: string;
  purityId: string;
  weight: string;
  qty: string;
  price: string;
  labor: string;
  deduction: string;
  target: ItemStatus;
}

let seq = 0;
const blank = (): Line => ({
  key: ++seq,
  mode: "new",
  existing: null,
  series: "",
  itemTypeId: "",
  purityId: "",
  weight: "",
  qty: "1",
  price: "",
  labor: "",
  deduction: "",
  target: "READY",
});

const lineWeight = (l: Line) => (l.mode === "existing" ? Number(l.existing?.weight ?? 0) : Number(l.weight) || 0);
const sub = (l: Line) =>
  (Number(l.price) || 0) * lineWeight(l) * (Number(l.qty) || 0) + (Number(l.labor) || 0) - (Number(l.deduction) || 0);

export function SupplierMode() {
  const token = useToken();
  const { types, purities: initialPurities } = usePosLookups();
  const [purities, setPurities] = useState<Option[]>([]);
  const [suppliers, setSuppliers] = useState<Option[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [priceModal, setPriceModal] = useState<{ id: string; code: string; sellPrice: string } | null>(null);
  const [savingPrice, setSavingPrice] = useState(false);
  const [done, setDone] = useState<{ invoiceNo: string; total: string; qty: number; supplier: string } | null>(null);

  useEffect(() => {
    setPurities(initialPurities);
  }, [initialPurities]);

  useEffect(() => {
    if (!token) return;
    apiFetch("/master/supplier?all=1", token)
      .then((r) => setSuppliers(r.data))
      .catch(() => undefined);
  }, [token]);

  async function saveQuickPrice(e: React.FormEvent) {
    e.preventDefault();
    if (!priceModal) return;
    setSavingPrice(true);
    try {
      const next = Number(priceModal.sellPrice) || 0;
      await apiFetch("/master/kadar/bulk-price", token, {
        method: "PUT",
        body: JSON.stringify({ items: [{ id: priceModal.id, sellPrice: next }] }),
      });
      setPurities((ps) => ps.map((p) => (p.id === priceModal.id ? { ...p, sellPrice: String(next) } : p)));
      toast.success(`Harga jual ${priceModal.code} diperbarui menjadi ${rupiah(next)}/g`);
      setPriceModal(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingPrice(false);
    }
  }

  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const total = lines.reduce((s, l) => s + sub(l), 0);

  async function submit() {
    if (busyRef.current) return;
    if (!supplierId) return toast.error("Pilih supplier terlebih dahulu");
    for (const [i, l] of lines.entries()) {
      const n = `Barang ${i + 1}`;
      if (l.mode === "existing") {
        if (!l.existing) return toast.error(`${n}: pilih barang yang akan direstok`);
      } else {
        if (!l.series.trim()) return toast.error(`${n}: seri wajib diisi`);
        if (!l.itemTypeId || !l.purityId) return toast.error(`${n}: pilih jenis barang dan kadar`);
        if (!(Number(l.weight) > 0)) return toast.error(`${n}: berat harus > 0`);
      }
      if (!(Number(l.qty) >= 1)) return toast.error(`${n}: qty minimal 1`);
      if (!(Number(l.price) > 0)) return toast.error(`${n}: isi harga beli per gram`);
      if (sub(l) < 0) return toast.error(`${n}: potongan melebihi harga beli`);
    }

    busyRef.current = true;
    setBusy(true);
    try {
      const res = await apiFetch("/pos/purchase-supplier", token, {
        method: "POST",
        body: JSON.stringify({
          supplierId,
          note,
          items: lines.map((l) =>
            l.mode === "existing"
              ? {
                  itemId: l.existing!.id,
                  qty: Number(l.qty),
                  buyPricePerGram: Number(l.price),
                  labor: Number(l.labor) || 0,
                  deduction: Number(l.deduction) || 0,
                }
              : {
                  series: l.series,
                  itemTypeId: l.itemTypeId,
                  purityId: l.purityId,
                  weight: Number(l.weight),
                  qty: Number(l.qty),
                  buyPricePerGram: Number(l.price),
                  labor: Number(l.labor) || 0,
                  deduction: Number(l.deduction) || 0,
                  targetStatus: l.target,
                }
          ),
        }),
      });
      setDone({
        invoiceNo: res.data.invoiceNo,
        total: res.data.totalPrice,
        qty: res.data.totalQty,
        supplier: res.data.supplier?.name ?? "-",
      });
      setLines([blank()]);
      setNote("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <div className="space-y-3">
        {lines.map((l, i) => {
          const purityObj =
            l.mode === "existing"
              ? purities.find((p) => p.id === l.existing?.purity.id) ?? l.existing?.purity
              : purities.find((p) => p.id === l.purityId);
          const buyP = Number(l.price) || 0;
          const sellP = Number(purityObj?.sellPrice ?? 0);
          const priceWarn = buyP > 0 && purityObj && buyP >= sellP;

          return (
          <Card key={l.key} className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">Barang {i + 1}</span>
              <div className="flex items-center gap-2">
                <div className="grid grid-cols-2 rounded-lg bg-black/5 p-0.5 text-xs dark:bg-white/5">
                  <button
                    type="button"
                    onClick={() => patch(l.key, { mode: "new", existing: null })}
                    className={`rounded-md px-2.5 py-1 font-medium transition-all ${l.mode === "new" ? "gold-gradient" : "text-muted-foreground"}`}
                  >
                    Barang Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => patch(l.key, { mode: "existing" })}
                    className={`rounded-md px-2.5 py-1 font-medium transition-all ${l.mode === "existing" ? "gold-gradient" : "text-muted-foreground"}`}
                  >
                    Restok Existing
                  </button>
                </div>
                {lines.length > 1 && (
                  <Button variant="ghost" size="icon" className="size-8 text-destructive" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Hapus baris">
                    <Trash2 />
                  </Button>
                )}
              </div>
            </div>

            {l.mode === "existing" ? (
              <ItemPicker value={l.existing} onChange={(it) => patch(l.key, { existing: it })} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Seri / Nama barang" className="sm:col-span-2">
                  <Input value={l.series} onChange={(e) => patch(l.key, { series: e.target.value })} placeholder="mis. Kalung Italia 24K" />
                </Field>
                <Field label="Jenis Barang">
                  <Select value={l.itemTypeId} onChange={(e) => patch(l.key, { itemTypeId: e.target.value })}>
                    <option value="">Pilih...</option>
                    {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                </Field>
                <Field label="Kadar">
                  <Select value={l.purityId} onChange={(e) => patch(l.key, { purityId: e.target.value })}>
                    <option value="">Pilih...</option>
                    {purities.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
                  </Select>
                </Field>
                <Field label="Berat (gram)">
                  <Input type="number" step="0.001" inputMode="decimal" min={0} value={l.weight} onChange={(e) => patch(l.key, { weight: e.target.value })} />
                </Field>
                <Field label="Status Stok">
                  <Select value={l.target} onChange={(e) => patch(l.key, { target: e.target.value as ItemStatus })}>
                    {Object.entries(STATUS_LABEL).map(([v, label]) => (
                      <option key={v} value={v}>{label}</option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Qty"><Input type="number" min={1} inputMode="numeric" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} /></Field>
              <Field label="Harga beli / gram"><MoneyInput value={l.price} onValueChange={(v) => patch(l.key, { price: v })} /></Field>
              <Field label="Ongkos (+)"><MoneyInput value={l.labor} onValueChange={(v) => patch(l.key, { labor: v })} /></Field>
              <Field label="Potongan (-)"><MoneyInput value={l.deduction} onValueChange={(v) => patch(l.key, { deduction: v })} /></Field>
            </div>
            {priceWarn && purityObj && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>
                    Harga beli (<b>{rupiah(buyP)}/g</b>) lebih tinggi/sama dengan harga jual kadar <b>{purityObj.code}</b> saat ini (<b>{rupiah(sellP)}/g</b>).
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPriceModal({ id: purityObj.id, code: purityObj.code ?? "", sellPrice: String(buyP + 100000) })}
                >
                  Naikkan Harga Jual {purityObj.code}
                </Button>
              </div>
            )}
            <div className="text-right text-sm font-semibold">Subtotal {rupiah(sub(l))}</div>
          </Card>
          );
        })}
        <Button variant="outline" className="w-full" onClick={() => setLines((ls) => [...ls, blank()])}><Plus /> Tambah Barang</Button>
      </div>

      <Card className="h-fit space-y-4 p-4 lg:sticky lg:top-24">
        <div className="font-semibold">Ringkasan Pembelian Supplier</div>
        <Field label="Supplier">
          <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">Pilih supplier...</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
          </Select>
        </Field>
        <Field label="Catatan"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="No. surat jalan / catatan..." /></Field>
        <div className="flex justify-between border-t pt-3 text-sm"><span className="text-muted-foreground">Jumlah barang</span><span>{lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)}</span></div>
        <div className="flex justify-between text-lg font-semibold"><span>Total Beli</span><span className="gold-text">{rupiah(total)}</span></div>
        <Button size="lg" className="w-full" onClick={submit} disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Proses Pembelian Supplier
        </Button>
      </Card>

      <Dialog open={!!priceModal} onClose={() => setPriceModal(null)} title={`Update Harga Jual ${priceModal?.code ?? ""}`}>
        {priceModal && (
          <form onSubmit={saveQuickPrice} className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="quick-sell-price">Harga Jual Baru / gram (Rp)</Label>
              <MoneyInput
                id="quick-sell-price"
                value={priceModal.sellPrice}
                onValueChange={(v) => setPriceModal((s) => (s ? { ...s, sellPrice: v } : null))}
              />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setPriceModal(null)}>Batal</Button>
              <Button type="submit" disabled={savingPrice}>
                {savingPrice && <Loader2 className="animate-spin" />}
                Simpan Harga
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <SuccessDialog
        open={!!done}
        title="Pembelian Supplier Berhasil"
        invoiceNo={done?.invoiceNo ?? ""}
        rows={done ? [["Supplier", done.supplier], ["Jumlah barang", String(done.qty)], ["Total", rupiah(done.total)]] : []}
        onClose={() => setDone(null)}
      />
    </div>
  );
}
