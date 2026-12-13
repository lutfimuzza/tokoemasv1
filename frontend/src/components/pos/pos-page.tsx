"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PackagePlus, RotateCcw, ShoppingCart, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { SaleMode } from "@/components/pos/sale-mode";
import { BuybackMode } from "@/components/pos/buyback-mode";
import { OtherMode } from "@/components/pos/other-mode";
import { SupplierMode } from "@/components/pos/supplier-mode";
import { ShiftBar } from "@/components/pos/shift-bar";

const MODES = [
  { id: "sale", label: "Penjualan", short: "Jual", icon: ShoppingCart, hint: "Jual barang etalase ke konsumen" },
  { id: "buyback", label: "Buyback", short: "Buyback", icon: RotateCcw, hint: "Beli kembali dengan nota toko" },
  { id: "other", label: "Pembelian Lain", short: "Beli Lain", icon: PackagePlus, hint: "Beli barang tanpa nota toko" },
  { id: "supplier", label: "Supplier", short: "Supplier", icon: Truck, hint: "Pembelian & restok barang dari supplier" },
] as const;

type ModeId = (typeof MODES)[number]["id"];

export function PosPage() {
  const params = useSearchParams();
  const [mode, setMode] = useState<ModeId>("sale");
  const [cashierOpen, setCashierOpen] = useState<boolean | null>(null);

  useEffect(() => {
    const m = params.get("mode") as ModeId | null;
    if (m && MODES.some((x) => x.id === m)) setMode(m);
  }, [params]);

  const current = MODES.find((m) => m.id === mode)!;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Point of Sale</h1>
          <p className="text-sm text-muted-foreground">{current.hint}</p>
        </div>
      </div>
      <ShiftBar onShiftStatusChange={setCashierOpen} />
      {cashierOpen === true ? (
        <>
          <div className="glass grid grid-cols-4 gap-1 rounded-2xl p-1">
            {MODES.map((m) => (
              <button key={m.id} type="button" onClick={() => setMode(m.id)}
                className={cn("flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-1.5 py-2 text-xs font-medium transition-all duration-200 sm:gap-2 sm:px-2.5 sm:text-sm",
                  mode === m.id ? "gold-gradient" : "text-muted-foreground hover:bg-primary/10")}>
                <m.icon className="size-3.5 shrink-0 sm:size-4" />
                <span className="hidden sm:inline">{m.label}</span>
                <span className="sm:hidden">{m.short}</span>
              </button>
            ))}
          </div>
          {mode === "sale" && <SaleMode />}
          {mode === "buyback" && <BuybackMode />}
          {mode === "other" && <OtherMode />}
          {mode === "supplier" && <SupplierMode />}
        </>
      ) : (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-6 text-center text-sm text-amber-800 dark:text-amber-200">
          {cashierOpen === null
            ? "Memeriksa status kasir..."
            : "Transaksi POS terkunci. Buka kasir dan masukkan modal awal untuk mulai bertransaksi."}
        </div>
      )}
    </div>
  );
}
