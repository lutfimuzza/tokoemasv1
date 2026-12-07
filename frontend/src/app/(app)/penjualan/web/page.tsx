"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Globe, Loader2, Search, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { CustomerPicker, useToken, type CustomerLite } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface WebOrderItem {
  id: string;
  itemId: string;
  qty: number;
  weight: string | number;
  pricePerGram: string | number;
  labor: string | number;
  subtotal: string | number;
  item: {
    id: string;
    code: string;
    series: string;
    stock: number;
    status: string;
    purity: { code: string };
    itemType: { name: string };
  };
}

interface WebOrder {
  id: string;
  orderNo: string;
  customerId?: string | null;
  customerName: string;
  customerPhone: string;
  note?: string | null;
  estimatedTotal: string | number;
  status: "BARU" | "DIPROSES_POS" | "SELESAI" | "BATAL";
  createdAt: string;
  customer?: CustomerLite | null;
  sale?: { id: string; invoiceNo: string } | null;
  items: WebOrderItem[];
}

const STATUS_BADGE: Record<WebOrder["status"], { label: string; variant: "gold" | "muted" | "default" }> = {
  BARU: { label: "Baru", variant: "gold" },
  DIPROSES_POS: { label: "Diproses POS", variant: "default" },
  SELESAI: { label: "Selesai", variant: "muted" },
  BATAL: { label: "Batal", variant: "muted" },
};

export default function WebOrdersPage() {
  const token = useToken();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [orders, setOrders] = useState<WebOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<WebOrder | null>(null);
  const [pickedCustomer, setPickedCustomer] = useState<CustomerLite | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    if (!token) return;
    setLoading(true);
    try {
      const r = await apiFetch(
        `/cms/orders?pageSize=30&q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`,
        token
      );
      setOrders(r.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [token, q, status]);

  function openDetail(o: WebOrder) {
    setSelected(o);
    setPickedCustomer(o.customer ?? null);
  }

  async function saveCustomerLink(nextCustomer: CustomerLite | null) {
    setPickedCustomer(nextCustomer);
    if (!selected) return;
    try {
      await apiFetch(`/cms/orders/${selected.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ customerId: nextCustomer?.id ?? null }),
      });
      toast.success("Pelanggan pesanan web diperbarui");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function updateStatus(nextStatus: WebOrder["status"]) {
    if (!selected) return;
    setSaving(true);
    try {
      await apiFetch(`/cms/orders/${selected.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setSelected({ ...selected, status: nextStatus });
      toast.success("Status pesanan diperbarui");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function sendToPosCart(o: WebOrder) {
    if (o.status === "BARU") {
      try {
        await apiFetch(`/cms/orders/${o.id}`, token, {
          method: "PATCH",
          body: JSON.stringify({ status: "DIPROSES_POS" }),
        });
      } catch {}
    }
    router.push(`/pos?mode=sale&webOrderId=${encodeURIComponent(o.id)}`);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Transaksi Web</h1>
        <p className="text-sm text-muted-foreground">
          Daftar pesanan dari Front Store CMS. Hubungkan pelanggan dan masukkan langsung ke Cart POS.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-52">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari No. Order, nama, no HP..." className="pl-9" />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
          <option value="">Semua Status</option>
          <option value="BARU">Baru</option>
          <option value="DIPROSES_POS">Diproses POS</option>
          <option value="SELESAI">Selesai</option>
          <option value="BATAL">Batal</option>
        </Select>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border/60 text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-3">No. Order</th>
              <th className="p-3">Pelanggan</th>
              <th className="p-3">Barang</th>
              <th className="p-3">Estimasi Total</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  <Globe className="mx-auto mb-1 size-8 opacity-40" />
                  Belum ada pesanan web.
                </td>
              </tr>
            ) : (
              orders.map((o) => {
                const st = STATUS_BADGE[o.status];
                return (
                  <tr key={o.id} className="border-b border-border/40 last:border-0">
                    <td className="p-3">
                      <p className="font-semibold">{o.orderNo}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(o.createdAt).toLocaleString("id-ID")}
                      </p>
                    </td>
                    <td className="p-3">
                      <p className="font-medium">{o.customer?.name ?? o.customerName}</p>
                      <p className="text-xs text-muted-foreground">{o.customer?.phone ?? o.customerPhone}</p>
                    </td>
                    <td className="p-3">
                      <p>{o.items.length} item</p>
                      <p className="max-w-48 truncate text-xs text-muted-foreground">
                        {o.items.map((i) => `${i.item.series} x${i.qty}`).join(", ")}
                      </p>
                    </td>
                    <td className="p-3 font-semibold">{rupiah(o.estimatedTotal)}</td>
                    <td className="p-3">
                      <Badge variant={st.variant}>{st.label}</Badge>
                      {o.sale && <p className="mt-0.5 text-[11px] text-muted-foreground">{o.sale.invoiceNo}</p>}
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => openDetail(o)}>
                          <Eye className="size-3.5" /> Detail
                        </Button>
                        {o.status !== "SELESAI" && o.status !== "BATAL" && (
                          <Button size="sm" onClick={() => sendToPosCart(o)}>
                            <ShoppingCart className="size-3.5" /> Masuk Cart POS
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Card>

      <Dialog open={!!selected} onClose={() => setSelected(null)} title={selected ? `Pesanan ${selected.orderNo}` : ""} size="lg">
        {selected && (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
              <p><b>Nama Input Pembeli:</b> {selected.customerName}</p>
              <p><b>No. HP / WA:</b> {selected.customerPhone}</p>
              {selected.note && <p><b>Catatan:</b> {selected.note}</p>}
            </div>

            <div>
              <Label>Hubungkan / Buat Pelanggan (Cari Nama atau No. HP)</Label>
              <CustomerPicker value={pickedCustomer} onChange={saveCustomerLink} />
            </div>

            <div className="space-y-1.5">
              <Label>Daftar Barang</Label>
              {selected.items.map((i) => (
                <div key={i.id} className="flex items-center justify-between rounded-xl border border-border p-2.5 text-sm">
                  <div>
                    <p className="font-medium">{i.item.series}</p>
                    <p className="text-xs text-muted-foreground">
                      {i.item.code} • {i.item.purity.code} • {gram(i.weight)} × {i.qty}
                    </p>
                  </div>
                  <p className="font-semibold">{rupiah(i.subtotal)}</p>
                </div>
              ))}
              <div className="flex justify-between pt-1 text-sm font-semibold">
                <span>Estimasi Total</span>
                <span className="text-amber-700 dark:text-amber-400">{rupiah(selected.estimatedTotal)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <Select
                value={selected.status}
                disabled={saving}
                onChange={(e) => updateStatus(e.target.value as WebOrder["status"])}
                className="w-44"
              >
                <option value="BARU">Baru</option>
                <option value="DIPROSES_POS">Diproses POS</option>
                <option value="SELESAI">Selesai</option>
                <option value="BATAL">Batal</option>
              </Select>

              {selected.status !== "SELESAI" && selected.status !== "BATAL" && (
                <Button onClick={() => sendToPosCart(selected)}>
                  <ShoppingCart className="size-4" /> Masuk Cart POS
                </Button>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
