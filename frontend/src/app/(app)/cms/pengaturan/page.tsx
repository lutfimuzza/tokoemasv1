"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Globe, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { useToken } from "@/components/pos/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

export default function CmsSettingsPage() {
  const token = useToken();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cmsEnabled, setCmsEnabled] = useState(false);
  const [cmsTitle, setCmsTitle] = useState("");
  const [cmsSubtitle, setCmsSubtitle] = useState("");

  useEffect(() => {
    if (!token) return;
    apiFetch("/cms/settings", token)
      .then((r) => {
        setCmsEnabled(Boolean(r.data.cmsEnabled));
        setCmsTitle(r.data.cmsTitle ?? "");
        setCmsSubtitle(r.data.cmsSubtitle ?? "");
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [token]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/cms/settings", token, {
        method: "PUT",
        body: JSON.stringify({ cmsEnabled, cmsTitle: cmsTitle || null, cmsSubtitle: cmsSubtitle || null }),
      });
      toast.success(`Front Store CMS ${cmsEnabled ? "diaktifkan (ON)" : "dinonaktifkan (OFF)"}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pengaturan Front Store</h1>
          <p className="text-sm text-muted-foreground">Aktifkan atau nonaktifkan halaman etalase toko emas publik.</p>
        </div>
        {cmsEnabled && (
          <Link
            href="/"
            target="_blank"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted"
          >
            <ExternalLink className="size-4" /> Lihat Front Store
          </Link>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe className="size-5 text-primary" /> Status Front Store CMS
          </CardTitle>
          <CardDescription>
            Jika <b>ON</b>, domain utama langsung menampilkan halaman Front Store CMS. Jika <b>OFF</b>, domain utama
            langsung mengarah ke halaman Login.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Memuat pengaturan...
            </div>
          ) : (
            <form onSubmit={save} className="space-y-4">
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border p-4">
                <div>
                  <p className="font-medium">Aktifkan Front Store CMS</p>
                  <p className="text-xs text-muted-foreground">
                    Status saat ini: <b className={cmsEnabled ? "text-emerald-600" : "text-muted-foreground"}>{cmsEnabled ? "ON (Publik)" : "OFF (Langsung Login)"}</b>
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={cmsEnabled}
                  onChange={(e) => setCmsEnabled(e.target.checked)}
                  className="size-5 accent-amber-500"
                />
              </label>

              <div>
                <Label>Judul Front Store (opsional)</Label>
                <Input
                  value={cmsTitle}
                  onChange={(e) => setCmsTitle(e.target.value)}
                  placeholder="Kosongkan untuk memakai nama toko"
                />
              </div>

              <div>
                <Label>Subjudul / Tagline (opsional)</Label>
                <Input
                  value={cmsSubtitle}
                  onChange={(e) => setCmsSubtitle(e.target.value)}
                  placeholder="Contoh: Koleksi Perhiasan Emas Berkualitas & Terpercaya"
                />
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Simpan Pengaturan
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
