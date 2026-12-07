"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { useToken } from "@/components/pos/shared";
import { ItemThumb } from "@/components/inventory/item-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface CmsProduct {
  id: string;
  code: string;
  series: string;
  image?: string | null;
  weight: string | number;
  stock: number;
  cmsVisible: boolean;
  itemType: { name: string };
  purity: { code: string; sellPrice: string | number };
  branch?: { name: string } | null;
}

export default function CmsProductsPage() {
  const token = useToken();
  const [q, setQ] = useState("");
  const [visible, setVisible] = useState("");
  const [items, setItems] = useState<CmsProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    if (!token) return;
    setLoading(true);
    try {
      const r = await apiFetch(
        `/cms/products?pageSize=50&q=${encodeURIComponent(q)}&visible=${encodeURIComponent(visible)}`,
        token
      );
      setItems(r.data);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [token, q, visible]);

  async function toggle(item: CmsProduct) {
    setBusyId(item.id);
    try {
      const next = !item.cmsVisible;
      await apiFetch(`/cms/products/${item.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ cmsVisible: next }),
      });
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, cmsVisible: next } : x)));
      toast.success(`${item.series} ${next ? "ditampilkan" : "disembunyikan"} di Front Store`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Produk Front Store</h1>
        <p className="text-sm text-muted-foreground">
          Atur produk READY yang tampil di etalase web. Secara default semua produk tampil.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-52">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kode, seri, kadar..." className="pl-9" />
        </div>
        <Select value={visible} onChange={(e) => setVisible(e.target.value)} className="w-44">
          <option value="">Semua Status</option>
          <option value="true">Tampil di Web</option>
          <option value="false">Disembunyikan</option>
        </Select>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border/60 text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-3">Produk</th>
              <th className="p-3">Kadar &amp; Berat</th>
              <th className="p-3">Harga/gr</th>
              <th className="p-3">Stok</th>
              <th className="p-3">Status Web</th>
              <th className="p-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">Tidak ada produk.</td>
              </tr>
            ) : (
              items.map((it) => (
                <tr key={it.id} className="border-b border-border/40 last:border-0">
                  <td className="p-3">
                    <div className="flex items-center gap-2.5">
                      <ItemThumb image={it.image} />
                      <div>
                        <p className="font-medium">{it.series}</p>
                        <p className="text-xs text-muted-foreground">{it.code} • {it.itemType.name}</p>
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    <Badge variant="gold">{it.purity.code}</Badge> <span className="ml-1">{gram(it.weight)}</span>
                  </td>
                  <td className="p-3">{rupiah(it.purity.sellPrice)}</td>
                  <td className="p-3">{it.stock}</td>
                  <td className="p-3">
                    <Badge variant={it.cmsVisible ? "gold" : "muted"}>
                      {it.cmsVisible ? "Tampil" : "Disembunyikan"}
                    </Badge>
                  </td>
                  <td className="p-3 text-right">
                    <Button
                      size="sm"
                      variant={it.cmsVisible ? "outline" : "default"}
                      disabled={busyId === it.id}
                      onClick={() => toggle(it)}
                    >
                      {it.cmsVisible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      {it.cmsVisible ? "Sembunyikan" : "Tampilkan"}
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
