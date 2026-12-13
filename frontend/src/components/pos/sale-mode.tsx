"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Camera, Loader2, Minus, Plus, Search, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { printCustomReceipt, printDualReceipt, type PrintableSale, type PrinterConfig } from "@/lib/print-receipt";
import type { Item } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { ItemThumb } from "@/components/inventory/item-bits";
import { CameraCaptureDialog } from "@/components/pos/camera-capture";
import { CustomerPicker, Field, SuccessDialog, useToken, usePosLookups, type CustomerLite } from "@/components/pos/shared";

interface Line {
  item: Item;
  qty: number;
  pricePerGram: string;
  labor: string;
  laborEdited?: boolean;
  discount: string;
  capturedPhoto?: string;
}

const calcDefaultLabor = (item: Item, qty: number) =>
  Math.round(Number(item.purity.laborPerGram ?? 0) * Number(item.weight) * qty);

const lineSub = (l: Line) => Number(l.pricePerGram) * Number(l.item.weight) * l.qty + (Number(l.labor) || 0);
const lineTotal = (l: Line) => lineSub(l) - (Number(l.discount) || 0);

export function SaleMode() {
  const token = useToken();
  const params = useSearchParams();
  const { payments, banks } = usePosLookups();
  const [webOrderId, setWebOrderId] = useState<string | null>(null);
  const [loadedOrderNo, setLoadedOrderNo] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [reload, setReload] = useState(0);
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [paymentId, setPaymentId] = useState("");
  const [bankId, setBankId] = useState("");
  const [paid, setPaid] = useState("");
  const [note, setNote] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [camItemId, setCamItemId] = useState<string | null>(null);
  const [done, setDone] = useState<{ sale: PrintableSale; items: number } | null>(null);

  useEffect(() => {
    const id = params.get("webOrderId");
    if (!token || !id || id === webOrderId) return;
    setWebOrderId(id);
    apiFetch(`/cms/orders/${encodeURIComponent(id)}`, token)
      .then((r) => {
        const o = r.data;
        if (!o?.items?.length) return;
        const lines: Line[] = [];
        for (const oi of o.items) {
          const item = oi.item as Item;
          if (!item || item.status !== "READY" || item.stock <= 0) continue;
          const qty = Math.min(item.stock, Number(oi.qty) || 1);
          const defLabor = calcDefaultLabor(item, qty);
          lines.push({ item, qty, pricePerGram: String(item.purity.sellPrice), labor: defLabor ? String(defLabor) : "", discount: "" });
        }
        if (lines.length) {
          setCart(lines);
          if (o.customer) setCustomer(o.customer);
          setNote(`Order Web ${o.orderNo}${o.note ? ` - ${o.note}` : ""}`);
          setLoadedOrderNo(o.orderNo);
          toast.success(`Pesanan Web ${o.orderNo} dimuat ke keranjang POS`);
        } else {
          toast.error("Barang pada pesanan web sudah habis atau tidak READY");
        }
      })
      .catch((e) => toast.error((e as Error).message));
  }, [params, token, webOrderId]);

  useEffect(() => {
    if (!token) return;
    setLoadingItems(true);
    const t = setTimeout(() => {
      apiFetch(`/items?status=READY&inStock=1&pageSize=12&q=${encodeURIComponent(q)}`, token)
        .then((r) => setItems(r.data))
        .catch((e) => toast.error((e as Error).message))
        .finally(() => setLoadingItems(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, token, reload]);

  const payment = payments.find((p) => p.id === paymentId);
  const subtotal = useMemo(() => cart.reduce((s, l) => s + lineSub(l), 0), [cart]);
  const discount = useMemo(() => cart.reduce((s, l) => s + (Number(l.discount) || 0), 0), [cart]);
  const total = subtotal - discount;
  const cartQuantity = cart.reduce((sum, line) => sum + line.qty, 0);

  function add(item: Item) {
    setCart((c) => {
      const ex = c.find((l) => l.item.id === item.id);
      if (ex) {
        const nextQty = Math.min(item.stock, ex.qty + 1);
        return c.map((l) =>
          l.item.id === item.id
            ? { ...l, qty: nextQty, ...(!l.laborEdited ? { labor: String(calcDefaultLabor(item, nextQty) || "") } : {}) }
            : l
        );
      }
      const defLabor = calcDefaultLabor(item, 1);
      return [...c, { item, qty: 1, pricePerGram: String(item.purity.sellPrice), labor: defLabor ? String(defLabor) : "", discount: "" }];
    });
  }
  const patch = (id: string, p: Partial<Line>) => setCart((c) => c.map((l) => (l.item.id === id ? { ...l, ...p } : l)));
  const setQty = (l: Line, nextQty: number) =>
    patch(l.item.id, {
      qty: nextQty,
      ...(!l.laborEdited ? { labor: String(calcDefaultLabor(l.item, nextQty) || "") } : {}),
    });

  const paidNum = paid === "" ? total : Number(paid) || 0;
  const change = paidNum - total;

  function openPayment() {
    if (!cart.length) return toast.error("Keranjang kosong");
    if (cart.some((l) => !(Number(l.pricePerGram) > 0))) return toast.error("Harga per gram harus lebih dari 0");
    if (cart.some((l) => lineTotal(l) < 0)) return toast.error("Diskon melebihi subtotal");
    setMobileCartOpen(false);
    setPaid(String(Math.max(0, total)));
    setPayOpen(true);
  }

  async function checkout(e?: React.FormEvent) {
    e?.preventDefault();
    if (busyRef.current) return;
    if (!cart.length) return toast.error("Keranjang kosong");
    if (!paymentId) return toast.error("Pilih metode pembayaran");
    if (payment?.type === "BANK" && !bankId) return toast.error("Pilih bank");
    if (paidNum < total) return toast.error("Nominal dibayar kurang dari total");
    if (cart.some((l) => !(Number(l.pricePerGram) > 0))) return toast.error("Harga per gram harus lebih dari 0");
    if (cart.some((l) => lineTotal(l) < 0)) return toast.error("Diskon melebihi subtotal");
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await apiFetch("/pos/sale", token, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer?.id ?? null,
          webOrderId: webOrderId ?? null,
          paymentMethodId: paymentId,
          bankId: payment?.type === "BANK" ? bankId : null,
          paidAmount: paidNum,
          note,
          items: cart.map((l) => ({
            itemId: l.item.id,
            qty: l.qty,
            pricePerGram: Number(l.pricePerGram),
            labor: Number(l.labor) || 0,
            discount: Number(l.discount) || 0,
            image: l.capturedPhoto ?? null,
          })),
        }),
      });
      setPayOpen(false);
      setMobileCartOpen(false);
      setDone({ sale: res.data, items: cart.length });
      setCart([]);
      setCustomer(null);
      setWebOrderId(null);
      setLoadedOrderNo(null);
      setPaid("");
      setNote("");
      setReload((n) => n + 1);
    } catch (err) {
      toast.error((err as Error).message);
      setReload((n) => n + 1); // stok bisa berubah
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function printReceipt(custom = false) {
    if (!done) return;
    try {
      const [sRes, pRes] = await Promise.all([
        apiFetch("/settings/store/public", token),
        apiFetch<{ data: PrinterConfig }>("/settings/printer", token),
      ]);
      if (custom) printCustomReceipt(done.sale, pRes.data);
      else printDualReceipt(done.sale, sRes.data ?? { name: "Toko Emas" }, pRes.data);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function renderCartPanel(className = "") {
    return (
      <Card className={cn("h-fit space-y-4 p-4", className)}>
        <div className="flex items-center justify-between gap-2 font-semibold">
          <span className="flex items-center gap-2"><ShoppingCart className="size-4" /> Keranjang ({cart.length})</span>
          {loadedOrderNo && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
              {loadedOrderNo}
            </span>
          )}
        </div>
        {cart.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Pilih barang di sebelah kiri.</p>}
        <div className="space-y-3">
          {cart.map((l) => (
            <div key={l.item.id} className="space-y-2 rounded-xl border bg-white/30 p-3 dark:bg-white/5">
              <div className="flex items-start gap-2">
                <ItemThumb image={l.capturedPhoto ?? l.item.image} className="size-10" />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="truncate font-medium">{l.item.series}</div>
                  <div className="text-xs text-muted-foreground">{l.item.code} · {gram(l.item.weight)}</div>
                </div>
                <Button
                  variant={l.capturedPhoto ? "secondary" : "ghost"}
                  size="icon"
                  className="size-8"
                  onClick={() => setCamItemId(l.item.id)}
                  title="Foto barang via kamera"
                  aria-label="Foto barang"
                >
                  <Camera />
                </Button>
                <Button variant="ghost" size="icon" className="size-8 text-destructive" onClick={() => setCart((c) => c.filter((x) => x.item.id !== l.item.id))} aria-label="Hapus"><Trash2 /></Button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Field label="Qty" className="col-span-2 sm:col-span-1">
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="size-9 shrink-0" onClick={() => setQty(l, Math.max(1, l.qty - 1))} aria-label="Kurangi"><Minus /></Button>
                    <span className="flex-1 text-center text-sm font-medium sm:w-6 sm:flex-none">{l.qty}</span>
                    <Button variant="outline" size="icon" className="size-9 shrink-0" onClick={() => setQty(l, Math.min(l.item.stock, l.qty + 1))} aria-label="Tambah"><Plus /></Button>
                  </div>
                </Field>
                <Field label="Harga / g">
                  <MoneyInput value={l.pricePerGram} onValueChange={(v) => patch(l.item.id, { pricePerGram: v })} />
                </Field>
                <Field label="Ongkos"><MoneyInput value={l.labor} onValueChange={(v) => patch(l.item.id, { labor: v, laborEdited: true })} /></Field>
                <Field label="Diskon"><MoneyInput value={l.discount} onValueChange={(v) => patch(l.item.id, { discount: v })} /></Field>
              </div>
              <div className="text-right text-sm font-semibold">{rupiah(lineTotal(l))}</div>
            </div>
          ))}
        </div>

        <div className="space-y-3 border-t pt-3">
          <Field label="Pelanggan"><CustomerPicker value={customer} onChange={setCustomer} /></Field>
        </div>

        <div className="space-y-1 border-t pt-3 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{rupiah(subtotal)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Diskon</span><span>- {rupiah(discount)}</span></div>
          <div className="flex justify-between text-lg font-semibold"><span>Total</span><span className="gold-text">{rupiah(total)}</span></div>
        </div>
        <Button size="lg" className="w-full" onClick={openPayment} disabled={cart.length === 0}>
          Proses Penjualan
        </Button>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 pb-20 lg:pb-0 lg:grid-cols-[1fr_420px]">
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari / scan kode atau seri barang..." className="pl-9" autoFocus />
        </div>
        {loadingItems && <div className="grid place-items-center p-6 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
        {!loadingItems && items.length === 0 && <Card className="p-8 text-center text-sm text-muted-foreground">Tidak ada barang READY yang cocok.</Card>}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          {items.map((i) => {
            const inCart = cart.find((l) => l.item.id === i.id)?.qty ?? 0;
            return (
              <button key={i.id} type="button" onClick={() => add(i)} disabled={inCart >= i.stock}
                className={cn("glass flex flex-col gap-2 rounded-2xl p-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.98] disabled:opacity-50", inCart > 0 && "ring-2 ring-primary")}>
                <ItemThumb image={i.image} className="aspect-square h-auto w-full" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{i.series}</div>
                  <div className="truncate text-xs text-muted-foreground">{i.code} · {i.purity.code}</div>
                </div>
                <div className="flex items-end justify-between text-xs">
                  <span>{gram(i.weight)}</span>
                  <span className="text-muted-foreground">stok {i.stock}</span>
                </div>
                <div className="gold-text text-sm font-semibold">{rupiah(Number(i.purity.sellPrice) * Number(i.weight))}</div>
              </button>
            );
          })}
        </div>
      </div>

      {renderCartPanel("hidden lg:sticky lg:top-24 lg:block")}

      {cart.length > 0 && (
        <div className="fixed inset-x-3 bottom-[4.75rem] z-30 lg:hidden">
          <Button
            size="lg"
            className="w-full justify-between rounded-2xl shadow-lg"
            onClick={() => setMobileCartOpen(true)}
          >
            <span className="flex items-center gap-2"><ShoppingCart className="size-4" /> Keranjang ({cartQuantity})</span>
            <span>{rupiah(total)}</span>
          </Button>
        </div>
      )}

      <Dialog
        open={mobileCartOpen}
        onClose={() => setMobileCartOpen(false)}
        title={`Keranjang Penjualan (${cartQuantity})`}
        size="lg"
      >
        {renderCartPanel("border-0 bg-transparent p-0 shadow-none")}
      </Dialog>

      <Dialog open={payOpen} onClose={() => setPayOpen(false)} size="lg" title="Pembayaran Penjualan">
        <form onSubmit={checkout} className="space-y-4">
          <div className="flex flex-col items-center justify-between gap-2 rounded-2xl border bg-white/45 px-4 py-3.5 dark:bg-white/5 sm:flex-row">
            <div>
              <div className="text-xs text-muted-foreground">Total Tagihan ({cart.length} item)</div>
              <div className="text-sm font-medium">{customer ? customer.name : "Konsumen Umum"}</div>
            </div>
            <div className="text-2xl font-bold text-amber-700 dark:text-amber-300">{rupiah(total)}</div>
          </div>

          <div className={cn("grid gap-3", payment?.type === "BANK" && "sm:grid-cols-2")}>
            <Field label="Metode Pembayaran">
              <Select value={paymentId} onChange={(e) => { setPaymentId(e.target.value); setBankId(""); }}>
                <option value="">Pilih metode pembayaran...</option>
                {payments.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>

            {payment?.type === "BANK" && (
              <Field label="Bank">
                <Select value={bankId} onChange={(e) => setBankId(e.target.value)}>
                  <option value="">Pilih bank...</option>
                  {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dibayar (Rp)">
              <div className="flex items-center gap-2">
                <MoneyInput value={paid} onValueChange={setPaid} autoFocus />
                <Button type="button" variant="outline" className="h-10 shrink-0 px-3" onClick={() => setPaid(String(Math.max(0, total)))}>
                  Pas
                </Button>
              </div>
            </Field>
            <Field label={change < 0 ? "Kurang" : "Kembalian"}>
              <div className={cn(
                "flex h-10 items-center justify-between rounded-xl border px-3 text-sm font-semibold",
                change < 0 ? "border-destructive/50 bg-destructive/10 text-destructive" : "bg-white/45 dark:bg-white/5"
              )}>
                <span className="text-xs font-normal text-muted-foreground">{change < 0 ? "Kurang bayar" : "Kembali"}</span>
                <span>{rupiah(Math.abs(change))}</span>
              </div>
            </Field>
          </div>

          <Field label="Catatan (opsional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan transaksi..." />
          </Field>

          <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" size="lg" onClick={() => setPayOpen(false)}>Batal</Button>
            <Button type="submit" size="lg" disabled={busy || change < 0}>
              {busy && <Loader2 className="animate-spin" />}
              Konfirmasi & Bayar
            </Button>
          </div>
        </form>
      </Dialog>

      <CameraCaptureDialog
        open={!!camItemId}
        token={token}
        onClose={() => setCamItemId(null)}
        onCaptured={(url) => {
          if (camItemId) patch(camItemId, { capturedPhoto: url });
        }}
      />

      <SuccessDialog
        open={!!done}
        title="Penjualan Berhasil"
        invoiceNo={done?.sale.invoiceNo ?? ""}
        rows={
          done
            ? [
                ["Jumlah item", String(done.items)],
                ["Total", rupiah(done.sale.total)],
                ["Dibayar", rupiah(done.sale.paidAmount ?? done.sale.total)],
                ["Kembalian", rupiah(Math.max(0, Number(done.sale.paidAmount ?? done.sale.total) - Number(done.sale.total)))],
              ]
            : []
        }
        onPrint={() => printReceipt(false)}
        onPrintCustom={() => printReceipt(true)}
        onClose={() => setDone(null)}
      />
    </div>
  );
}
