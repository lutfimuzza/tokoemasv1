"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ZodTypeAny } from "zod";
import { ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";

export interface Field {
  name: string;
  label: string;
  type?: "text" | "email" | "number" | "money" | "textarea" | "checkbox" | "select";
  step?: string;
  full?: boolean;
  placeholder?: string;
  options?: { value: string; label: string }[];
  optionsFrom?: { endpoint: string; labelKey: string; valueKey?: string };
}

export interface Column {
  key: string;
  label: string;
  render?: (row: any) => React.ReactNode;
  className?: string;
}

export interface CrudConfig {
  title: string;
  description?: string;
  singular: string; // "Kadar" -> "Tambah Kadar"
  endpoint: string; // mis. /master/kadar
  schema: ZodTypeAny;
  fields: Field[];
  columns: Column[];
  defaults: Record<string, any>;
  searchPlaceholder?: string;
  headerActions?: (reload: () => void) => React.ReactNode;
  rowActions?: (row: any) => React.ReactNode;
  toForm?: (row: any) => Record<string, any>;
}

const selectCls =
  "h-10 w-full rounded-xl border border-white/60 bg-white/50 px-3 text-base outline-none backdrop-blur transition-colors focus-visible:ring-2 focus-visible:ring-ring dark:border-white/10 dark:bg-white/5 md:text-sm dark:[&>option]:bg-neutral-900";

export function Badge({ children, tone = "gold" }: { children: React.ReactNode; tone?: "gold" | "muted" | "green" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        tone === "gold" && "bg-primary/20 text-amber-800 dark:text-amber-200",
        tone === "green" && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
        tone === "muted" && "bg-black/5 text-muted-foreground dark:bg-white/10"
      )}
    >
      {children}
    </span>
  );
}

function RecordForm({
  config,
  initial,
  optionMap,
  saving,
  onSubmit,
  onCancel,
}: {
  config: CrudConfig;
  initial: Record<string, any>;
  optionMap: Record<string, { value: string; label: string }[]>;
  saving: boolean;
  onSubmit: (v: any) => void;
  onCancel: () => void;
}) {
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<any>({ resolver: zodResolver(config.schema), defaultValues: initial });

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      {config.fields.map((f) => {
        const err = errors[f.name]?.message as string | undefined;
        const opts = f.options ?? optionMap[f.name] ?? [];
        return (
          <div key={f.name} className={cn("flex flex-col gap-1.5", (f.full || f.type === "textarea" || f.type === "checkbox") && "sm:col-span-2")}>
            {f.type === "checkbox" ? (
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/60 bg-white/40 p-3 text-sm dark:border-white/10 dark:bg-white/5">
                <input type="checkbox" className="size-4 accent-[#d4a62a]" {...register(f.name)} />
                {f.label}
              </label>
            ) : (
              <>
                <Label htmlFor={f.name}>{f.label}</Label>
                {f.type === "textarea" ? (
                  <Textarea id={f.name} placeholder={f.placeholder} {...register(f.name)} />
                ) : f.type === "money" ? (
                  <Controller
                    name={f.name}
                    control={control}
                    render={({ field }) => (
                      <MoneyInput id={f.name} value={field.value} onValueChange={field.onChange} placeholder={f.placeholder} />
                    )}
                  />
                ) : f.type === "select" ? (
                  <select id={f.name} className={selectCls} {...register(f.name)}>
                    <option value="">Pilih...</option>
                    {opts.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input id={f.name} type={f.type ?? "text"} step={f.step} inputMode={f.type === "number" ? "decimal" : undefined} placeholder={f.placeholder} {...register(f.name)} />
                )}
              </>
            )}
            {err && <p className="text-xs text-destructive">{err}</p>}
          </div>
        );
      })}
      <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>
          Batal
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="animate-spin" />}
          Simpan
        </Button>
      </div>
    </form>
  );
}

export function CrudPage({ config }: { config: CrudConfig }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";

  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<any[]>([]);
  const [meta, setMeta] = useState({ page: 1, pageSize: 10, total: 0 });
  const [loading, setLoading] = useState(true);
  const [optionMap, setOptionMap] = useState<Record<string, { value: string; label: string }[]>>({});
  const [optionsReady, setOptionsReady] = useState(false);
  const [dialog, setDialog] = useState<{ row?: any } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [toDelete, setToDelete] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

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
      const res = await apiFetch(`${config.endpoint}?page=${page}&pageSize=10&q=${encodeURIComponent(dq)}`, token);
      setRows(res.data);
      setMeta(res.meta);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, config.endpoint, page, dq]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!token) return;
    const remote = config.fields.filter((f) => f.optionsFrom);
    if (!remote.length) return setOptionsReady(true);
    Promise.all(
      remote.map(async (f) => {
        const o = f.optionsFrom!;
        const res = await apiFetch(`${o.endpoint}?all=1`, token);
        return [f.name, res.data.map((r: any) => ({ value: r[o.valueKey ?? "id"], label: r[o.labelKey] }))] as const;
      })
    )
      .then((entries) => setOptionMap(Object.fromEntries(entries)))
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setOptionsReady(true));
  }, [token, config.fields]);

  async function save(values: any) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const editing = dialog?.row;
      await apiFetch(editing ? `${config.endpoint}/${editing.id}` : config.endpoint, token, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(values),
      });
      toast.success(editing ? "Data diperbarui" : "Data ditambahkan");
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
      await apiFetch(`${config.endpoint}/${toDelete.id}`, token, { method: "DELETE" });
      toast.success("Data dihapus");
      setToDelete(null);
      if (rows.length === 1 && page > 1) setPage(page - 1);
      else load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  const initial = (row?: any) => {
    if (!row) return config.defaults;
    if (config.toForm) return config.toForm(row);
    return Object.fromEntries(config.fields.map((f) => [f.name, row[f.name] ?? (f.type === "checkbox" ? false : "")]));
  };

  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));
  const actions = (row: any) => (
    <div className="flex items-center justify-end gap-1">
      {config.rowActions?.(row)}
      <Button variant="ghost" size="icon" aria-label="Ubah" onClick={() => setDialog({ row })}>
        <Pencil />
      </Button>
      <Button variant="ghost" size="icon" aria-label="Hapus" className="text-destructive hover:text-destructive" onClick={() => setToDelete(row)}>
        <Trash2 />
      </Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{config.title}</h1>
          {config.description && <p className="text-sm text-muted-foreground">{config.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {config.headerActions?.(load)}
          <Button onClick={() => setDialog({})} disabled={!optionsReady}>
            <Plus /> Tambah {config.singular}
          </Button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={config.searchPlaceholder ?? "Cari..."} className="pl-9" />
      </div>

      <Card className="overflow-hidden">
        {/* Desktop: tabel */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                {config.columns.map((c) => (
                  <th key={c.key} className={cn("px-4 py-3 font-medium", c.className)}>
                    {c.label}
                  </th>
                ))}
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b last:border-0 transition-colors hover:bg-primary/5">
                  {config.columns.map((c) => (
                    <td key={c.key} className={cn("px-4 py-3", c.className)}>
                      {c.render ? c.render(row) : (row[c.key] ?? "-")}
                    </td>
                  ))}
                  <td className="px-4 py-2">{actions(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* HP: kartu */}
        <div className="divide-y md:hidden">
          {rows.map((row) => (
            <div key={row.id} className="space-y-2 p-4">
              {config.columns.map((c) => (
                <div key={c.key} className="flex items-start justify-between gap-3 text-sm">
                  <span className="shrink-0 text-muted-foreground">{c.label}</span>
                  <span className="text-right">{c.render ? c.render(row) : (row[c.key] ?? "-")}</span>
                </div>
              ))}
              <div className="pt-1">{actions(row)}</div>
            </div>
          ))}
        </div>

        {loading && (
          <div className="grid place-items-center p-8 text-muted-foreground">
            <Loader2 className="animate-spin" />
          </div>
        )}
        {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Belum ada data.</p>}

        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <span>
            {meta.total} data · Halaman {page}/{totalPages}
          </span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya">
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Berikutnya">
              <ChevronRight />
            </Button>
          </div>
        </div>
      </Card>

      <Dialog open={!!dialog} onClose={() => setDialog(null)} title={`${dialog?.row ? "Ubah" : "Tambah"} ${config.singular}`}>
        {dialog && (
          <RecordForm
            key={dialog.row?.id ?? "new"}
            config={config}
            initial={initial(dialog.row)}
            optionMap={optionMap}
            saving={saving}
            onSubmit={save}
            onCancel={() => setDialog(null)}
          />
        )}
      </Dialog>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title="Hapus data?" description="Tindakan ini tidak dapat dibatalkan.">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setToDelete(null)}>
            Batal
          </Button>
          <Button variant="destructive" onClick={remove} disabled={deleting}>
            {deleting && <Loader2 className="animate-spin" />}
            Hapus
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
