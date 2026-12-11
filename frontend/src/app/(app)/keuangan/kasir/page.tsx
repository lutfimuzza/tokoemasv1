"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Receipt } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { ShiftBar } from "@/components/pos/shift-bar";
import { useToken } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

interface ShiftRow {
  id: string;
  openedAt: string;
  closedAt?: string | null;
  openingCash: string | number;
  expectedCash?: string | number | null;
  actualCash?: string | number | null;
  difference?: string | number | null;
  status: "OPEN" | "CLOSED";
  openNote?: string | null;
  closeNote?: string | null;
  openedBy: { name: string };
  closedBy?: { name: string } | null;
  branch?: { name: string } | null;
}

export default function KasirShiftPage() {
  const token = useToken();
  const [rows, setRows] = useState<ShiftRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch("/finance/shifts", token);
      setRows(res.data ?? []);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Buka / Tutup Kasir</h1>
        <p className="text-sm text-muted-foreground">
          Kelola shift kasir, modal awal laci tunai, dan riwayat rekonsiliasi tutup kasir.
        </p>
      </div>

      <ShiftBar onChanged={load} />

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Waktu Buka / Tutup</th>
                <th className="px-4 py-3 font-medium">Kasir</th>
                <th className="px-4 py-3 text-right font-medium">Modal Awal</th>
                <th className="px-4 py-3 text-right font-medium">Seharusnya</th>
                <th className="px-4 py-3 text-right font-medium">Fisik Laci</th>
                <th className="px-4 py-3 text-right font-medium">Selisih</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground">
                    <Receipt className="mx-auto mb-1 size-8 opacity-40" />
                    Belum ada riwayat shift kasir.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const diff = Number(r.difference ?? 0);
                  return (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                      <td className="px-4 py-3 text-xs">
                        <div>Buka: {new Date(r.openedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</div>
                        {r.closedAt && (
                          <div className="text-muted-foreground">
                            Tutup: {new Date(r.closedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium">{r.openedBy.name}</div>
                        {r.closedBy && <div className="text-muted-foreground">Tutup: {r.closedBy.name}</div>}
                      </td>
                      <td className="px-4 py-3 text-right">{rupiah(r.openingCash)}</td>
                      <td className="px-4 py-3 text-right">{r.expectedCash != null ? rupiah(r.expectedCash) : "-"}</td>
                      <td className="px-4 py-3 text-right font-medium">{r.actualCash != null ? rupiah(r.actualCash) : "-"}</td>
                      <td className={`px-4 py-3 text-right font-bold ${diff === 0 ? "text-emerald-600" : diff > 0 ? "text-amber-600" : "text-rose-600"}`}>
                        {r.difference != null ? (diff > 0 ? `+ ${rupiah(diff)}` : rupiah(diff)) : "-"}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={r.status === "OPEN" ? "gold" : "muted"}>
                          {r.status === "OPEN" ? "Buka" : "Tutup"}
                        </Badge>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y md:hidden">
          {rows.map((r) => {
            const diff = Number(r.difference ?? 0);
            return (
              <div key={r.id} className="space-y-1.5 p-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{r.openedBy.name}</span>
                  <Badge variant={r.status === "OPEN" ? "gold" : "muted"}>{r.status === "OPEN" ? "Buka" : "Tutup"}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {new Date(r.openedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                </p>
                <div className="grid grid-cols-2 gap-1 text-xs">
                  <span className="text-muted-foreground">Modal Awal</span>
                  <span className="text-right">{rupiah(r.openingCash)}</span>
                  <span className="text-muted-foreground">Fisik / Seharusnya</span>
                  <span className="text-right">
                    {r.actualCash != null ? `${rupiah(r.actualCash)} / ${rupiah(r.expectedCash ?? 0)}` : "-"}
                  </span>
                  <span className="text-muted-foreground">Selisih</span>
                  <span className={`text-right font-bold ${diff === 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    {r.difference != null ? rupiah(diff) : "-"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
