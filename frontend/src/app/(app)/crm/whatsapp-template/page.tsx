"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, MessageSquareText, Save } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { useToken } from "@/components/pos/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label, Textarea } from "@/components/ui/input";

const PLACEHOLDERS = [
  { key: "{storeName}", desc: "Nama toko" },
  { key: "{orderNo}", desc: "Nomor pesanan web" },
  { key: "{customerName}", desc: "Nama pembeli" },
  { key: "{customerPhone}", desc: "No. HP pembeli" },
  { key: "{items}", desc: "Daftar barang" },
  { key: "{total}", desc: "Estimasi total" },
  { key: "{note}", desc: "Catatan pembeli" },
];

export default function WhatsAppTemplatePage() {
  const token = useToken();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [waTemplate, setWaTemplate] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [storeName, setStoreName] = useState("Toko Emas");

  useEffect(() => {
    if (!token) return;
    apiFetch("/cms/wa-template", token)
      .then((r) => {
        setWaTemplate(r.data.waTemplate ?? "");
        setOwnerPhone(r.data.ownerPhone ?? "");
        setStoreName(r.data.storeName ?? "Toko Emas");
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [token]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!waTemplate.trim()) return toast.error("Template tidak boleh kosong");
    setSaving(true);
    try {
      await apiFetch("/cms/wa-template", token, {
        method: "PUT",
        body: JSON.stringify({ waTemplate }),
      });
      toast.success("Template WhatsApp disimpan");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const preview = waTemplate
    .replaceAll("{storeName}", storeName)
    .replaceAll("{orderNo}", "WEB-20261207-0001")
    .replaceAll("{customerName}", "Ibu Sari")
    .replaceAll("{customerPhone}", "081234567890")
    .replaceAll("{items}", "1. Cincin Solitaire (24K, 2.5gr) x1 = Rp 3.750.000")
    .replaceAll("{total}", "Rp 3.750.000")
    .replaceAll("{note}", "Ambil besok siang");

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">WhatsApp Template</h1>
        <p className="text-sm text-muted-foreground">
          Atur format pesan otomatis saat pembeli menekan tombol &quot;Hubungi via WhatsApp&quot; setelah checkout Front Store.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquareText className="size-5 text-primary" /> Nomor Tujuan Pemilik
          </CardTitle>
          <CardDescription>
            Nomor WhatsApp tujuan diambil dari kolom <b>Telepon</b> di Pengaturan Toko:{" "}
            <b>{ownerPhone || "Belum diisi"}</b>{" "}
            <Link href="/pengaturan/toko" className="text-primary underline">
              Ubah di Pengaturan Toko
            </Link>
          </CardDescription>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Isi Template Pesan</CardTitle>
          <CardDescription>Klik variabel di bawah untuk menyisipkannya ke template.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Memuat template...
            </div>
          ) : (
            <form onSubmit={save} className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {PLACEHOLDERS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setWaTemplate((v) => `${v}${v && !v.endsWith(" ") && !v.endsWith("\n") ? " " : ""}${p.key}`)}
                    className="rounded-lg border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium hover:bg-primary/15"
                    title={p.desc}
                  >
                    {p.key} <span className="text-muted-foreground">({p.desc})</span>
                  </button>
                ))}
              </div>

              <div>
                <Label>Template Pesan</Label>
                <Textarea rows={7} value={waTemplate} onChange={(e) => setWaTemplate(e.target.value)} />
              </div>

              <div className="rounded-xl border border-border bg-muted/40 p-3">
                <p className="mb-1 text-xs font-medium text-muted-foreground">Preview Pesan WhatsApp:</p>
                <pre className="whitespace-pre-wrap font-sans text-xs">{preview}</pre>
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Simpan Template
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
