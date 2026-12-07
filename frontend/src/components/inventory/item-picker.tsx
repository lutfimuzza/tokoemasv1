"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { gram } from "@/lib/format";
import type { Item } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ItemThumb, StatusBadge } from "@/components/inventory/item-bits";

/** Pencarian barang (kode / seri) dengan hasil langsung di bawah input. */
export function ItemPicker({
  value,
  onChange,
  params = "",
}: {
  value: Item | null;
  onChange: (i: Item | null) => void;
  params?: string; // mis. "status=READY&inStock=1"
}) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token || value) return;
    setLoading(true);
    const t = setTimeout(() => {
      apiFetch(`/items?pageSize=8&q=${encodeURIComponent(q)}&${params}`, token)
        .then((r) => setResults(r.data))
        .catch((e) => toast.error((e as Error).message))
        .finally(() => setLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, token, params, value]);

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-white/40 p-2 dark:bg-white/5">
        <ItemThumb image={value.image} />
        <div className="min-w-0 flex-1 text-sm">
          <div className="truncate font-medium">{value.code} · {value.series}</div>
          <div className="truncate text-xs text-muted-foreground">
            {value.itemType.name} · {value.purity.code} · {gram(value.weight)} · stok {value.stock}
          </div>
        </div>
        <StatusBadge status={value.status} />
        <Button type="button" variant="ghost" size="icon" onClick={() => onChange(null)} aria-label="Ganti barang">
          <X />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kode / seri barang..." className="pl-9" />
      </div>
      <div className="max-h-60 overflow-y-auto rounded-xl border bg-white/30 dark:bg-white/5">
        {loading && (
          <div className="grid place-items-center p-4 text-muted-foreground">
            <Loader2 className="animate-spin" />
          </div>
        )}
        {!loading && results.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">Barang tidak ditemukan.</p>}
        {results.map((i) => (
          <button
            key={i.id}
            type="button"
            onClick={() => onChange(i)}
            className={cn("flex w-full items-center gap-3 border-b p-2 text-left transition-colors last:border-0 hover:bg-primary/10")}
          >
            <ItemThumb image={i.image} className="size-10" />
            <div className="min-w-0 flex-1 text-sm">
              <div className="truncate font-medium">{i.code} · {i.series}</div>
              <div className="truncate text-xs text-muted-foreground">
                {i.itemType.name} · {i.purity.code} · {gram(i.weight)} · stok {i.stock}
              </div>
            </div>
            <StatusBadge status={i.status} />
          </button>
        ))}
      </div>
    </div>
  );
}
