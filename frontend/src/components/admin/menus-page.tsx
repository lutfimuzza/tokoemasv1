"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/crud/crud-page";
import { DynamicIcon } from "@/components/dynamic-icon";

interface MenuRow {
  id: string;
  parentId: string | null;
  name: string;
  icon: string | null;
  path: string | null;
  sortOrder: number;
  isActive: boolean;
  parent?: { id: string; name: string } | null;
}

export function MenusPage() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [rows, setRows] = useState<MenuRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<{ row?: MenuRow } | null>(null);
  const [form, setForm] = useState({ parentId: "", name: "", icon: "", path: "", sortOrder: "0", isActive: true });
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<MenuRow | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch("/admin/menus", token);
      setRows(res.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  function openForm(row?: MenuRow) {
    setForm(
      row
        ? {
            parentId: row.parentId ?? "",
            name: row.name,
            icon: row.icon ?? "",
            path: row.path ?? "",
            sortOrder: String(row.sortOrder),
            isActive: row.isActive,
          }
        : { parentId: "", name: "", icon: "", path: "", sortOrder: "0", isActive: true }
    );
    setDialog({ row });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return toast.error("Nama menu wajib diisi");
    setSaving(true);
    try {
      const editing = dialog?.row;
      await apiFetch(editing ? `/admin/menus/${editing.id}` : "/admin/menus", token, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify({ ...form, parentId: form.parentId || null, sortOrder: Number(form.sortOrder) || 0 }),
      });
      toast.success(editing ? "Menu diperbarui" : "Menu ditambahkan");
      setDialog(null);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!toDelete) return;
    try {
      await apiFetch(`/admin/menus/${toDelete.id}`, token, { method: "DELETE" });
      toast.success("Menu dihapus");
      setToDelete(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const parents = rows.filter((r) => !r.parentId && r.id !== dialog?.row?.id);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Manajemen Menu</h1>
          <p className="text-sm text-muted-foreground">Struktur hierarki menu, icon Lucide, urutan, dan route path.</p>
        </div>
        <Button onClick={() => openForm()}><Plus /> Tambah Menu</Button>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Menu</th>
                <th className="px-4 py-3 font-medium">Induk</th>
                <th className="px-4 py-3 font-medium">Path</th>
                <th className="px-4 py-3 text-right font-medium">Urutan</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className="border-b last:border-0 hover:bg-primary/5">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2 font-medium">
                      <DynamicIcon name={m.icon} className="size-4 text-primary" />
                      {m.name}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">{m.parent?.name ?? "-"}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{m.path ?? "-"}</td>
                  <td className="px-4 py-2.5 text-right">{m.sortOrder}</td>
                  <td className="px-4 py-2.5">{m.isActive ? <Badge tone="green">Aktif</Badge> : <Badge tone="muted">Nonaktif</Badge>}</td>
                  <td className="px-4 py-2 text-right">
                    <Button variant="ghost" size="icon" onClick={() => openForm(m)} aria-label="Ubah"><Pencil /></Button>
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(m)} aria-label="Hapus"><Trash2 /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((m) => (
            <div key={m.id} className="space-y-1.5 p-4 text-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-medium">
                  <DynamicIcon name={m.icon} className="size-4 text-primary" />
                  {m.name}
                </div>
                {m.isActive ? <Badge tone="green">Aktif</Badge> : <Badge tone="muted">Nonaktif</Badge>}
              </div>
              <div className="text-xs text-muted-foreground">
                {m.parent ? `Induk: ${m.parent.name} · ` : ""}Urutan {m.sortOrder} · {m.path ?? "Group"}
              </div>
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" onClick={() => openForm(m)} aria-label="Ubah"><Pencil /></Button>
                <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(m)} aria-label="Hapus"><Trash2 /></Button>
              </div>
            </div>
          ))}
        </div>

        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
      </Card>

      <Dialog open={!!dialog} onClose={() => setDialog(null)} title={dialog?.row ? "Ubah Menu" : "Tambah Menu"}>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="name">Nama Menu</Label>
            <Input id="name" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="parentId">Parent Menu</Label>
            <Select id="parentId" value={form.parentId} onChange={(e) => setForm((s) => ({ ...s, parentId: e.target.value }))}>
              <option value="">Tidak ada (Root)</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sortOrder">Urutan</Label>
            <Input id="sortOrder" type="number" value={form.sortOrder} onChange={(e) => setForm((s) => ({ ...s, sortOrder: e.target.value }))} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="icon">Icon Lucide</Label>
            <Input id="icon" value={form.icon} onChange={(e) => setForm((s) => ({ ...s, icon: e.target.value }))} placeholder="mis. Gem, Users" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="path">Route Path</Label>
            <Input id="path" value={form.path} onChange={(e) => setForm((s) => ({ ...s, path: e.target.value }))} placeholder="mis. /pos (kosong untuk group)" />
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/60 bg-white/40 p-3 text-sm dark:border-white/10 dark:bg-white/5 sm:col-span-2">
            <input type="checkbox" className="size-4 accent-[#d4a62a]" checked={form.isActive} onChange={(e) => setForm((s) => ({ ...s, isActive: e.target.checked }))} />
            Menu Aktif
          </label>
          <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>Batal</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Simpan</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title="Hapus menu?" description={toDelete?.name}>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setToDelete(null)}>Batal</Button>
          <Button variant="destructive" onClick={remove}>Hapus</Button>
        </div>
      </Dialog>
    </div>
  );
}
