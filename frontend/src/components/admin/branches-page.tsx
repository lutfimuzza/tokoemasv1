"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/crud/crud-page";

interface BranchRow {
  id: string;
  code: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  isActive: boolean;
  _count: { users: number; items: number; sales: number };
}

export function BranchesPage() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [rows, setRows] = useState<BranchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<{ row?: BranchRow } | null>(null);
  const [form, setForm] = useState({ code: "", name: "", phone: "", address: "", isActive: true });
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<BranchRow | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch("/admin/branches", token);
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

  function openForm(row?: BranchRow) {
    setForm(
      row
        ? { code: row.code, name: row.name, phone: row.phone ?? "", address: row.address ?? "", isActive: row.isActive }
        : { code: "", name: "", phone: "", address: "", isActive: true }
    );
    setDialog({ row });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) return toast.error("Kode dan nama cabang wajib diisi");
    setSaving(true);
    try {
      const editing = dialog?.row;
      await apiFetch(editing ? `/admin/branches/${editing.id}` : "/admin/branches", token, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      toast.success(editing ? "Cabang diperbarui" : "Cabang ditambahkan");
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
      await apiFetch(`/admin/branches/${toDelete.id}`, token, { method: "DELETE" });
      toast.success("Cabang dihapus");
      setToDelete(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Manajemen Cabang</h1>
          <p className="text-sm text-muted-foreground">Kelola cabang toko. Stok, kasir, dan laporan terpisah per cabang.</p>
        </div>
        <Button onClick={() => openForm()}><Plus /> Tambah Cabang</Button>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Kode</th>
                <th className="px-4 py-3 font-medium">Nama Cabang</th>
                <th className="px-4 py-3 font-medium">Telepon</th>
                <th className="px-4 py-3 font-medium">Alamat</th>
                <th className="px-4 py-3 text-right font-medium">Data</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-b last:border-0 hover:bg-primary/5">
                  <td className="px-4 py-3 font-medium">{b.code}</td>
                  <td className="px-4 py-3 font-medium">{b.name}</td>
                  <td className="px-4 py-3">{b.phone ?? "-"}</td>
                  <td className="max-w-xs truncate px-4 py-3 text-muted-foreground">{b.address ?? "-"}</td>
                  <td className="px-4 py-3 text-right text-xs text-muted-foreground">
                    {b._count.users} user · {b._count.items} barang · {b._count.sales} jual
                  </td>
                  <td className="px-4 py-3">{b.isActive ? <Badge tone="green">Aktif</Badge> : <Badge tone="muted">Nonaktif</Badge>}</td>
                  <td className="px-4 py-2 text-right">
                    <Button variant="ghost" size="icon" onClick={() => openForm(b)} aria-label="Ubah"><Pencil /></Button>
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(b)} aria-label="Hapus"><Trash2 /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((b) => (
            <div key={b.id} className="space-y-1.5 p-4 text-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold">{b.name}</div>
                  <div className="text-xs text-muted-foreground">{b.code} · {b.phone ?? "-"}</div>
                </div>
                {b.isActive ? <Badge tone="green">Aktif</Badge> : <Badge tone="muted">Nonaktif</Badge>}
              </div>
              <div className="text-xs text-muted-foreground">
                {b._count.users} user · {b._count.items} barang · {b._count.sales} penjualan
              </div>
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" onClick={() => openForm(b)} aria-label="Ubah"><Pencil /></Button>
                <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setToDelete(b)} aria-label="Hapus"><Trash2 /></Button>
              </div>
            </div>
          ))}
        </div>
        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
      </Card>

      <Dialog open={!!dialog} onClose={() => setDialog(null)} title={dialog?.row ? "Ubah Cabang" : "Tambah Cabang"}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bcode">Kode Cabang</Label>
              <Input id="bcode" value={form.code} onChange={(e) => setForm((s) => ({ ...s, code: e.target.value }))} placeholder="mis. CAB-01" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bphone">Telepon</Label>
              <Input id="bphone" value={form.phone} onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bname">Nama Cabang</Label>
            <Input id="bname" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} placeholder="mis. Cabang Bandung" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="baddr">Alamat</Label>
            <Textarea id="baddr" value={form.address} onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))} />
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/60 bg-white/40 p-3 text-sm dark:border-white/10 dark:bg-white/5">
            <input type="checkbox" className="size-4 accent-[#d4a62a]" checked={form.isActive} onChange={(e) => setForm((s) => ({ ...s, isActive: e.target.checked }))} />
            Cabang Aktif
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>Batal</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Simpan</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title="Hapus cabang?" description={toDelete?.name}>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setToDelete(null)}>Batal</Button>
          <Button variant="destructive" onClick={remove}>Hapus</Button>
        </div>
      </Dialog>
    </div>
  );
}
