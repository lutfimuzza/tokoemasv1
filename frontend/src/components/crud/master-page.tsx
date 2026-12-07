"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Loader2, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Badge, CrudPage, type CrudConfig } from "@/components/crud/crud-page";

function DailyPriceButton({ onSaved }: { onSaved: () => void }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<{ id: string; code: string; percent: string; sellPrice: string; laborPerGram: string }[]>([]);

  async function openModal() {
    setOpen(true);
    setLoading(true);
    try {
      const res = await apiFetch("/master/kadar?all=1", token);
      setRows(
        res.data.map((r: any) => ({
          id: r.id,
          code: r.code,
          percent: r.percent,
          sellPrice: String(Number(r.sellPrice)),
          laborPerGram: String(Number(r.laborPerGram ?? 0)),
        }))
      );
    } catch (e) {
      toast.error((e as Error).message);
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/master/kadar/bulk-price", token, {
        method: "PUT",
        body: JSON.stringify({
          items: rows.map((r) => ({
            id: r.id,
            sellPrice: Number(r.sellPrice) || 0,
            laborPerGram: Number(r.laborPerGram) || 0,
          })),
        }),
      });
      toast.success("Harga jual harian semua kadar diperbarui");
      setOpen(false);
      onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={openModal}>
        <TrendingUp /> Update Harga Harian
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title="Update Harga Emas Harian" description="Perbarui harga jual & ongkos default per gram semua kadar sekaligus.">
        {loading ? (
          <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-2.5">
              {rows.map((r, idx) => (
                <div key={r.id} className="grid items-center gap-3 rounded-xl border bg-white/40 p-3 dark:bg-white/5 sm:grid-cols-[1fr_160px_160px]">
                  <div>
                    <div className="font-semibold">{r.code}</div>
                    <div className="text-xs text-muted-foreground">{Number(r.percent)}%</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`dp-${r.id}`} className="text-xs text-muted-foreground">Harga Jual / g</Label>
                    <MoneyInput
                      id={`dp-${r.id}`}
                      value={r.sellPrice}
                      onValueChange={(v) => setRows((s) => s.map((x, i) => (i === idx ? { ...x, sellPrice: v } : x)))}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`dl-${r.id}`} className="text-xs text-muted-foreground">Ongkos / g</Label>
                    <MoneyInput
                      id={`dl-${r.id}`}
                      value={r.laborPerGram}
                      onValueChange={(v) => setRows((s) => s.map((x, i) => (i === idx ? { ...x, laborPerGram: v } : x)))}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}
                Simpan Semua Harga
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}

const req = (m = "Wajib diisi") => z.string().trim().min(1, m);
const optional = z.string().trim().optional();
const email = z.string().trim().email("Format email tidak valid").or(z.literal("")).optional();

const CONFIGS: Record<string, CrudConfig> = {
  kadar: {
    title: "Master Kadar",
    description: "Kadar emas dan harga jual per gram (acuan harga POS Penjualan).",
    singular: "Kadar",
    endpoint: "/master/kadar",
    searchPlaceholder: "Cari kode kadar...",
    headerActions: (reload) => <DailyPriceButton onSaved={reload} />,
    schema: z.object({
      code: req("Kode wajib diisi"),
      percent: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0).max(100, "Maksimal 100"),
      sellPrice: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0),
      laborPerGram: z.coerce.number({ invalid_type_error: "Isi angka" }).min(0).default(0),
    }),
    fields: [
      { name: "code", label: "Kode Kadar", placeholder: "mis. 24K" },
      { name: "percent", label: "Kadar (%)", type: "number", step: "0.01" },
      { name: "sellPrice", label: "Harga Jual / gram (Rp)", type: "money" },
      { name: "laborPerGram", label: "Ongkos Default / gram (Rp)", type: "money" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "percent", label: "Kadar", render: (r) => `${Number(r.percent)}%` },
      { key: "sellPrice", label: "Harga Jual / gram", render: (r) => rupiah(r.sellPrice) },
      { key: "laborPerGram", label: "Ongkos / gram", render: (r) => rupiah(r.laborPerGram ?? 0) },
    ],
    defaults: { code: "", percent: "", sellPrice: "", laborPerGram: "0" },
  },

  "jenis-konsumen": {
    title: "Master Jenis Konsumen",
    description: "Jenis member menentukan apakah pelanggan mendapat Nomor & Kartu Member.",
    singular: "Jenis Konsumen",
    endpoint: "/master/jenis-konsumen",
    schema: z.object({ code: req("Kode wajib diisi"), name: req("Nama wajib diisi"), isMember: z.boolean().default(false) }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. VIP" },
      { name: "name", label: "Nama Jenis Pelanggan", placeholder: "mis. VIP" },
      { name: "isMember", label: "Berhak mendapat Nomor Member & Kartu Member", type: "checkbox" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      { key: "isMember", label: "Member", render: (r) => (r.isMember ? <Badge>Member</Badge> : <Badge tone="muted">Non-member</Badge>) },
    ],
    defaults: { code: "", name: "", isMember: false },
  },

  "jenis-barang": {
    title: "Master Jenis Barang",
    description: "Dipakai sebagai bagian dari kode barang otomatis.",
    singular: "Jenis Barang",
    endpoint: "/master/jenis-barang",
    schema: z.object({ code: req("Kode wajib diisi"), name: req("Nama wajib diisi") }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. CC" },
      { name: "name", label: "Nama Jenis Barang", placeholder: "mis. Cincin" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
    ],
    defaults: { code: "", name: "" },
  },

  "jenis-layanan": {
    title: "Master Jenis Layanan",
    description: "Kategori layanan toko di luar stok barang (mis. Perawatan, Perbaikan, Cuci).",
    singular: "Jenis Layanan",
    endpoint: "/master/jenis-layanan",
    schema: z.object({ code: req("Kode wajib diisi"), name: req("Nama wajib diisi") }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. PRW" },
      { name: "name", label: "Nama Layanan", placeholder: "mis. Perawatan" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
    ],
    defaults: { code: "", name: "" },
  },

  "jenis-pembelian": {
    title: "Master Jenis Pembelian",
    singular: "Jenis Pembelian",
    endpoint: "/master/jenis-pembelian",
    schema: z.object({
      code: req("Kode wajib diisi"),
      name: req("Nama wajib diisi"),
      mode: z.enum(["BUYBACK", "SUPPLIER", "BARANG_LUAR"], { errorMap: () => ({ message: "Pilih mode" }) }),
    }),
    fields: [
      { name: "code", label: "Kode", placeholder: "mis. BB" },
      { name: "name", label: "Nama Jenis Pembelian" },
      {
        name: "mode",
        label: "Mode Transaksi",
        type: "select",
        full: true,
        options: [
          { value: "BUYBACK", label: "Buyback (konsumen, dengan nota toko)" },
          { value: "SUPPLIER", label: "Pembelian Supplier" },
          { value: "BARANG_LUAR", label: "Barang Luar (tanpa nota toko)" },
        ],
      },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      {
        key: "mode",
        label: "Mode",
        render: (r) => <Badge tone="muted">{{ BUYBACK: "Buyback", SUPPLIER: "Supplier", BARANG_LUAR: "Barang Luar" }[r.mode as string]}</Badge>,
      },
    ],
    defaults: { code: "", name: "", mode: "" },
  },

  supplier: {
    title: "Master Supplier",
    description: "Kode dibuat otomatis (SUP-001, SUP-002, ...).",
    singular: "Supplier",
    endpoint: "/master/supplier",
    searchPlaceholder: "Cari kode, nama, telepon, email...",
    schema: z.object({ name: req("Nama wajib diisi"), email, phone: optional, address: optional }),
    fields: [
      { name: "name", label: "Nama Supplier", full: true },
      { name: "phone", label: "Telepon", type: "text" },
      { name: "email", label: "Email", type: "email" },
      { name: "address", label: "Alamat", type: "textarea" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      { key: "phone", label: "Telepon" },
      { key: "email", label: "Email" },
      { key: "address", label: "Alamat", className: "max-w-xs truncate" },
    ],
    defaults: { name: "", phone: "", email: "", address: "" },
  },

  "jenis-pembayaran": {
    title: "Master Jenis Pembayaran",
    description: "Kode dibuat otomatis (PAY-001, ...).",
    singular: "Jenis Pembayaran",
    endpoint: "/master/jenis-pembayaran",
    schema: z.object({ name: req("Nama wajib diisi"), type: z.enum(["BANK", "NON_BANK"], { errorMap: () => ({ message: "Pilih tipe" }) }) }),
    fields: [
      { name: "name", label: "Nama Jenis Pembayaran", placeholder: "mis. Transfer" },
      {
        name: "type",
        label: "Tipe Pembayaran",
        type: "select",
        options: [
          { value: "BANK", label: "Bank" },
          { value: "NON_BANK", label: "Non-Bank" },
        ],
      },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Nama" },
      { key: "type", label: "Tipe", render: (r) => <Badge tone={r.type === "BANK" ? "gold" : "muted"}>{r.type === "BANK" ? "Bank" : "Non-Bank"}</Badge> },
    ],
    defaults: { name: "", type: "" },
  },

  bank: {
    title: "Master Bank",
    description: "Kode dibuat otomatis (BNK-001, ...).",
    singular: "Bank",
    endpoint: "/master/bank",
    searchPlaceholder: "Cari kode, bank, pemilik rekening...",
    schema: z.object({
      name: req("Nama bank wajib diisi"),
      accountNumber: req("Nomor rekening wajib diisi"),
      accountHolder: req("Nama pemilik wajib diisi"),
    }),
    fields: [
      { name: "name", label: "Nama Bank", placeholder: "mis. BCA", full: true },
      { name: "accountNumber", label: "Nomor Rekening" },
      { name: "accountHolder", label: "Nama Pemilik Rekening" },
    ],
    columns: [
      { key: "code", label: "Kode", render: (r) => <span className="font-medium">{r.code}</span> },
      { key: "name", label: "Bank" },
      { key: "accountNumber", label: "No. Rekening" },
      { key: "accountHolder", label: "Pemilik" },
    ],
    defaults: { name: "", accountNumber: "", accountHolder: "" },
  },
};

export function MasterPage({ slug }: { slug: string }) {
  const config = CONFIGS[slug];
  if (!config) return <p className="p-8 text-center text-sm text-muted-foreground">Halaman tidak ditemukan.</p>;
  return <CrudPage key={slug} config={config} />;
}
