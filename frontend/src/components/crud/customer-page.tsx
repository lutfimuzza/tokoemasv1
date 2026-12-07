"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { History, IdCard, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { gram, rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Badge, CrudPage, type CrudConfig } from "@/components/crud/crud-page";
import { ItemThumb } from "@/components/inventory/item-bits";

interface TxEntry {
  kind: "PENJUALAN" | "BUYBACK" | "BARANG_LUAR";
  id: string;
  invoiceNo: string;
  date: string;
  total: string;
  operator: string;
  meta: string;
  items: {
    key: string;
    series: string;
    code: string;
    purity: string;
    weight: string;
    qty: number;
    subtotal: string;
    image?: string | null;
    refInvoice?: string;
  }[];
}

function CustomerHistoryDialog({ customer, onClose }: { customer: any | null; onClose: () => void }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<TxEntry[]>([]);
  const [tab, setTab] = useState<"ALL" | TxEntry["kind"]>("ALL");

  useEffect(() => {
    if (!customer || !token) return;
    setLoading(true);
    setTab("ALL");
    apiFetch(`/customers/${customer.id}/history`, token)
      .then((res) => {
        const sales: TxEntry[] = (res.data.sales ?? []).map((s: any) => ({
          kind: "PENJUALAN",
          id: s.id,
          invoiceNo: s.invoiceNo,
          date: s.date,
          total: s.total,
          operator: s.user?.name ?? "-",
          meta: s.paymentMethod?.name ?? "-",
          items: (s.items ?? []).map((it: any) => ({
            key: it.id,
            series: it.series,
            code: it.itemCode,
            purity: it.purityCode,
            weight: it.weight,
            qty: it.qty,
            subtotal: it.total,
            image: it.image ?? it.item?.image,
          })),
        }));

        const purchases: TxEntry[] = (res.data.purchases ?? []).map((p: any) => ({
          kind: p.purchaseType?.mode === "BUYBACK" ? "BUYBACK" : "BARANG_LUAR",
          id: p.id,
          invoiceNo: p.invoiceNo,
          date: p.date,
          total: p.totalPrice,
          operator: p.user?.name ?? "-",
          meta: p.purchaseType?.name ?? "-",
          items: (p.items ?? []).map((it: any) => ({
            key: it.id,
            series: it.item?.series ?? "-",
            code: it.item?.code ?? "-",
            purity: it.item?.purity?.code ?? "-",
            weight: it.weight,
            qty: it.qty,
            subtotal: it.subtotal,
            image: it.item?.image,
            refInvoice: it.refSaleItem?.sale?.invoiceNo,
          })),
        }));

        const merged = [...sales, ...purchases].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setEntries(merged);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [customer, token]);

  const filtered = tab === "ALL" ? entries : entries.filter((e) => e.kind === tab);
  const kindLabel: Record<TxEntry["kind"], string> = {
    PENJUALAN: "Penjualan",
    BUYBACK: "Buyback",
    BARANG_LUAR: "Pembelian Lain",
  };

  return (
    <Dialog
      open={!!customer}
      onClose={onClose}
      size="xl"
      title={`Riwayat Transaksi · ${customer?.name ?? ""}`}
      description={customer?.memberNo ? `No. Member: ${customer.memberNo}` : customer?.customerType?.name}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-black/5 p-1 text-[11px] dark:bg-white/5 sm:text-xs">
          {([
            ["ALL", "Semua"],
            ["PENJUALAN", "Penjualan"],
            ["BUYBACK", "Buyback"],
            ["BARANG_LUAR", "Beli Lain"],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={cn("whitespace-nowrap rounded-lg px-1.5 py-1.5 font-medium transition-all sm:px-2", tab === k ? "gold-gradient" : "text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid place-items-center p-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>
        ) : filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Belum ada riwayat transaksi.</p>
        ) : (
          <div className="max-h-[60dvh] space-y-2.5 overflow-y-auto pr-1">
            {filtered.map((tx) => (
              <div key={`${tx.kind}-${tx.id}`} className="space-y-2 rounded-xl border bg-white/40 p-3 text-sm dark:bg-white/5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">{tx.invoiceNo}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {new Date(tx.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </div>
                  <Badge tone={tx.kind === "PENJUALAN" ? "green" : tx.kind === "BUYBACK" ? "gold" : "muted"}>
                    {kindLabel[tx.kind]}
                  </Badge>
                </div>

                <div className="space-y-1.5">
                  {tx.items.map((it) => (
                    <div key={it.key} className="flex items-center gap-2.5 text-xs">
                      <ItemThumb image={it.image} className="size-9" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{it.series}</div>
                        <div className="truncate text-muted-foreground">
                          {it.code} · {it.purity} · {gram(it.weight)} × {it.qty}
                          {it.refInvoice ? ` · Ref: ${it.refInvoice}` : ""}
                        </div>
                      </div>
                      <div className="font-medium">{rupiah(it.subtotal)}</div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between border-t pt-2 text-xs">
                  <span className="text-muted-foreground">Operator: {tx.operator} · {tx.meta}</span>
                  <span className="gold-text text-sm font-semibold">{rupiah(tx.total)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function CustomerPage() {
  const [historyOf, setHistoryOf] = useState<any | null>(null);

  const config: CrudConfig = {
    title: "Manajemen Customer",
    description: "Nomor member dibuat otomatis jika jenis pelanggan berstatus member.",
    singular: "Customer",
    endpoint: "/customers",
    searchPlaceholder: "Cari nama, telepon, email, no member...",
    schema: z.object({
      name: z.string().trim().min(1, "Nama wajib diisi"),
      phone: z.string().trim().optional(),
      email: z.string().trim().email("Format email tidak valid").or(z.literal("")).optional(),
      address: z.string().trim().optional(),
      customerTypeId: z.string().min(1, "Pilih jenis pelanggan"),
    }),
    fields: [
      { name: "name", label: "Nama", full: true },
      { name: "phone", label: "Telepon" },
      { name: "email", label: "Email", type: "email" },
      {
        name: "customerTypeId",
        label: "Jenis Pelanggan",
        type: "select",
        full: true,
        optionsFrom: { endpoint: "/master/jenis-konsumen", labelKey: "name" },
      },
      { name: "address", label: "Alamat", type: "textarea" },
    ],
    columns: [
      { key: "name", label: "Nama", render: (r) => <span className="font-medium">{r.name}</span> },
      { key: "phone", label: "Telepon" },
      { key: "customerType", label: "Jenis", render: (r) => <Badge tone={r.customerType?.isMember ? "gold" : "muted"}>{r.customerType?.name}</Badge> },
      { key: "memberNo", label: "No. Member", render: (r) => r.memberNo ?? <span className="text-muted-foreground">-</span> },
    ],
    defaults: { name: "", phone: "", email: "", address: "", customerTypeId: "" },
    rowActions: (row) => (
      <>
        <Button variant="ghost" size="icon" title="Riwayat Transaksi" aria-label="Riwayat Transaksi" onClick={() => setHistoryOf(row)}>
          <History />
        </Button>
        {row.memberNo && (
          <Button asChild variant="ghost" size="icon" title="Kartu Member" aria-label="Kartu member">
            <Link href={`/crm/kartu-member?id=${row.id}`}>
              <IdCard />
            </Link>
          </Button>
        )}
      </>
    ),
  };

  return (
    <>
      <CrudPage config={config} />
      <CustomerHistoryDialog customer={historyOf} onClose={() => setHistoryOf(null)} />
    </>
  );
}
