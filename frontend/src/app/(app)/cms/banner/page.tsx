"use client";

import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { assetUrl } from "@/lib/api";
import { apiFetch } from "@/lib/client-api";
import { useToken } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

interface Banner {
  id: string;
  title?: string | null;
  subtitle?: string | null;
  image: string;
  linkUrl?: string | null;
  sortOrder: number;
  isActive: boolean;
}

export default function CmsBannerPage() {
  const token = useToken();
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Banner | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isActive, setIsActive] = useState(true);
  const [file, setFile] = useState<File | null>(null);

  async function load() {
    if (!token) return;
    setLoading(true);
    try {
      const r = await apiFetch("/cms/banners", token);
      setBanners(r.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [token]);

  function openCreate() {
    setEditing(null);
    setTitle("");
    setSubtitle("");
    setLinkUrl("");
    setSortOrder(String(banners.length + 1));
    setIsActive(true);
    setFile(null);
    setOpen(true);
  }

  function openEdit(b: Banner) {
    setEditing(b);
    setTitle(b.title ?? "");
    setSubtitle(b.subtitle ?? "");
    setLinkUrl(b.linkUrl ?? "");
    setSortOrder(String(b.sortOrder));
    setIsActive(b.isActive);
    setFile(null);
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    if (!editing && !file) return toast.error("Pilih gambar banner terlebih dahulu");
    savingRef.current = true;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append("title", title);
      fd.append("subtitle", subtitle);
      fd.append("linkUrl", linkUrl);
      fd.append("sortOrder", sortOrder || "0");
      fd.append("isActive", String(isActive));
      if (file) fd.append("image", file);

      await apiFetch(editing ? `/cms/banners/${editing.id}` : "/cms/banners", token, {
        method: editing ? "PUT" : "POST",
        body: fd,
      });
      toast.success(editing ? "Banner diperbarui" : "Banner ditambahkan");
      setOpen(false);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function remove(b: Banner) {
    if (!confirm(`Hapus banner "${b.title || "Tanpa Judul"}"?`)) return;
    try {
      await apiFetch(`/cms/banners/${b.id}`, token, { method: "DELETE" });
      toast.success("Banner dihapus");
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Banner Front Store</h1>
          <p className="text-sm text-muted-foreground">Atur gambar slide / carousel di halaman Front Store CMS.</p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="size-4" /> Tambah Banner
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Memuat banner...
        </div>
      ) : banners.length === 0 ? (
        <Card className="p-10 text-center text-muted-foreground">
          <ImageIcon className="mx-auto mb-2 size-10 opacity-40" />
          <p>Belum ada banner. Klik &quot;Tambah Banner&quot; untuk menambahkan slide.</p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {banners.map((b) => (
            <Card key={b.id} className="overflow-hidden">
              <div className="aspect-[16/7] bg-muted/50">
                <img src={assetUrl(b.image)} alt={b.title ?? "Banner"} className="h-full w-full object-contain" />
              </div>
              <div className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge variant={b.isActive ? "gold" : "muted"}>{b.isActive ? "Aktif" : "Nonaktif"}</Badge>
                    <span className="text-xs text-muted-foreground">Urutan #{b.sortOrder}</span>
                  </div>
                  <p className="mt-1 truncate font-semibold">{b.title || "(Tanpa judul)"}</p>
                  {b.subtitle && <p className="truncate text-xs text-muted-foreground">{b.subtitle}</p>}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" variant="outline" onClick={() => openEdit(b)}>
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => remove(b)}>
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title={editing ? "Edit Banner" : "Tambah Banner"}>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <Label>Gambar Banner {editing ? "(kosongkan jika tidak ganti)" : "*"}</Label>
            <Input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div>
            <Label>Judul (opsional)</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Contoh: Promo Koleksi Terbaru" />
          </div>
          <div>
            <Label>Subjudul (opsional)</Label>
            <Input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Keterangan singkat..." />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Link URL (opsional)</Label>
              <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." />
            </div>
            <div>
              <Label>Urutan Slide</Label>
              <Input type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="size-4 accent-amber-500" />
            Tampilkan banner di Front Store
          </label>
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
