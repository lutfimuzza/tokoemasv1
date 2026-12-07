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
import { Badge } from "@/components/crud/crud-page";

interface RoleRow {
  id: string;
  code: string;
  name: string;
  userCount: number;
  menuCount: number;
  menuIds: string[];
}

interface MenuItem {
  id: string;
  parentId: string | null;
  name: string;
  path: string | null;
}

export function RolesPage() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [menus, setMenus] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<{ role?: RoleRow } | null>(null);
  const [form, setForm] = useState({ code: "", name: "", menuIds: [] as string[] });
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<RoleRow | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [r, m] = await Promise.all([apiFetch("/admin/roles", token), apiFetch("/admin/menus", token)]);
      setRoles(r.data);
      setMenus(m.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  function openForm(role?: RoleRow) {
    setForm(role ? { code: role.code, name: role.name, menuIds: role.menuIds } : { code: "", name: "", menuIds: [] });
    setDialog({ role });
  }

  function toggleMenu(id: string) {
    setForm((s) => ({
      ...s,
      menuIds: s.menuIds.includes(id) ? s.menuIds.filter((x) => x !== id) : [...s.menuIds, id],
    }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) return toast.error("Kode dan nama role wajib diisi");
    setSaving(true);
    try {
      const editing = dialog?.role;
      await apiFetch(editing ? `/admin/roles/${editing.id}` : "/admin/roles", token, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      toast.success(editing ? "Role diperbarui" : "Role ditambahkan");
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
      await apiFetch(`/admin/roles/${toDelete.id}`, token, { method: "DELETE" });
      toast.success("Role dihapus");
      setToDelete(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const roots = menus.filter((m) => !m.parentId);
  const childrenOf = (pid: string) => menus.filter((m) => m.parentId === pid);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Manajemen Role</h1>
          <p className="text-sm text-muted-foreground">Atur hak akses menu per role pengguna.</p>
        </div>
        <Button onClick={() => openForm()}><Plus /> Tambah Role</Button>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Kode Role</th>
                <th className="px-4 py-3 font-medium">Nama Role</th>
                <th className="px-4 py-3 text-right font-medium">Jumlah Pengguna</th>
                <th className="px-4 py-3 text-right font-medium">Jumlah Menu Akses</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                  <td className="px-4 py-3 font-medium">{r.code}</td>
                  <td className="px-4 py-3">{r.name}</td>
                  <td className="px-4 py-3 text-right"><Badge tone="muted">{r.userCount} user</Badge></td>
                  <td className="px-4 py-3 text-right"><Badge tone="gold">{r.menuCount} menu</Badge></td>
                  <td className="px-4 py-2 text-right">
                    <Button variant="ghost" size="icon" onClick={() => openForm(r)} aria-label="Edit"><Pencil /></Button>
                    {r.code !== "SUPERADMIN" && (
                      <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(r)} aria-label="Hapus"><Trash2 /></Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {roles.map((r) => (
            <div key={r.id} className="space-y-2 p-4 text-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold">{r.name}</div>
                  <div className="text-xs text-muted-foreground">{r.code}</div>
                </div>
                <div className="flex gap-1">
                  <Badge tone="muted">{r.userCount} user</Badge>
                  <Badge tone="gold">{r.menuCount} menu</Badge>
                </div>
              </div>
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" onClick={() => openForm(r)} aria-label="Edit"><Pencil /></Button>
                {r.code !== "SUPERADMIN" && (
                  <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(r)} aria-label="Hapus"><Trash2 /></Button>
                )}
              </div>
            </div>
          ))}
        </div>
        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
      </Card>

      <Dialog open={!!dialog} onClose={() => setDialog(null)} size="lg" title={dialog?.role ? `Edit Role ${dialog.role.name}` : "Tambah Role"}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="code">Kode Role</Label>
              <Input
                id="code"
                value={form.code}
                disabled={dialog?.role?.code === "SUPERADMIN"}
                onChange={(e) => setForm((s) => ({ ...s, code: e.target.value }))}
                placeholder="mis. KASIR"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">Nama Role</Label>
              <Input id="name" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} placeholder="mis. Kasir" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Hak Akses Menu ({form.menuIds.length} dipilih)</Label>
              <div className="flex gap-2 text-xs">
                <button type="button" className="text-primary hover:underline" onClick={() => setForm((s) => ({ ...s, menuIds: menus.filter((m) => m.path).map((m) => m.id) }))}>
                  Pilih Semua
                </button>
                <button type="button" className="text-muted-foreground hover:underline" onClick={() => setForm((s) => ({ ...s, menuIds: [] }))}>
                  Kosongkan
                </button>
              </div>
            </div>
            <div className="max-h-72 space-y-3 overflow-y-auto rounded-xl border bg-white/30 p-3 dark:bg-white/5">
              {roots.map((r) => {
                const kids = childrenOf(r.id);
                if (!kids.length) {
                  return (
                    <label key={r.id} className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                      <input type="checkbox" className="size-4 accent-[#d4a62a]" checked={form.menuIds.includes(r.id)} onChange={() => toggleMenu(r.id)} />
                      <span>{r.name}</span>
                      {r.path && <span className="font-mono text-xs text-muted-foreground">{r.path}</span>}
                    </label>
                  );
                }
                return (
                  <div key={r.id} className="space-y-1.5 border-t pt-2 first:border-0 first:pt-0">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{r.name}</div>
                    <div className="grid gap-1.5 pl-2 sm:grid-cols-2">
                      {kids.map((k) => (
                        <label key={k.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <input type="checkbox" className="size-4 accent-[#d4a62a]" checked={form.menuIds.includes(k.id)} onChange={() => toggleMenu(k.id)} />
                          <span className="truncate">{k.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>Batal</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Simpan</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title="Hapus role?" description={toDelete?.name}>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setToDelete(null)}>Batal</Button>
          <Button variant="destructive" onClick={remove}>Hapus</Button>
        </div>
      </Dialog>
    </div>
  );
}
