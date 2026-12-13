"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Pencil, Plus, Search, Trash2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import type { Option } from "@/lib/types";
import { ItemThumb } from "@/components/inventory/item-bits";
import { CustomerPicker, Field, usePosLookups, useToken, type CustomerLite } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";

type ServiceStatus = "PROSES" | "SELESAI" | "DIAMBIL" | "BATAL";

const STATUS_META: Record<ServiceStatus, { label: string; variant: "gold" | "default" | "muted" }> = {
  PROSES: { label: "Proses", variant: "gold" },
  SELESAI: { label: "Selesai", variant: "default" },
  DIAMBIL: { label: "Diambil", variant: "muted" },
  BATAL: { label: "Batal", variant: "muted" },
};

interface ServiceOrder {
  id: string;
  serviceNo: string;
  serviceTypeId: string;
  itemTypeId: string;
  customerId?: string | null;
  paymentMethodId: string;
  bankId?: string | null;
  weight: string | number;
  fee: string | number;
  status: ServiceStatus;
  photo?: string | null;
  note?: string | null;
  createdAt: string;
  serviceType: { id: string; code: string; name: string };
  itemType: { id: string; code: string; name: string };
  customer?: CustomerLite | null;
  paymentMethod: { id: string; name: string; type: string };
  bank?: { id: string; name: string } | null;
  user: { name: string };
}

export default function LayananPage() {
  const token = useToken();
  const { payments, banks, types: itemTypes } = usePosLookups();
  const [serviceTypes, setServiceTypes] = useState<Option[]>([]);

  const [q, setQ] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [fType, setFType] = useState("");
  const [rows, setRows] = useState<ServiceOrder[]>([]);
  const [summary, setSummary] = useState({ totalCount: 0, totalFee: 0, prosesCount: 0, selesaiCount: 0 });
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceOrder | null>(null);
  const [serviceTypeId, setServiceTypeId] = useState("");
  const [itemTypeId, setItemTypeId] = useState("");
  const [weight, setWeight] = useState("");
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [fee, setFee] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [bankId, setBankId] = useState("");
  const [status, setStatus] = useState<ServiceStatus>("PROSES");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!token) return;
    apiFetch("/master/jenis-layanan?all=1", token)
      .then((r) => setServiceTypes(r.data ?? []))
      .catch(() => undefined);
  }, [token]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ pageSize: "30", q, status: fStatus, serviceTypeId: fType });
      const res = await apiFetch(`/services?${qs}`, token);
      setRows(res.data ?? []);
      setSummary(res.summary ?? { totalCount: 0, totalFee: 0, prosesCount: 0, selesaiCount: 0 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, q, fStatus, fType]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  function openCreate() {
    setEditing(null);
    setServiceTypeId(serviceTypes[0]?.id ?? "");
    setItemTypeId(itemTypes[0]?.id ?? "");
    setWeight("");
    setCustomer(null);
    setFee("");
    setPaymentMethodId(payments[0]?.id ?? "");
    setBankId("");
    setStatus("PROSES");
    setNote("");
    setPhoto(null);
    setOpen(true);
  }

  function openEdit(r: ServiceOrder) {
    setEditing(r);
    setServiceTypeId(r.serviceTypeId);
    setItemTypeId(r.itemTypeId);
    setWeight(String(Number(r.weight)));
    setCustomer(r.customer ?? null);
    setFee(String(Number(r.fee)));
    setPaymentMethodId(r.paymentMethodId);
    setBankId(r.bankId ?? "");
    setStatus(r.status);
    setNote(r.note ?? "");
    setPhoto(null);
    setOpen(true);
  }

  const selectedPayment = payments.find((p) => p.id === paymentMethodId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    if (!serviceTypeId) return toast.error("Pilih jenis layanan");
    if (!itemTypeId) return toast.error("Pilih jenis barang");
    if (!(Number(weight) > 0)) return toast.error("Berat harus > 0");
    if (fee === "" || Number(fee) < 0) return toast.error("Isi biaya layanan");
    if (!paymentMethodId) return toast.error("Pilih metode pembayaran");
    if (selectedPayment?.type === "BANK" && !bankId) return toast.error("Pilih bank");

    savingRef.current = true;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.set("serviceTypeId", serviceTypeId);
      fd.set("itemTypeId", itemTypeId);
      fd.set("weight", weight);
      if (customer?.id) fd.set("customerId", customer.id);
      fd.set("fee", fee);
      fd.set("paymentMethodId", paymentMethodId);
      if (selectedPayment?.type === "BANK" && bankId) fd.set("bankId", bankId);
      fd.set("status", status);
      if (note.trim()) fd.set("note", note.trim());
      if (photo) fd.set("photo", photo);

      await apiFetch(editing ? `/services/${editing.id}` : "/services", token, {
        method: editing ? "PUT" : "POST",
        body: fd,
      });
      toast.success(editing ? "Data layanan diperbarui" : "Transaksi layanan dicatat");
      setOpen(false);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function quickStatus(id: string, nextStatus: ServiceStatus) {
    try {
      await apiFetch(`/services/${id}/status`, token, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success("Status layanan diperbarui");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function remove(r: ServiceOrder) {
    if (!confirm(`Hapus transaksi layanan ${r.serviceNo}?`)) return;
    try {
      await apiFetch(`/services/${r.id}`, token, { method: "DELETE" });
      toast.success("Data layanan dihapus");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Layanan Toko</h1>
          <p className="text-sm text-muted-foreground">
            Pencatatan jasa Perawatan, Perbaikan, dan Cuci barang pelanggan (di luar stok barang toko).
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="size-4" /> Tambah Layanan
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Transaksi</p>
          <p className="mt-1 text-2xl font-bold">{summary.totalCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Dalam Proses</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{summary.prosesCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Selesai / Diambil</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{summary.selesaiCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Biaya Layanan</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400">{rupiah(summary.totalFee)}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-52">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari No. Layanan, nama/HP customer..." className="pl-9" />
        </div>
        <Select value={fType} onChange={(e) => setFType(e.target.value)} className="w-44">
          <option value="">Semua Jenis Layanan</option>
          {serviceTypes.map((st) => (
            <option key={st.id} value={st.id}>{st.name}</option>
          ))}
        </Select>
        <Select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="w-40">
          <option value="">Semua Status</option>
          {Object.entries(STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </Select>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Foto &amp; No. Layanan</th>
                <th className="px-4 py-3 font-medium">Layanan &amp; Barang</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Biaya &amp; Pembayaran</th>
                <th className="px-4 py-3 font-medium">Status</th>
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
                    <Wrench className="mx-auto mb-1 size-8 opacity-40" />
                    Belum ada transaksi layanan.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <ItemThumb image={r.photo} className="size-10" />
                        <div>
                          <div className="font-semibold">{r.serviceNo}</div>
                          <div className="text-xs text-muted-foreground">
                            {new Date(r.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{r.serviceType.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.itemType.name} · {gram(r.weight)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {r.customer ? (
                        <>
                          <div className="font-medium">{r.customer.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {r.customer.phone ?? "-"}{r.customer.memberNo ? ` · ${r.customer.memberNo}` : ""}
                          </div>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Umum</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-amber-700 dark:text-amber-400">{rupiah(r.fee)}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.paymentMethod.name}{r.bank ? ` (${r.bank.name})` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Select
                        value={r.status}
                        onChange={(e) => quickStatus(r.id, e.target.value as ServiceStatus)}
                        className="h-8 w-32 text-xs"
                      >
                        {Object.entries(STATUS_META).map(([k, v]) => (
                          <option key={k} value={k}>{v.label}</option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="outline" onClick={() => openEdit(r)}>
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => remove(r)}>
                          <Trash2 className="size-3.5 text-destructive" />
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
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <ItemThumb image={r.photo} className="size-10" />
                  <div>
                    <p className="font-semibold">{r.serviceNo}</p>
                    <p className="text-xs text-muted-foreground">{r.serviceType.name} · {r.itemType.name} · {gram(r.weight)}</p>
                  </div>
                </div>
                <Badge variant={STATUS_META[r.status].variant}>{STATUS_META[r.status].label}</Badge>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{r.customer?.name ?? "Umum"}</span>
                <span className="font-semibold text-amber-700 dark:text-amber-400">{rupiah(r.fee)} ({r.paymentMethod.name})</span>
              </div>
              <div className="flex gap-2">
                <Select
                  value={r.status}
                  onChange={(e) => quickStatus(r.id, e.target.value as ServiceStatus)}
                  className="h-9 flex-1 text-xs"
                >
                  {Object.entries(STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </Select>
                <Button size="sm" variant="outline" onClick={() => openEdit(r)}><Pencil className="size-3.5" /></Button>
                <Button size="sm" variant="outline" onClick={() => remove(r)}><Trash2 className="size-3.5 text-destructive" /></Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Dialog open={open} onClose={() => setOpen(false)} title={editing ? `Edit Layanan ${editing.serviceNo}` : "Tambah Transaksi Layanan"} size="lg">
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Jenis Layanan *">
              <Select value={serviceTypeId} onChange={(e) => setServiceTypeId(e.target.value)}>
                <option value="">Pilih jenis layanan...</option>
                {serviceTypes.map((st) => (
                  <option key={st.id} value={st.id}>{st.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Jenis Barang *">
              <Select value={itemTypeId} onChange={(e) => setItemTypeId(e.target.value)}>
                <option value="">Pilih jenis barang...</option>
                {itemTypes.map((it) => (
                  <option key={it.id} value={it.id}>{it.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Berat (gram) *">
              <Input type="number" step="0.001" min={0.001} inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="mis. 2.5" />
            </Field>
            <Field label="Biaya Layanan (Rp) *">
              <MoneyInput value={fee} onValueChange={setFee} />
            </Field>
          </div>

          <Field label="Customer (Cari / Scan Member / Daftar Baru)">
            <CustomerPicker value={customer} onChange={setCustomer} />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Metode Pembayaran *">
              <Select value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)}>
                <option value="">Pilih metode...</option>
                {payments.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
            {selectedPayment?.type === "BANK" ? (
              <Field label="Bank *">
                <Select value={bankId} onChange={(e) => setBankId(e.target.value)}>
                  <option value="">Pilih bank...</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label="Status *">
                <Select value={status} onChange={(e) => setStatus(e.target.value as ServiceStatus)}>
                  {Object.entries(STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {selectedPayment?.type === "BANK" && (
            <Field label="Status *">
              <Select value={status} onChange={(e) => setStatus(e.target.value as ServiceStatus)}>
                {Object.entries(STATUS_META).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </Select>
            </Field>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Foto Barang {editing ? "(kosongkan jika tidak ganti)" : "(opsional)"}</Label>
              <Input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </div>
            <Field label="Catatan (opsional)">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Keterangan kerusakan / permintaan..." />
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Simpan
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
