"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { assetUrl } from "@/lib/api";
import { gram } from "@/lib/format";
import { STATUS_LABEL, type Item, type Option } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ItemThumb, StatusBadge } from "@/components/inventory/item-bits";

const schema = z.object({
  series: z.string().trim().min(1, "Seri wajib diisi"),
  itemTypeId: z.string().min(1, "Pilih jenis barang"),
  purityId: z.string().min(1, "Pilih kadar"),
  weight: z.coerce.number({ invalid_type_error: "Isi angka" }).positive("Berat harus > 0"),
  stock: z.coerce.number({ invalid_type_error: "Isi angka" }).int().min(0).optional(),
  status: z.enum(["READY", "CUCI_POLES", "LEBUR"]).optional(),
});

function ItemForm({
  item,
  types,
  purities,
  saving,
  onSubmit,
  onCancel,
}: {
  item?: Item;
  types: Option[];
  purities: Option[];
  saving: boolean;
  onSubmit: (v: any, file: File | null) => void;
  onCancel: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | undefined>(assetUrl(item?.image));
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<any>({
    resolver: zodResolver(schema),
    defaultValues: item
      ? { series: item.series, itemTypeId: item.itemType.id, purityId: item.purity.id, weight: item.weight }
      : { series: "", itemTypeId: "", purityId: "", weight: "", stock: 0, status: "READY" },
  });

  const err = (n: string) => errors[n]?.message as string | undefined;

  return (
    <form onSubmit={handleSubmit((v) => onSubmit(v, file))} className="grid gap-4 sm:grid-cols-2" noValidate>
      <div className="flex items-center gap-4 sm:col-span-2">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl border border-dashed bg-white/40 dark:bg-white/5">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Foto barang" className="size-full object-cover" />
          ) : (
            <ImagePlus className="size-7 text-muted-foreground" />
          )}
        </div>
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="image">Foto Barang</Label>
          <Input
            id="image"
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f) setPreview(URL.createObjectURL(f));
            }}
          />
          <p className="text-xs text-muted-foreground">Dikompres otomatis di server.</p>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label htmlFor="series">Seri</Label>
        <Input id="series" placeholder="mis. Anting Mawar" {...register("series")} />
        {err("series") && <p className="text-xs text-destructive">{err("series")}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="itemTypeId">Jenis Barang</Label>
        <Select id="itemTypeId" {...register("itemTypeId")}>
          <option value="">Pilih...</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
        {err("itemTypeId") && <p className="text-xs text-destructive">{err("itemTypeId")}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="purityId">Kadar</Label>
        <Select id="purityId" {...register("purityId")}>
          <option value="">Pilih...</option>
          {purities.map((p) => (
            <option key={p.id} value={p.id}>{p.code}</option>
          ))}
        </Select>
        {err("purityId") && <p className="text-xs text-destructive">{err("purityId")}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="weight">Berat (gram)</Label>
        <Input id="weight" type="number" step="0.001" inputMode="decimal" {...register("weight")} />
        {err("weight") && <p className="text-xs text-destructive">{err("weight")}</p>}
      </div>
      {!item && (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stock">Stok Awal</Label>
            <Input id="stock" type="number" step="1" inputMode="numeric" {...register("stock")} />
            {err("stock") && <p className="text-xs text-destructive">{err("stock")}</p>}
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="status">Status Barang</Label>
            <Select id="status" {...register("status")}>
              {Object.entries(STATUS_LABEL).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </Select>
          </div>
        </>
      )}
      {item && <p className="text-xs text-muted-foreground sm:col-span-2">Kode {item.code} tidak berubah. Ubah jumlah stok lewat menu Kelola Barang.</p>}

      <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>Batal</Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="animate-spin" />}
          Simpan
        </Button>
      </div>
    </form>
  );
}

export function StockPage() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";

  const [types, setTypes] = useState<Option[]>([]);
  const [purities, setPurities] = useState<Option[]>([]);
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [fType, setFType] = useState("");
  const [fPurity, setFPurity] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [showEmpty, setShowEmpty] = useState(false);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Item[]>([]);
  const [meta, setMeta] = useState({ total: 0, pageSize: 10 });
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<{ item?: Item } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [toDelete, setToDelete] = useState<Item | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!token) return;
    Promise.all([apiFetch("/master/jenis-barang?all=1", token), apiFetch("/master/kadar?all=1", token)])
      .then(([t, p]) => {
        setTypes(t.data);
        setPurities(p.data);
      })
      .catch((e) => toast.error((e as Error).message));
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
      const qs = new URLSearchParams({ page: String(page), pageSize: "10", q: dq });
      if (fType) qs.set("itemTypeId", fType);
      if (fPurity) qs.set("purityId", fPurity);
      if (fStatus) qs.set("status", fStatus);
      if (!showEmpty) qs.set("inStock", "1");
      const res = await apiFetch(`/items?${qs}`, token);
      setRows(res.data ?? []);
      setMeta(res.meta ?? { total: 0, pageSize: 10 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, dq, fType, fPurity, fStatus, showEmpty]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(v: any, file: File | null) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const fd = new FormData();
      for (const [k, val] of Object.entries(v)) if (val !== undefined && val !== null) fd.set(k, String(val));
      if (file) fd.set("image", file);
      const editing = dialog?.item;
      await apiFetch(editing ? `/items/${editing.id}` : "/items", token, { method: editing ? "PUT" : "POST", body: fd });
      toast.success(editing ? "Barang diperbarui" : "Barang ditambahkan");
      setDialog(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/items/${toDelete.id}`, token, { method: "DELETE" });
      toast.success("Barang dihapus");
      setToDelete(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil((meta?.total ?? 0) / (meta?.pageSize || 10)));
  const actions = (i: Item) => (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" size="icon" aria-label="Ubah" onClick={() => setDialog({ item: i })}><Pencil /></Button>
      <Button variant="ghost" size="icon" aria-label="Hapus" className="text-destructive hover:text-destructive" onClick={() => setToDelete(i)}><Trash2 /></Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Stok Barang</h1>
          <p className="text-sm text-muted-foreground">Kode barang dibuat otomatis: [Kadar][Jenis][Nomor unik].</p>
        </div>
        <Button onClick={() => setDialog({})}><Plus /> Tambah Barang</Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kode / seri..." className="pl-9" />
        </div>
        <Select value={fType} onChange={(e) => { setFType(e.target.value); setPage(1); }}>
          <option value="">Semua jenis</option>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <Select value={fPurity} onChange={(e) => { setFPurity(e.target.value); setPage(1); }}>
          <option value="">Semua kadar</option>
          {purities.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
        </Select>
        <Select value={fStatus} onChange={(e) => { setFStatus(e.target.value); setPage(1); }}>
          <option value="">Semua status</option>
          {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </div>

      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          className="size-4 accent-[#d4a62a]"
          checked={showEmpty}
          onChange={(e) => {
            setShowEmpty(e.target.checked);
            setPage(1);
          }}
        />
        Tampilkan barang dengan stok 0
      </label>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                {["Foto", "Kode", "Seri", "Jenis", "Kadar", "Berat", "Stok", "Total Berat", "Status", ""].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} className="border-b transition-colors last:border-0 hover:bg-primary/5">
                  <td className="px-4 py-2"><ItemThumb image={i.image} /></td>
                  <td className="px-4 py-2 font-medium">{i.code}</td>
                  <td className="px-4 py-2">{i.series}</td>
                  <td className="px-4 py-2">{i.itemType.name}</td>
                  <td className="px-4 py-2">{i.purity.code}</td>
                  <td className="px-4 py-2">{gram(i.weight)}</td>
                  <td className="px-4 py-2 font-medium">{i.stock}</td>
                  <td className="px-4 py-2">{gram(i.totalWeight)}</td>
                  <td className="px-4 py-2"><StatusBadge status={i.status} /></td>
                  <td className="px-4 py-2">{actions(i)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((i) => (
            <div key={i.id} className="space-y-2 p-4">
              <div className="flex items-center gap-3">
                <ItemThumb image={i.image} className="size-14" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{i.series}</div>
                  <div className="truncate text-xs text-muted-foreground">{i.code} · {i.itemType.name} · {i.purity.code}</div>
                </div>
                <StatusBadge status={i.status} />
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Berat {gram(i.weight)}</span>
                <span>Stok <b>{i.stock}</b> · {gram(i.totalWeight)}</span>
              </div>
              {actions(i)}
            </div>
          ))}
        </div>

        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
        {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Belum ada barang.</p>}

        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <span>{meta.total} barang · Halaman {page}/{totalPages}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft /></Button>
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight /></Button>
          </div>
        </div>
      </Card>

      <Dialog open={!!dialog} onClose={() => setDialog(null)} title={dialog?.item ? "Ubah Barang" : "Tambah Barang"}>
        {dialog && (
          <ItemForm key={dialog.item?.id ?? "new"} item={dialog.item} types={types} purities={purities} saving={saving} onSubmit={save} onCancel={() => setDialog(null)} />
        )}
      </Dialog>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title="Hapus barang?" description={toDelete ? `${toDelete.code} · ${toDelete.series}` : undefined}>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setToDelete(null)}>Batal</Button>
          <Button variant="destructive" onClick={remove} disabled={deleting}>
            {deleting && <Loader2 className="animate-spin" />}
            Hapus
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
