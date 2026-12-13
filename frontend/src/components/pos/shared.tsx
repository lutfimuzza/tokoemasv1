"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { CheckCircle2, Loader2, Printer, QrCode, Search, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import type { Option } from "@/lib/types";
import { MemberScanDialog } from "@/components/pos/member-scanner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export interface CustomerLite {
  id: string;
  name: string;
  phone?: string | null;
  memberNo?: string | null;
  customerType?: { name: string };
}

export function useToken() {
  const { data } = useSession();
  return data?.accessToken ?? "";
}

/** Data referensi POS: metode bayar, bank, jenis barang, kadar. */
export function usePosLookups() {
  const token = useToken();
  const [d, setD] = useState<{ payments: Option[]; banks: Option[]; types: Option[]; purities: Option[] }>({
    payments: [], banks: [], types: [], purities: [],
  });
  useEffect(() => {
    if (!token) return;
    Promise.all([
      apiFetch("/master/jenis-pembayaran?all=1", token),
      apiFetch("/master/bank?all=1", token),
      apiFetch("/master/jenis-barang?all=1", token),
      apiFetch("/master/kadar?all=1", token),
    ])
      .then(([p, b, t, k]) => setD({ payments: p.data, banks: b.data, types: t.data, purities: k.data }))
      .catch((e) => toast.error((e as Error).message));
  }, [token]);
  return d;
}

export function CustomerPicker({ value, onChange }: { value: CustomerLite | null; onChange: (c: CustomerLite | null) => void }) {
  const token = useToken();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CustomerLite[]>([]);
  const [loading, setLoading] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [types, setTypes] = useState<Option[]>([]);
  const [form, setForm] = useState({ name: "", phone: "", customerTypeId: "", address: "" });
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function lookupMemberCode(raw: string) {
    const code = raw.trim();
    if (!code || !token) return;
    try {
      const res = await apiFetch<{ data: CustomerLite[] }>(`/customers?pageSize=6&q=${encodeURIComponent(code)}`, token);
      const exact =
        res.data.find((c) => c.memberNo?.toLowerCase() === code.toLowerCase()) ??
        (res.data.length === 1 ? res.data[0] : null);
      if (exact) {
        onChange(exact);
        setQ("");
        setResults([]);
        setScanOpen(false);
        toast.success(`Member ${exact.name}${exact.memberNo ? ` (${exact.memberNo})` : ""} dipilih`);
      } else if (res.data.length > 1) {
        setQ(code);
        setResults(res.data);
        setScanOpen(false);
      } else {
        toast.error(`Member "${code}" tidak ditemukan`);
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  useEffect(() => {
    const term = q.trim();
    if (!token || !term) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      apiFetch(`/customers?pageSize=6&q=${encodeURIComponent(term)}`, token)
        .then((r) => setResults(r.data))
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, token]);

  async function openCreate() {
    setCreateOpen(true);
    setForm({ name: "", phone: "", customerTypeId: types[0]?.id ?? "", address: "" });
    if (!types.length && token) {
      try {
        const res = await apiFetch("/master/jenis-konsumen?all=1", token);
        setTypes(res.data);
        const memberType = res.data.find((x: Option) => x.isMember) ?? res.data[0];
        if (memberType) setForm((s) => ({ ...s, customerTypeId: memberType.id }));
      } catch {}
    }
  }

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    if (!form.name.trim()) return toast.error("Nama wajib diisi");
    if (!form.customerTypeId) return toast.error("Pilih jenis pelanggan");
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await apiFetch<{ data: CustomerLite }>("/customers", token, {
        method: "POST",
        body: JSON.stringify(form),
      });
      toast.success(res.data.memberNo ? `Member ${res.data.memberNo} berhasil dibuat` : "Pelanggan berhasil ditambahkan");
      onChange(res.data);
      setQ("");
      setResults([]);
      setCreateOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border bg-white/40 px-3 py-2 text-sm dark:bg-white/5">
        <div className="min-w-0">
          <div className="truncate font-medium">{value.name}</div>
          <div className="truncate text-xs text-muted-foreground">
            {value.phone ? `${value.phone} · ` : ""}
            {value.memberNo ?? value.customerType?.name ?? ""}
          </div>
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={() => onChange(null)} aria-label="Hapus pelanggan"><X /></Button>
      </div>
    );
  }

  const trimmed = q.trim();

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void lookupMemberCode(q);
              }
            }}
            placeholder="Ketik nama / no. HP / MBR-..."
            className="pl-9"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-10 shrink-0 px-2.5 sm:px-3"
          onClick={() => setScanOpen(true)}
          title="Scan QR / barcode member"
          aria-label="Scan kartu member"
        >
          <QrCode className="size-4" />
          <span className="hidden text-xs sm:inline">Scan</span>
        </Button>
        <Button type="button" variant="outline" className="h-10 shrink-0 px-2.5 sm:px-3" onClick={openCreate} title="Buat member / pelanggan baru">
          <UserPlus className="size-4" />
          <span className="text-xs">Baru</span>
        </Button>
      </div>

      {trimmed && (
        <div className="max-h-48 overflow-y-auto rounded-xl border bg-white/30 dark:bg-white/5">
          {loading && <div className="grid place-items-center p-3 text-muted-foreground"><Loader2 className="size-4 animate-spin" /></div>}
          {!loading && results.length === 0 && <p className="p-3 text-center text-xs text-muted-foreground">Tidak ditemukan.</p>}
          {results.map((c) => (
            <button
              key={c.id}
              type="button"
              className="flex w-full flex-col border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-primary/10"
              onClick={() => {
                onChange(c);
                setQ("");
                setResults([]);
              }}
            >
              <span className="font-medium">{c.name}</span>
              <span className="text-xs text-muted-foreground">
                {c.phone ?? "-"} · {c.memberNo ?? "Non-member"} · {c.customerType?.name}
              </span>
            </button>
          ))}
        </div>
      )}

      <MemberScanDialog open={scanOpen} onClose={() => setScanOpen(false)} onScan={lookupMemberCode} />

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Buat Member / Pelanggan Baru">
        <form onSubmit={submitCreate} className="space-y-4">
          <Field label="Nama Lengkap">
            <Input value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} placeholder="Nama konsumen..." autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="No. Telepon / WA (opsional)">
              <Input type="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))} placeholder="Boleh dikosongkan" />
            </Field>
            <Field label="Jenis Pelanggan">
              <Select value={form.customerTypeId} onChange={(e) => setForm((s) => ({ ...s, customerTypeId: e.target.value }))}>
                <option value="">Pilih...</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}{t.isMember ? " (Member)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Alamat (opsional)">
            <Textarea value={form.address} onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))} placeholder="Alamat konsumen..." />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Batal</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              Simpan & Pilih
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className ?? ""}`}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function SuccessDialog({
  open, title, invoiceNo, rows, onPrint, onPrintCustom, onClose,
}: {
  open: boolean; title: string; invoiceNo: string; rows: [string, string][]; onPrint?: () => void; onPrintCustom?: () => void; onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto size-14 text-emerald-500" />
        <div>
          <div className="text-xs text-muted-foreground">No. Faktur</div>
          <div className="gold-text text-2xl font-semibold">{invoiceNo}</div>
        </div>
        <div className="space-y-1 rounded-xl border bg-white/40 p-3 text-sm dark:bg-white/5">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3"><span className="text-muted-foreground">{k}</span><span className="font-medium">{v}</span></div>
          ))}
        </div>
        {onPrint || onPrintCustom ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              {onPrint && (
                <Button variant="outline" className="flex-1" onClick={onPrint}>
                  <Printer /> Cetak Nota (2 Rangkap)
                </Button>
              )}
              {onPrintCustom && (
                <Button variant="outline" className="flex-1" onClick={onPrintCustom}>
                  <Printer /> Cetak Nota Custom
                </Button>
              )}
            </div>
            <Button className="w-full" onClick={onClose}>Transaksi Baru</Button>
          </div>
        ) : (
          <Button className="w-full" onClick={onClose}>Transaksi Baru</Button>
        )}
      </div>
    </Dialog>
  );
}
