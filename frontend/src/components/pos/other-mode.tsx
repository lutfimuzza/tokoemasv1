"use client";

import { useRef, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { CustomerPicker, Field, SuccessDialog, useToken, usePosLookups, type CustomerLite } from "@/components/pos/shared";

interface Line {
  key: number;
  series: string;
  itemTypeId: string;
  purityId: string;
  weight: string;
  qty: string;
  price: string;
  deduction: string;
  target: "CUCI_POLES" | "LEBUR";
}

let seq = 0;
const blank = (): Line => ({ key: ++seq, series: "", itemTypeId: "", purityId: "", weight: "", qty: "1", price: "", deduction: "", target: "CUCI_POLES" });
const sub = (l: Line) => (Number(l.price) || 0) * (Number(l.weight) || 0) * (Number(l.qty) || 0) - (Number(l.deduction) || 0);

export function OtherMode() {
  const token = useToken();
  const { types, purities } = usePosLookups();
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [done, setDone] = useState<{ invoiceNo: string; total: string; qty: number } | null>(null);

  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const total = lines.reduce((s, l) => s + sub(l), 0);

  async function submit() {
    if (busyRef.current) return;
    for (const [i, l] of lines.entries()) {
      const n = `Baris ${i + 1}`;
      if (!l.series.trim()) return toast.error(`${n}: seri wajib diisi`);
      if (!l.itemTypeId || !l.purityId) return toast.error(`${n}: pilih jenis barang dan kadar`);
      if (!(Number(l.weight) > 0)) return toast.error(`${n}: berat harus > 0`);
      if (!(Number(l.qty) >= 1)) return toast.error(`${n}: qty minimal 1`);
      if (!(Number(l.price) > 0)) return toast.error(`${n}: isi harga beli per gram`);
      if (sub(l) < 0) return toast.error(`${n}: potongan melebihi harga beli`);
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await apiFetch("/pos/purchase-other", token, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer?.id ?? null,
          note,
          items: lines.map((l) => ({
            series: l.series, itemTypeId: l.itemTypeId, purityId: l.purityId, weight: Number(l.weight), qty: Number(l.qty),
            buyPricePerGram: Number(l.price), deduction: Number(l.deduction) || 0, targetStatus: l.target,
          })),
        }),
      });
      setDone({ invoiceNo: res.data.invoiceNo, total: res.data.totalPrice, qty: res.data.totalQty });
      setLines([blank()]);
      setCustomer(null);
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
        {lines.map((l, i) => (
          <Card key={l.key} className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Barang {i + 1}</span>
              {lines.length > 1 && (
                <Button variant="ghost" size="icon" className="size-8 text-destructive" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Hapus baris"><Trash2 /></Button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Seri / Nama barang" className="sm:col-span-2"><Input value={l.series} onChange={(e) => patch(l.key, { series: e.target.value })} placeholder="mis. Cincin polos toko lain" /></Field>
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
              <Field label="Berat (gram)"><Input type="number" step="0.001" inputMode="decimal" min={0} value={l.weight} onChange={(e) => patch(l.key, { weight: e.target.value })} /></Field>
              <Field label="Qty"><Input type="number" min={1} inputMode="numeric" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} /></Field>
              <Field label="Harga beli / gram"><MoneyInput value={l.price} onValueChange={(v) => patch(l.key, { price: v })} /></Field>
              <Field label="Potongan"><MoneyInput value={l.deduction} onValueChange={(v) => patch(l.key, { deduction: v })} /></Field>
              <Field label="Masuk ke" className="sm:col-span-2">
                <Select value={l.target} onChange={(e) => patch(l.key, { target: e.target.value as Line["target"] })}>
                  <option value="CUCI_POLES">Cuci / Poles</option>
                  <option value="LEBUR">Lebur</option>
                </Select>
              </Field>
            </div>
            <div className="text-right text-sm font-semibold">Subtotal {rupiah(sub(l))}</div>
          </Card>
        ))}
        <Button variant="outline" className="w-full" onClick={() => setLines((ls) => [...ls, blank()])}><Plus /> Tambah Barang</Button>
      </div>

      <Card className="h-fit space-y-4 p-4 lg:sticky lg:top-24">
        <div className="font-semibold">Ringkasan Pembelian</div>
        <Field label="Konsumen"><CustomerPicker value={customer} onChange={setCustomer} /></Field>
        <Field label="Catatan"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-between border-t pt-3 text-sm"><span className="text-muted-foreground">Jumlah barang</span><span>{lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)}</span></div>
        <div className="flex justify-between text-lg font-semibold"><span>Total Beli</span><span className="gold-text">{rupiah(total)}</span></div>
        <Button size="lg" className="w-full" onClick={submit} disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Proses Pembelian
        </Button>
      </Card>

      <SuccessDialog open={!!done} title="Pembelian Berhasil" invoiceNo={done?.invoiceNo ?? ""}
        rows={done ? [["Jumlah barang", String(done.qty)], ["Total dibayar", rupiah(done.total)], ["Status barang", "Cuci / Poles / Lebur"]] : []}
        onClose={() => setDone(null)} />
    </div>
  );
}
