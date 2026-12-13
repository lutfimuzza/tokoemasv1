"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Lock, LockOpen, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { Field, useToken } from "@/components/pos/shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";

interface CurrentShiftData {
  shift: {
    id: string;
    openedAt: string;
    openingCash: string | number;
    openedBy: { name: string };
    branch?: { name: string } | null;
  };
  stats: {
    openingCash: number;
    cashSales: number;
    cashServices: number;
    cashManualIn: number;
    cashPurchases: number;
    cashManualOut: number;
    expectedCash: number;
    bankBreakdown: { bankId: string; name: string; accountNumber: string; inAmount: number; outAmount: number; net: number }[];
    nonCashOtherNet: number;
  };
}

export function ShiftBar({
  onChanged,
  onShiftStatusChange,
}: {
  onChanged?: () => void;
  onShiftStatusChange?: (isOpen: boolean) => void;
}) {
  const token = useToken();
  const [data, setData] = useState<CurrentShiftData | null>(null);
  const [loading, setLoading] = useState(true);

  const [openModal, setOpenModal] = useState(false);
  const [closeModal, setCloseModal] = useState(false);
  const [openingCash, setOpeningCash] = useState("0");
  const [openNote, setOpenNote] = useState("");
  const [actualCash, setActualCash] = useState("");
  const [closeNote, setCloseNote] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    if (!token) {
      onShiftStatusChange?.(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch("/finance/shifts/current", token);
      const currentShift = res.data ?? null;
      setData(currentShift);
      onShiftStatusChange?.(!!currentShift);
    } catch (error) {
      setData(null);
      onShiftStatusChange?.(false);
      toast.error(`Gagal memuat status kasir: ${(error as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [token, onShiftStatusChange]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleOpen(e: React.FormEvent) {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await apiFetch("/finance/shifts/open", token, {
        method: "POST",
        body: JSON.stringify({ openingCash: Number(openingCash) || 0, openNote: openNote.trim() || null }),
      });
      toast.success("Kasir berhasil dibuka");
      setOpenModal(false);
      setOpenNote("");
      await load();
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleClose(e: React.FormEvent) {
    e.preventDefault();
    if (busyRef.current) return;
    if (!data) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await apiFetch("/finance/shifts/close", token, {
        method: "POST",
        body: JSON.stringify({
          shiftId: data.shift.id,
          actualCash: Number(actualCash) || 0,
          closeNote: closeNote.trim() || null,
        }),
      });
      const diff = Number(res.data.shift.difference ?? 0);
      toast.success(`Kasir ditutup · Selisih: ${rupiah(diff)}`);
      setCloseModal(false);
      setCloseNote("");
      await load();
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (loading) return null;

  const expected = data?.stats.expectedCash ?? 0;
  const actualNum = actualCash === "" ? expected : Number(actualCash) || 0;
  const diff = actualNum - expected;

  return (
    <>
      {data ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
              <LockOpen className="size-4" /> Kasir Buka
            </span>
            <span className="text-muted-foreground">
              Oleh {data.shift.openedBy.name} ({new Date(data.shift.openedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })})
            </span>
            <span>Modal: <b>{rupiah(data.stats.openingCash)}</b></span>
            <span>Kas Laci: <b className="text-amber-700 dark:text-amber-300">{rupiah(expected)}</b></span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              load();
              setActualCash(String(expected));
              setCloseModal(true);
            }}
          >
            <Lock className="size-3.5" /> Tutup Kasir
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs sm:text-sm">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
            <Lock className="size-4 shrink-0" />
            <span>Kasir belum dibuka untuk shift ini. Buka kasir untuk mencatat modal awal &amp; rekonsiliasi laci.</span>
          </div>
          <Button size="sm" onClick={() => setOpenModal(true)}>
            <LockOpen className="size-3.5" /> Buka Kasir
          </Button>
        </div>
      )}

      <Dialog open={openModal} onClose={() => setOpenModal(false)} title="Buka Kasir">
        <form onSubmit={handleOpen} className="space-y-4">
          <Field label="Modal Awal Tunai di Laci (Rp)">
            <MoneyInput value={openingCash} onValueChange={setOpeningCash} />
          </Field>
          <Field label="Catatan (opsional)">
            <Input value={openNote} onChange={(e) => setOpenNote(e.target.value)} placeholder="Mis. Shift pagi..." />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpenModal(false)}>Batal</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Buka Kasir
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={closeModal} onClose={() => setCloseModal(false)} title="Tutup Kasir &amp; Rekonsiliasi" size="lg">
        {data && (
          <form onSubmit={handleClose} className="space-y-4">
            <div className="space-y-1.5 rounded-xl border bg-muted/40 p-3.5 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Modal Awal</span><span>{rupiah(data.stats.openingCash)}</span></div>
              <div className="flex justify-between text-emerald-600"><span>+ Penjualan Tunai</span><span>+ {rupiah(data.stats.cashSales)}</span></div>
              <div className="flex justify-between text-emerald-600"><span>+ Layanan Tunai</span><span>+ {rupiah(data.stats.cashServices)}</span></div>
              <div className="flex justify-between text-emerald-600"><span>+ Kas Masuk Tunai</span><span>+ {rupiah(data.stats.cashManualIn)}</span></div>
              <div className="flex justify-between text-rose-600"><span>- Pembelian / Buyback Tunai</span><span>- {rupiah(data.stats.cashPurchases)}</span></div>
              <div className="flex justify-between text-rose-600"><span>- Kas Keluar Tunai</span><span>- {rupiah(data.stats.cashManualOut)}</span></div>
              <div className="flex justify-between border-t pt-2 font-bold">
                <span>Uang Seharusnya di Laci</span>
                <span className="text-amber-700 dark:text-amber-400">{rupiah(expected)}</span>
              </div>
            </div>

            {data.stats.bankBreakdown.some((b) => b.inAmount > 0 || b.outAmount > 0) && (
              <div className="space-y-1 rounded-xl border p-3 text-xs">
                <p className="font-semibold">Rincian Transaksi Bank (Shift Ini)</p>
                {data.stats.bankBreakdown
                  .filter((b) => b.inAmount > 0 || b.outAmount > 0)
                  .map((b) => (
                    <div key={b.bankId} className="flex justify-between">
                      <span>{b.name} ({b.accountNumber})</span>
                      <span className="font-medium">Masuk {rupiah(b.inAmount)} · Keluar {rupiah(b.outAmount)}</span>
                    </div>
                  ))}
              </div>
            )}

            <Field label="Uang Fisik di Laci Sekarang (Rp)">
              <MoneyInput value={actualCash} onValueChange={setActualCash} />
            </Field>

            <div className="flex justify-between rounded-xl border px-3 py-2 text-sm font-semibold">
              <span>Selisih (Fisik - Seharusnya)</span>
              <span className={diff === 0 ? "text-emerald-600" : diff > 0 ? "text-amber-600" : "text-rose-600"}>
                {diff > 0 ? `+ ${rupiah(diff)}` : rupiah(diff)}
              </span>
            </div>

            <Field label="Catatan Tutup Kasir (opsional)">
              <Input value={closeNote} onChange={(e) => setCloseNote(e.target.value)} placeholder="Keterangan jika ada selisih..." />
            </Field>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCloseModal(false)}>Batal</Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" />} Konfirmasi Tutup Kasir
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}
