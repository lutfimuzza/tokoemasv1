"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight, KeyRound, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/crud/crud-page";

interface UserRow {
  id: string;
  name: string;
  email: string;
  roleId: string;
  branchId: string | null;
  createdAt: string;
  updatedAt: string;
  role: { id: string; code: string; name: string };
  branch?: { id: string; code: string; name: string } | null;
}

export function UsersPage() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [roles, setRoles] = useState<{ id: string; name: string }[]>([]);
  const [branches, setBranches] = useState<{ id: string; code: string; name: string }[]>([]);
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<UserRow[]>([]);
  const [meta, setMeta] = useState({ total: 0, pageSize: 10 });
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<{ user?: UserRow } | null>(null);
  const [form, setForm] = useState({ name: "", email: "", roleId: "", branchId: "", password: "" });
  const [pwDialog, setPwDialog] = useState<UserRow | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<UserRow | null>(null);

  useEffect(() => {
    if (!token) return;
    Promise.all([apiFetch("/admin/roles", token), apiFetch("/admin/branches", token)])
      .then(([r, b]) => {
        setRoles(r.data);
        setBranches(b.data);
      })
      .catch(() => undefined);
  }, [token]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDq(q);
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/admin/users?page=${page}&pageSize=10&q=${encodeURIComponent(dq)}`, token);
      setRows(res.data);
      setMeta(res.meta);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, dq]);

  useEffect(() => {
    load();
  }, [load]);

  function openForm(user?: UserRow) {
    setForm(
      user
        ? { name: user.name, email: user.email, roleId: user.roleId, branchId: user.branchId ?? "", password: "" }
        : { name: "", email: "", roleId: "", branchId: "", password: "" }
    );
    setDialog({ user });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const editing = dialog?.user;
      const payload = editing
        ? { name: form.name, email: form.email, roleId: form.roleId, branchId: form.branchId || null }
        : { ...form, branchId: form.branchId || null };
      await apiFetch(editing ? `/admin/users/${editing.id}` : "/admin/users", token, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      toast.success(editing ? "Pengguna diperbarui" : "Pengguna ditambahkan");
      setDialog(null);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function resetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!pwDialog) return;
    setSaving(true);
    try {
      await apiFetch(`/admin/users/${pwDialog.id}/password`, token, {
        method: "PATCH",
        body: JSON.stringify({ password: newPassword }),
      });
      toast.success(`Password ${pwDialog.name} diperbarui`);
      setPwDialog(null);
      setNewPassword("");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!toDelete) return;
    try {
      await apiFetch(`/admin/users/${toDelete.id}`, token, { method: "DELETE" });
      toast.success("Pengguna dihapus");
      setToDelete(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const fmtDate = (d: string) => new Date(d).toLocaleDateString("id-ID", { dateStyle: "medium" });
  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));

  const actions = (u: UserRow) => (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" size="icon" title="Ubah / Reset Password" onClick={() => { setPwDialog(u); setNewPassword(""); }} aria-label="Reset password">
        <KeyRound />
      </Button>
      <Button variant="ghost" size="icon" onClick={() => openForm(u)} aria-label="Ubah"><Pencil /></Button>
      <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(u)} aria-label="Hapus"><Trash2 /></Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Manajemen Pengguna</h1>
          <p className="text-sm text-muted-foreground">Kelola akun operator, role akses, dan reset password.</p>
        </div>
        <Button onClick={() => openForm()}><Plus /> Tambah Pengguna</Button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama atau email..." className="pl-9" />
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Nama</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Cabang</th>
                <th className="px-4 py-3 font-medium">Dibuat</th>
                <th className="px-4 py-3 font-medium">Diperbarui</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className="border-b last:border-0 hover:bg-primary/5">
                  <td className="px-4 py-3 font-medium">{u.name}</td>
                  <td className="px-4 py-3">{u.email}</td>
                  <td className="px-4 py-3"><Badge tone="gold">{u.role.name}</Badge></td>
                  <td className="px-4 py-3">{u.branch ? <Badge tone="muted">{u.branch.name}</Badge> : <span className="text-xs text-muted-foreground">Semua</span>}</td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtDate(u.createdAt)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtDate(u.updatedAt)}</td>
                  <td className="px-4 py-2">{actions(u)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((u) => (
            <div key={u.id} className="space-y-1.5 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{u.name}</span>
                <Badge tone="gold">{u.role.name}</Badge>
              </div>
              <div className="text-xs text-muted-foreground">{u.email} · {u.branch?.name ?? "Semua Cabang"}</div>
              {actions(u)}
            </div>
          ))}
        </div>

        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}

        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <span>{meta.total} pengguna · Halaman {page}/{totalPages}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft /></Button>
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight /></Button>
          </div>
        </div>
      </Card>

      <Dialog open={!!dialog} onClose={() => setDialog(null)} title={dialog?.user ? "Ubah Pengguna" : "Tambah Pengguna"}>
        <form onSubmit={save} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="uname">Nama</Label>
            <Input id="uname" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="uemail">Email</Label>
            <Input id="uemail" type="email" value={form.email} onChange={(e) => setForm((s) => ({ ...s, email: e.target.value }))} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="urole">Role</Label>
            <Select id="urole" value={form.roleId} onChange={(e) => setForm((s) => ({ ...s, roleId: e.target.value }))}>
              <option value="">Pilih...</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ubranch">Cabang</Label>
            <Select id="ubranch" value={form.branchId} onChange={(e) => setForm((s) => ({ ...s, branchId: e.target.value }))}>
              <option value="">Semua Cabang (khusus Superadmin)</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
            </Select>
          </div>
          {!dialog?.user && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="upass">Password</Label>
              <Input id="upass" type="password" value={form.password} onChange={(e) => setForm((s) => ({ ...s, password: e.target.value }))} placeholder="Minimal 6 karakter" />
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>Batal</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Simpan</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!pwDialog} onClose={() => setPwDialog(null)} title={`Reset Password ${pwDialog?.name ?? ""}`}>
        <form onSubmit={resetPassword} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="newpw">Password Baru</Label>
            <Input id="newpw" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Minimal 6 karakter" />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setPwDialog(null)}>Batal</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Ubah Password</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title="Hapus pengguna?" description={toDelete?.email}>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setToDelete(null)}>Batal</Button>
          <Button variant="destructive" onClick={remove}>Hapus</Button>
        </div>
      </Dialog>
    </div>
  );
}
