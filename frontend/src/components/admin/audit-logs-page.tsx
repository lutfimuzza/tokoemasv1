"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight, Eye, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/crud/crud-page";

interface AuditRow {
  id: string;
  action: "LOGIN" | "LOGOUT" | "CREATE" | "UPDATE" | "DELETE" | "OTHER";
  module: string;
  recordId: string | null;
  detail: unknown;
  ip: string | null;
  createdAt: string;
  user?: { name: string; email: string } | null;
}

const ACTION_TONE: Record<AuditRow["action"], "gold" | "green" | "muted"> = {
  LOGIN: "green",
  LOGOUT: "muted",
  CREATE: "green",
  UPDATE: "gold",
  DELETE: "muted",
  OTHER: "muted",
};

export function AuditLogsPage() {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [meta, setMeta] = useState({ total: 0, pageSize: 15 });
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AuditRow | null>(null);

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
      const qs = new URLSearchParams({ page: String(page), pageSize: "15", q: dq });
      if (action) qs.set("action", action);
      const res = await apiFetch(`/admin/audit-logs?${qs}`, token);
      setRows(res.data);
      setMeta(res.meta);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, page, dq, action]);

  useEffect(() => {
    load();
  }, [load]);

  const fmtDate = (d: string) => new Date(d).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "medium" });
  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Log Akses (Audit Trail)</h1>
        <p className="text-sm text-muted-foreground">Catatan otomatis aktivitas login, logout, dan perubahan data.</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari user, modul, atau ID data..." className="pl-9" />
        </div>
        <Select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          <option value="">Semua aksi</option>
          {["LOGIN", "LOGOUT", "CREATE", "UPDATE", "DELETE"].map((a) => <option key={a} value={a}>{a}</option>)}
        </Select>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Waktu</th>
                <th className="px-4 py-3 font-medium">Pengguna</th>
                <th className="px-4 py-3 font-medium">Aksi</th>
                <th className="px-4 py-3 font-medium">Modul</th>
                <th className="px-4 py-3 font-medium">IP</th>
                <th className="px-4 py-3 text-right font-medium">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs">{fmtDate(r.createdAt)}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{r.user?.name ?? "-"}</div>
                    <div className="text-xs text-muted-foreground">{r.user?.email ?? ""}</div>
                  </td>
                  <td className="px-4 py-2.5"><Badge tone={ACTION_TONE[r.action]}>{r.action}</Badge></td>
                  <td className="px-4 py-2.5 font-mono text-xs">{r.module}</td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground">{r.ip ?? "-"}</td>
                  <td className="px-4 py-2 text-right">
                    {r.detail ? (
                      <Button variant="ghost" size="icon" onClick={() => setSelected(r)} aria-label="Lihat detail"><Eye /></Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">-</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((r) => (
            <div key={r.id} className="space-y-1.5 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium">{r.user?.name ?? "-"}</span>
                <Badge tone={ACTION_TONE[r.action]}>{r.action}</Badge>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span className="font-mono">{r.module}</span>
                <span>{fmtDate(r.createdAt)}</span>
              </div>
              {!!r.detail && (
                <div className="flex justify-end">
                  <Button variant="outline" size="sm" onClick={() => setSelected(r)}><Eye /> Detail</Button>
                </div>
              )}
            </div>
          ))}
        </div>

        {loading && <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
        {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Belum ada log aktivitas.</p>}

        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <span>{meta.total} log · Halaman {page}/{totalPages}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft /></Button>
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight /></Button>
          </div>
        </div>
      </Card>

      <Dialog open={!!selected} onClose={() => setSelected(null)} size="lg" title={`Detail Log (${selected?.action ?? ""})`}>
        {selected && (
          <pre className="max-h-96 overflow-auto rounded-xl border bg-black/5 p-3 font-mono text-xs dark:bg-black/40">
            {JSON.stringify(selected.detail, null, 2)}
          </pre>
        )}
      </Dialog>
    </div>
  );
}
