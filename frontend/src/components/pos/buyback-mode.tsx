"use client";

import { useRef, useState } from "react";
import { Loader2, Plus, ScanLine, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/crud/crud-page";
import { ItemThumb } from "@/components/inventory/item-bits";
import { CustomerPicker, Field, SuccessDialog, usePosLookups, useToken, type CustomerLite } from "@/components/pos/shared";

interface LookupItem {
  id: string;
  series: string;
  itemCode: string;
  purityCode: string;
  weight: string;
  qty: number;
  pricePerGram: string;
  labor: string;
  discount: string;
  total: string;
  boughtBackQty: number;
  remaining: number;
  item: { image?: string | null; itemType: { name: string }; purity: { code: string; sellPrice: string } };
}
interface SaleLookup {
  id: string;
  invoiceNo: string;
  date: string;
  total: string;
  customer?: { name: string; memberNo?: string | null } | null;
  user: { name: string };
  paymentMethod: { name: string };
  items: LookupItem[];
}
interface Line {
  si: LookupItem;
  qty: number;
  price: string;
  deduction: string;
  target: "CUCI_POLES" | "LEBUR";
}

const lineSub = (l: Line) => (Number(l.price) || 0) * Number(l.si.weight) * l.qty - (Number(l.deduction) || 0);

interface ManualLine {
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

let manualSeq = 0;
const blankManual = (): ManualLine => ({
  key: ++manualSeq,
  series: "",
  itemTypeId: "",
  purityId: "",
  weight: "",
  qty: "1",
  price: "",
  deduction: "",
  target: "CUCI_POLES",
});
const manualSub = (l: ManualLine) =>
  (Number(l.price) || 0) * (Number(l.weight) || 0) * (Number(l.qty) || 0) - (Number(l.deduction) || 0);

export function BuybackMode() {
  const token = useToken();
  const { types, purities } = usePosLookups();
  const [source, setSource] = useState<"app" | "manual">("app");

  const [invoice, setInvoice] = useState("");
  const [sale, setSale] = useState<SaleLookup | null>(null);
  const [searching, setSearching] = useState(false);
  const [cart, setCart] = useState<Line[]>([]);

  // Nota manual / lama
  const [manualLines, setManualLines] = useState<ManualLine[]>([blankManual()]);
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [oldInvoiceNo, setOldInvoiceNo] = useState("");

  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [done, setDone] = useState<{ invoiceNo: string; total: string; qty: number } | null>(null);

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    if (!invoice.trim()) return;
    setSearching(true);
    try {
      const res = await apiFetch(`/pos/sale-lookup?invoiceNo=${encodeURIComponent(invoice.trim())}`, token);
      setSale(res.data);
      setCart([]);
    } catch (err) {
      setSale(null);
      toast.error((err as Error).message);
    } finally {
      setSearching(false);
    }
  }

  const total = cart.reduce((s, l) => s + lineSub(l), 0);
  const manualTotal = manualLines.reduce((s, l) => s + manualSub(l), 0);
  const patch = (id: string, p: Partial<Line>) => setCart((c) => c.map((l) => (l.si.id === id ? { ...l, ...p } : l)));
  const patchManual = (key: number, p: Partial<ManualLine>) =>
    setManualLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  async function submitManual() {
    if (busyRef.current) return;
    for (const [i, l] of manualLines.entries()) {
      const n = `Barang ${i + 1}`;
      if (!l.series.trim()) return toast.error(`${n}: seri wajib diisi`);
      if (!l.itemTypeId || !l.purityId) return toast.error(`${n}: pilih jenis barang dan kadar`);
      if (!(Number(l.weight) > 0)) return toast.error(`${n}: berat harus > 0`);
      if (!(Number(l.qty) >= 1)) return toast.error(`${n}: qty minimal 1`);
      if (!(Number(l.price) > 0)) return toast.error(`${n}: isi harga beli per gram`);
      if (manualSub(l) < 0) return toast.error(`${n}: potongan melebihi harga beli`);
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await apiFetch("/pos/buyback-manual", token, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer?.id ?? null,
          oldInvoiceNo: oldInvoiceNo.trim() || null,
          note: note.trim() || null,
          items: manualLines.map((l) => ({
            series: l.series.trim(),
            itemTypeId: l.itemTypeId,
            purityId: l.purityId,
            weight: Number(l.weight),
            qty: Number(l.qty),
            buyPricePerGram: Number(l.price),
            deduction: Number(l.deduction) || 0,
            targetStatus: l.target,
          })),
        }),
      });
      setDone({ invoiceNo: res.data.invoiceNo, total: res.data.totalPrice, qty: res.data.totalQty });
      setManualLines([blankManual()]);
      setCustomer(null);
      setOldInvoiceNo("");
      setNote("");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function submit() {
    if (busyRef.current) return;
    if (!cart.length) return toast.error("Pilih barang yang akan di-buyback");
    if (cart.some((l) => !(Number(l.price) > 0))) return toast.error("Isi harga beli per gram");
    if (cart.some((l) => lineSub(l) < 0)) return toast.error("Potongan melebihi harga beli");
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await apiFetch("/pos/buyback", token, {
        method: "POST",
        body: JSON.stringify({
          note,
          items: cart.map((l) => ({ saleItemId: l.si.id, qty: l.qty, buyPricePerGram: Number(l.price), deduction: Number(l.deduction) || 0, targetStatus: l.target })),
        }),
      });
      setDone({ invoiceNo: res.data.invoiceNo, total: res.data.totalPrice, qty: res.data.totalQty });
      setCart([]);
      setNote("");
      await search(); // segarkan sisa qty
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="glass inline-grid grid-cols-2 gap-1 rounded-2xl p-1">
        <button
          type="button"
          onClick={() => setSource("app")}
          className={`rounded-xl px-4 py-2 text-xs font-medium transition sm:text-sm ${
            source === "app" ? "gold-gradient" : "text-muted-foreground hover:bg-primary/10"
          }`}
        >
          Nota Aplikasi
        </button>
        <button
          type="button"
          onClick={() => setSource("manual")}
          className={`rounded-xl px-4 py-2 text-xs font-medium transition sm:text-sm ${
            source === "manual" ? "gold-gradient" : "text-muted-foreground hover:bg-primary/10"
          }`}
        >
          Nota Manual / Lama
        </button>
      </div>

      {source === "manual" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
          <div className="space-y-3">
            {manualLines.map((l, i) => (
              <Card key={l.key} className="space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Barang {i + 1}</span>
                  {manualLines.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-destructive"
                      onClick={() => setManualLines((ls) => ls.filter((x) => x.key !== l.key))}
                      aria-label="Hapus baris"
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Seri / Nama barang" className="sm:col-span-2">
                    <Input value={l.series} onChange={(e) => patchManual(l.key, { series: e.target.value })} placeholder="mis. Cincin Solitaire" />
                  </Field>
                  <Field label="Jenis Barang">
                    <Select value={l.itemTypeId} onChange={(e) => patchManual(l.key, { itemTypeId: e.target.value })}>
                      <option value="">Pilih...</option>
                      {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </Select>
                  </Field>
                  <Field label="Kadar">
                    <Select value={l.purityId} onChange={(e) => patchManual(l.key, { purityId: e.target.value })}>
                      <option value="">Pilih...</option>
                      {purities.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
                    </Select>
                  </Field>
                  <Field label="Berat (gram)">
                    <Input type="number" step="0.001" inputMode="decimal" min={0} value={l.weight} onChange={(e) => patchManual(l.key, { weight: e.target.value })} />
                  </Field>
                  <Field label="Masuk ke">
                    <Select value={l.target} onChange={(e) => patchManual(l.key, { target: e.target.value as ManualLine["target"] })}>
                      <option value="CUCI_POLES">Cuci / Poles</option>
                      <option value="LEBUR">Lebur</option>
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Qty"><Input type="number" min={1} inputMode="numeric" value={l.qty} onChange={(e) => patchManual(l.key, { qty: e.target.value })} /></Field>
                  <Field label="Harga beli / gram"><MoneyInput value={l.price} onValueChange={(v) => patchManual(l.key, { price: v })} /></Field>
                  <Field label="Potongan"><MoneyInput value={l.deduction} onValueChange={(v) => patchManual(l.key, { deduction: v })} /></Field>
                </div>
                <div className="text-right text-sm font-semibold">Subtotal {rupiah(manualSub(l))}</div>
              </Card>
            ))}
            <Button variant="outline" className="w-full" onClick={() => setManualLines((ls) => [...ls, blankManual()])}>
              <Plus /> Tambah Barang
            </Button>
          </div>

          <Card className="h-fit space-y-4 p-4 lg:sticky lg:top-24">
            <div className="font-semibold">Buyback Nota Manual / Lama</div>
            <Field label="Pelanggan (Cari / Daftar Baru)">
              <CustomerPicker value={customer} onChange={setCustomer} />
            </Field>
            <Field label="No. Nota Lama (opsional)">
              <Input value={oldInvoiceNo} onChange={(e) => setOldInvoiceNo(e.target.value)} placeholder="mis. Nota #0045" />
            </Field>
            <Field label="Catatan">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opsional..." />
            </Field>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Jumlah barang</span>
              <span>{manualLines.reduce((s, l) => s + (Number(l.qty) || 0), 0)}</span>
            </div>
            <div className="flex justify-between border-t pt-3 text-lg font-semibold">
              <span>Total Beli</span>
              <span className="gold-text">{rupiah(manualTotal)}</span>
            </div>
            <Button size="lg" className="w-full" onClick={submitManual} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              Proses Buyback (Nota Lama)
            </Button>
          </Card>
        </div>
      ) : (
    <div className="grid gap-4 lg:grid-cols-[1fr_420px]">
      <div className="space-y-3">
        <form onSubmit={search} className="flex gap-2">
          <div className="relative flex-1">
            <ScanLine className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="Cari / scan No. Faktur Penjualan (mis. PJ-20261202-0001)" className="pl-9" autoFocus />
          </div>
          <Button type="submit" disabled={searching}>
            {searching ? <Loader2 className="animate-spin" /> : <Search />}
            <span className="hidden sm:inline">Cari</span>
          </Button>
        </form>

        {!sale && <Card className="p-8 text-center text-sm text-muted-foreground">Masukkan atau scan nomor faktur penjualan untuk menarik data barang.</Card>}

        {sale && (
          <>
            <Card className="grid gap-1 p-4 text-sm sm:grid-cols-2">
              <div><span className="text-muted-foreground">Faktur: </span><b>{sale.invoiceNo}</b></div>
              <div><span className="text-muted-foreground">Tanggal: </span>{new Date(sale.date).toLocaleDateString("id-ID", { dateStyle: "medium" })}</div>
              <div><span className="text-muted-foreground">Konsumen: </span>{sale.customer?.name ?? "Umum"}</div>
              <div><span className="text-muted-foreground">Total: </span>{rupiah(sale.total)} · {sale.paymentMethod.name}</div>
              <div><span className="text-muted-foreground">Operator: </span>{sale.user.name}</div>
            </Card>

            <div className="space-y-2">
              {sale.items.map((si) => {
                const inCart = cart.some((l) => l.si.id === si.id);
                const status = si.remaining === 0 ? <Badge tone="muted">Sudah di-buyback</Badge> : si.boughtBackQty > 0 ? <Badge tone="gold">Sebagian ({si.boughtBackQty}/{si.qty})</Badge> : <Badge tone="green">Belum di-buyback</Badge>;
                return (
                  <Card key={si.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <ItemThumb image={si.item.image} className="size-14" />
                      <div className="min-w-0 flex-1 text-sm">
                        <div className="truncate font-medium">{si.series}</div>
                        <div className="truncate text-xs text-muted-foreground">{si.itemCode} · {si.item.itemType.name} · {si.purityCode} · {gram(si.weight)}</div>
                        <div className="text-xs text-muted-foreground">Harga jual lama {rupiah(si.pricePerGram)}/g · ongkos {rupiah(si.labor)} · total {rupiah(si.total)}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">{status}<span className="text-xs">Sisa {si.remaining}/{si.qty}</span></div>
                      </div>
                    </div>
                    <Button size="sm" className="w-full sm:w-auto" variant={inCart ? "secondary" : "default"} disabled={si.remaining === 0 || inCart}
                      onClick={() => setCart((c) => [...c, { si, qty: si.remaining, price: "", deduction: "", target: "CUCI_POLES" }])}>
                      {inCart ? "Dipilih" : "Pilih"}
                    </Button>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>

      <Card className="h-fit space-y-4 p-4 lg:sticky lg:top-24">
        <div className="font-semibold">Buyback ({cart.length})</div>
        {cart.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Pilih barang dari faktur.</p>}
        {cart.map((l) => (
          <div key={l.si.id} className="space-y-2 rounded-xl border bg-white/30 p-3 dark:bg-white/5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 text-sm">
                <div className="truncate font-medium">{l.si.series}</div>
                <div className="text-xs text-muted-foreground">{l.si.itemCode} · {gram(l.si.weight)} · harga lama {rupiah(l.si.pricePerGram)}/g</div>
              </div>
              <Button variant="ghost" size="icon" className="size-8 text-destructive" onClick={() => setCart((c) => c.filter((x) => x.si.id !== l.si.id))} aria-label="Hapus"><Trash2 /></Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label={`Qty (maks ${l.si.remaining})`}>
                <Input type="number" min={1} max={l.si.remaining} value={l.qty} onChange={(e) => patch(l.si.id, { qty: Math.min(l.si.remaining, Math.max(1, Number(e.target.value) || 1)) })} />
              </Field>
              <Field label="Harga beli / gram"><MoneyInput value={l.price} onValueChange={(v) => patch(l.si.id, { price: v })} /></Field>
              <Field label="Potongan"><MoneyInput value={l.deduction} onValueChange={(v) => patch(l.si.id, { deduction: v })} /></Field>
              <Field label="Masuk ke">
                <Select value={l.target} onChange={(e) => patch(l.si.id, { target: e.target.value as Line["target"] })}>
                  <option value="CUCI_POLES">Cuci / Poles</option>
                  <option value="LEBUR">Lebur</option>
                </Select>
              </Field>
            </div>
            <div className="text-right text-sm font-semibold">{rupiah(lineSub(l))}</div>
          </div>
        ))}
        <Field label="Catatan"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-between border-t pt-3 text-lg font-semibold"><span>Total Beli</span><span className="gold-text">{rupiah(total)}</span></div>
        <Button size="lg" className="w-full" onClick={submit} disabled={busy || cart.length === 0}>
          {busy && <Loader2 className="animate-spin" />}
          Proses Buyback
        </Button>
      </Card>
    </div>
      )}

      <SuccessDialog open={!!done} title="Buyback Berhasil" invoiceNo={done?.invoiceNo ?? ""}
        rows={done ? [["Jumlah barang", String(done.qty)], ["Total dibayar", rupiah(done.total)], ["Status barang", "Cuci / Poles / Lebur"]] : []}
        onClose={() => setDone(null)} />
    </div>
  );
}
