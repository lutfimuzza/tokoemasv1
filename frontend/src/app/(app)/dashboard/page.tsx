import Link from "next/link";
import { cookies } from "next/headers";
import { Gem, Receipt, RotateCcw, ShoppingCart, Users } from "lucide-react";
import { auth } from "@/auth";
import { API_URL, getStore } from "@/lib/api";
import { gram, rupiah } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const [session, store, jar] = await Promise.all([auth(), getStore(), cookies()]);
  const branchId = jar.get("tokoemas_branch_id")?.value;
  let stats: any = null;
  try {
    const res = await fetch(`${API_URL}/reports/dashboard`, {
      headers: {
        Authorization: `Bearer ${session!.accessToken}`,
        ...(branchId && branchId !== "ALL" ? { "X-Branch-Id": branchId } : {}),
      },
      cache: "no-store",
    });
    if (res.ok) stats = (await res.json()).data;
  } catch {}

  const cards = [
    { label: "Penjualan Hari Ini", value: rupiah(stats?.salesTodayTotal), sub: `${stats?.salesTodayCount ?? 0} faktur`, icon: Receipt },
    { label: "Pembelian / Buyback Hari Ini", value: rupiah(stats?.purchasesTodayTotal), sub: `${stats?.purchasesTodayCount ?? 0} faktur`, icon: RotateCcw },
    { label: "Stok Etalase (READY)", value: `${stats?.readyStock ?? 0} pcs`, sub: gram(stats?.readyWeight), icon: Gem },
    { label: "Total Customer", value: String(stats?.customerCount ?? 0), sub: `${stats?.memberCount ?? 0} member`, icon: Users },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Selamat datang, {session?.user.name}</h1>
          <p className="text-sm text-muted-foreground">{store.name}</p>
        </div>
        <Button asChild>
          <Link href="/pos"><ShoppingCart /> Buka Kasir (POS)</Link>
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.label} className="p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{c.label}</div>
              <c.icon className="size-4 text-primary" />
            </div>
            <div className="gold-text mt-2 text-2xl font-semibold">{c.value}</div>
            <div className="mt-1 text-xs text-muted-foreground">{c.sub}</div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Penjualan Terbaru</CardTitle>
          <Button asChild variant="outline" size="sm">
            <Link href="/penjualan/daftar">Lihat Semua</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {!stats?.recentSales?.length ? (
            <p className="text-sm text-muted-foreground">Belum ada transaksi penjualan.</p>
          ) : (
            <div className="divide-y text-sm">
              {stats.recentSales.map((s: any) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="font-medium">{s.invoiceNo}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.customer?.name ?? "Umum"} · {s.paymentMethod?.name}
                    </div>
                  </div>
                  <div className="font-semibold">{rupiah(s.total)}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
