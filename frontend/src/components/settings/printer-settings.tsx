"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Camera, Gem, Loader2, Printer, Receipt } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { assetUrl, type StoreInfo } from "@/lib/api";
import { rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface PrinterState {
  type: "STANDARD" | "THERMAL";
  paperSize: "A4" | "A5" | "LETTER" | "HALF_LETTER" | "58MM" | "80MM";
  header: string;
  footer: string;
  showLogo: boolean;
  showPurity: boolean;
  showLabor: boolean;
  showDiscount: boolean;
  showItemPhoto: boolean;
  showSignature: boolean;
  customWidthMm: number;
  customHeightMm: number;
  customOffsetX: number;
  customOffsetY: number;
}

const STANDARD_SIZES = [
  { value: "A4", label: "A4 (210 × 297 mm)" },
  { value: "A5", label: "A5 (148 × 210 mm)" },
  { value: "LETTER", label: "Letter (216 × 279 mm)" },
  { value: "HALF_LETTER", label: "Half-Letter (140 × 216 mm)" },
] as const;

const THERMAL_SIZES = [
  { value: "58MM", label: "Thermal 58 mm" },
  { value: "80MM", label: "Thermal 80 mm" },
] as const;

const DEFAULTS: PrinterState = {
  type: "STANDARD",
  paperSize: "A5",
  header: "Terima kasih telah berbelanja perhiasan emas terpercaya.",
  footer: "Barang yang sudah dibeli dapat dijual kembali sesuai ketentuan toko.",
  showLogo: true,
  showPurity: true,
  showLabor: true,
  showDiscount: true,
  showItemPhoto: false,
  showSignature: true,
  customWidthMm: 210,
  customHeightMm: 99,
  customOffsetX: 0,
  customOffsetY: 0,
};

function CustomPreview({ cfg }: { cfg: PrinterState }) {
  return (
    <div className="space-y-2">
      <div
        className="relative mx-auto w-full overflow-hidden rounded-xl border bg-white text-[9px] text-neutral-900 shadow-lg"
        style={{ aspectRatio: `${cfg.customWidthMm} / ${cfg.customHeightMm}` }}
      >
        <div
          className="absolute inset-0"
          style={{
            transform: `translate(${(cfg.customOffsetX / cfg.customWidthMm) * 100}%, ${(cfg.customOffsetY / cfg.customHeightMm) * 100}%)`,
          }}
        >
          {/* Kanan atas: No Transaksi & Kepada Yth */}
          <div className="absolute left-[62%] top-[12%] w-[33%] rounded border border-dashed border-neutral-300 px-1.5 py-0.5 font-semibold">
            PJ-20261206-0001
          </div>
          <div className="absolute left-[62%] top-[23%] w-[33%] rounded border border-dashed border-neutral-300 px-1.5 py-0.5">
            <span className="text-[8px] text-neutral-400">Kepada Yth: </span>
            <b>Ibu Sari</b>
          </div>

          {/* Kiri: Nama Barang & Kode */}
          <div className="absolute left-[6%] top-[42%] h-[28%] w-[26%] rounded border border-dashed border-neutral-300 p-1.5">
            <div className="font-semibold">Anting Coup</div>
            <div className="mt-2 text-[8px] text-neutral-500">Kode: <b className="text-neutral-900">16KAT0001</b></div>
          </div>

          {/* Tengah: Kadar %, Berat Mas, Harga, Jumlah, Keterangan */}
          <div className="absolute left-[34%] top-[40%] w-[9%] rounded border border-dashed border-neutral-300 py-1 text-center font-semibold">
            16K
          </div>
          <div className="absolute left-[34%] top-[58%] w-[9%] rounded border border-dashed border-neutral-300 py-1 text-center font-semibold">
            2.000
          </div>
          <div className="absolute left-[44%] top-[58%] w-[11%] rounded border border-dashed border-neutral-300 py-1 text-center font-semibold">
            1.200.000
          </div>
          <div className="absolute left-[56%] top-[58%] w-[14%] rounded border border-dashed border-neutral-300 px-1 py-1 text-right font-semibold">
            2.420.000
          </div>
          <div className="absolute left-[34%] top-[71%] w-[36%] rounded border border-dashed border-neutral-300 px-1.5 py-0.5 text-[8px]">
            Ongkos: Rp 20.000
          </div>

          {/* Kanan: Jenis / Bentuk Barang (Real Pict) */}
          <div className="absolute left-[72%] top-[41%] grid h-[35%] w-[23%] place-items-center rounded border border-dashed border-neutral-300 bg-neutral-50 text-center text-[8px] text-neutral-500">
            <div>
              <Camera className="mx-auto size-4" />
              Real Pict
            </div>
          </div>
        </div>
      </div>
      <p className="text-center text-[11px] text-muted-foreground">
        Garis putus-putus hanya panduan. Saat dicetak, hanya isi data & foto Real Pict yang tercetak ke kertas template Anda.
      </p>
    </div>
  );
}

function ReceiptPreview({ cfg, store, copy }: { cfg: PrinterState; store: StoreInfo; copy: "KONSUMEN" | "TOKO" }) {
  const logo = assetUrl(store.sidebarLogo);
  const isConsumer = copy === "KONSUMEN";
  const showPhoto = isConsumer && cfg.showItemPhoto;
  const sampleItems = [
    { code: "24KCC0001", series: "Cincin Solitaire", purity: "24K", weight: "3.250 g", pricePerGram: 1500000, labor: 80000, discount: 0, total: 4955000 },
    { code: "22KGL0004", series: "Gelang Rantai", purity: "22K", weight: "5.100 g", pricePerGram: 1400000, labor: 100000, discount: 50000, total: 7190000 },
  ];

  if (cfg.type === "THERMAL") {
    const w = cfg.paperSize === "58MM" ? "max-w-[260px]" : "max-w-[330px]";
    return (
      <div className={cn("mx-auto w-full rounded-xl border bg-white p-4 font-mono text-[11px] text-neutral-900 shadow-lg", w)}>
        <div className="space-y-1 border-b border-dashed border-neutral-400 pb-2 text-center">
          <div className="mx-auto inline-block rounded border border-neutral-500 px-2 py-0.5 text-[9px] font-bold">
            {isConsumer ? "NOTA KONSUMEN" : "NOTA REKAP TOKO"}
          </div>
          {cfg.showLogo && logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={store.name} className="mx-auto mb-1 h-10 object-contain" />
          )}
          <div className="text-sm font-bold uppercase">{store.name}</div>
          {store.address && <div className="text-[10px] text-neutral-600">{store.address}</div>}
          {store.phone && <div className="text-[10px] text-neutral-600">Telp: {store.phone}</div>}
          {isConsumer && cfg.header && <div className="pt-1 italic text-neutral-700">{cfg.header}</div>}
        </div>

        <div className="space-y-0.5 border-b border-dashed border-neutral-400 py-2">
          <div className="flex justify-between"><span>Faktur:</span><span>PJ-20261202-0001</span></div>
          <div className="flex justify-between"><span>Tanggal:</span><span>02/12/2026 14:15</span></div>
          <div className="flex justify-between"><span>Kasir:</span><span>Super Admin</span></div>
          <div className="flex justify-between"><span>Pembeli:</span><span>Ibu Sari (VIP)</span></div>
        </div>

        <div className="space-y-2 border-b border-dashed border-neutral-400 py-2">
          {sampleItems.map((it) => (
            <div key={it.code} className="flex gap-2">
              {showPhoto && (
                <div className="grid size-8 shrink-0 place-items-center rounded border border-neutral-300 bg-neutral-100">
                  <Gem className="size-4 text-neutral-500" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{it.series}</div>
                <div className="text-[10px] text-neutral-600">
                  {it.code} · {it.weight}{cfg.showPurity ? ` · ${it.purity}` : ""}
                </div>
                <div className="text-[10px] text-neutral-600">Harga/g: {rupiah(it.pricePerGram)}</div>
                {cfg.showLabor && it.labor > 0 && <div className="text-[10px] text-neutral-600">Ongkos: {rupiah(it.labor)}</div>}
                {cfg.showDiscount && it.discount > 0 && <div className="text-[10px] text-neutral-600">Diskon: -{rupiah(it.discount)}</div>}
                <div className="text-right font-semibold">{rupiah(it.total)}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1 py-2">
          <div className="flex justify-between text-[10px] text-neutral-600">
            <span>Subtotal</span>
            <span>{rupiah(12445000)}</span>
          </div>
          {cfg.showDiscount && (
            <div className="flex justify-between text-[10px] text-neutral-600">
              <span>Diskon</span>
              <span>-{rupiah(50000)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs font-bold">
            <span>TOTAL</span>
            <span>{rupiah(12145000)}</span>
          </div>
          <div className="flex justify-between text-[10px] text-neutral-600">
            <span>Dibayar</span>
            <span>{rupiah(12200000)}</span>
          </div>
          <div className="flex justify-between text-[10px] text-neutral-600">
            <span>Kembalian</span>
            <span>{rupiah(55000)}</span>
          </div>
          <div className="flex justify-between text-[10px] text-neutral-600">
            <span>Metode</span>
            <span>Transfer BCA</span>
          </div>
        </div>

        {isConsumer && (
          <div className="border-t border-dashed border-neutral-400 py-2 text-center">
            <div className="mb-1.5 text-[9px] font-bold">FOTO BARANG (REAL PICT)</div>
            <div className="mx-auto grid h-20 w-28 place-items-center rounded border border-neutral-300 bg-neutral-100 text-[9px] text-neutral-500">
              <Camera className="size-5" />
            </div>
          </div>
        )}

        {cfg.showSignature && (
          <div className="mt-2 grid grid-cols-2 gap-2 border-t border-dashed border-neutral-400 pt-2 text-center text-[10px]">
            <div>Kasir<div className="mt-6 border-t border-neutral-400" /></div>
            <div>Pembeli<div className="mt-6 border-t border-neutral-400" /></div>
          </div>
        )}
        {isConsumer && cfg.footer && <div className="mt-2 border-t border-dashed border-neutral-400 pt-2 text-center text-[10px] text-neutral-600">{cfg.footer}</div>}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full rounded-xl border bg-white p-5 text-xs text-neutral-900 shadow-lg">
      <div className="flex items-start justify-between gap-4 border-b border-neutral-300 pb-3">
        <div className="flex items-center gap-3">
          {cfg.showLogo && logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={store.name} className="h-12 object-contain" />
          )}
          <div>
            <div className="text-base font-bold text-amber-800">{store.name}</div>
            {store.address && <div className="text-[11px] text-neutral-600">{store.address}</div>}
            {store.phone && <div className="text-[11px] text-neutral-600">Telp: {store.phone}</div>}
          </div>
        </div>
        <div className="text-right">
          <div className="inline-block rounded border border-neutral-400 px-1.5 py-0.5 text-[9px] font-bold">
            {isConsumer ? "NOTA KONSUMEN" : "NOTA REKAP TOKO"}
          </div>
          <div className="mt-0.5 text-[11px] font-semibold">PJ-20261202-0001</div>
          <div className="text-[10px] text-neutral-500">Kertas: {cfg.paperSize}</div>
        </div>
      </div>

      {isConsumer && cfg.header && <p className="mt-2 rounded bg-amber-50 px-2.5 py-1.5 text-[11px] italic text-amber-900">{cfg.header}</p>}

      <div className="my-3 grid grid-cols-2 gap-2 text-[11px]">
        <div><span className="text-neutral-500">Konsumen: </span><b>Ibu Sari (MBR-000001)</b></div>
        <div className="text-right"><span className="text-neutral-500">Tanggal: </span>02 Des 2026</div>
        <div><span className="text-neutral-500">Operator: </span>Super Admin</div>
        <div className="text-right"><span className="text-neutral-500">Pembayaran: </span>Transfer BCA</div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[10px]">
          <thead>
            <tr className="border-y border-neutral-300 bg-neutral-100 text-left">
              {showPhoto && <th className="p-1">Foto</th>}
              <th className="p-1">Barang</th>
              {cfg.showPurity && <th className="p-1">Kadar</th>}
              <th className="p-1 text-right">Berat</th>
              <th className="p-1 text-right">Harga/g</th>
              {cfg.showLabor && <th className="p-1 text-right">Ongkos</th>}
              {cfg.showDiscount && <th className="p-1 text-right">Diskon</th>}
              <th className="p-1 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {sampleItems.map((it) => (
              <tr key={it.code} className="border-b border-neutral-200">
                {showPhoto && (
                  <td className="p-1">
                    <div className="grid size-6 place-items-center rounded border bg-neutral-50">
                      <Gem className="size-3 text-neutral-500" />
                    </div>
                  </td>
                )}
                <td className="p-1">
                  <div className="font-medium leading-tight">{it.series}</div>
                  <div className="text-[9px] text-neutral-500">{it.code}</div>
                </td>
                {cfg.showPurity && <td className="whitespace-nowrap p-1">{it.purity}</td>}
                <td className="whitespace-nowrap p-1 text-right">{it.weight}</td>
                <td className="whitespace-nowrap p-1 text-right">{rupiah(it.pricePerGram)}</td>
                {cfg.showLabor && <td className="whitespace-nowrap p-1 text-right">{rupiah(it.labor)}</td>}
                {cfg.showDiscount && <td className="whitespace-nowrap p-1 text-right">{rupiah(it.discount)}</td>}
                <td className="whitespace-nowrap p-1 text-right font-medium">{rupiah(it.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex justify-end">
        <div className="w-48 space-y-1 text-right">
          <div className="flex justify-between text-neutral-600"><span>Subtotal</span><span>{rupiah(12195000)}</span></div>
          {cfg.showDiscount && <div className="flex justify-between text-neutral-600"><span>Diskon</span><span>-{rupiah(50000)}</span></div>}
          <div className="flex justify-between border-t border-neutral-300 pt-1 text-sm font-bold"><span>Total</span><span>{rupiah(12145000)}</span></div>
          <div className="flex justify-between text-[10px] text-neutral-600"><span>Dibayar</span><span>{rupiah(12200000)}</span></div>
          <div className="flex justify-between text-[10px] text-neutral-600"><span>Kembalian</span><span>{rupiah(55000)}</span></div>
        </div>
      </div>

      {isConsumer && (
        <div className="mt-3 border-t border-dashed border-neutral-300 pt-2.5 text-center">
          <div className="mb-2 text-[10px] font-bold">Foto Barang (Real Pict)</div>
          <div className="flex justify-center gap-3">
            <div className="w-32 text-center text-[9px] text-neutral-500">
              <div className="mb-1 grid h-24 place-items-center rounded-md border bg-neutral-50"><Camera className="size-5" /></div>
              Real Pict 1
            </div>
          </div>
        </div>
      )}

      {cfg.showSignature && (
        <div className="mt-5 grid grid-cols-2 gap-8 text-center text-[11px]">
          <div>Hormat Kami,<div className="mt-10 border-t border-neutral-400 pt-1">Kasir</div></div>
          <div>Penerima,<div className="mt-10 border-t border-neutral-400 pt-1">Konsumen</div></div>
        </div>
      )}
      {isConsumer && cfg.footer && <p className="mt-4 border-t border-neutral-200 pt-2 text-center text-[10px] text-neutral-500">{cfg.footer}</p>}
    </div>
  );
}

export function PrinterSettingsPage({ store }: { store: StoreInfo }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const [cfg, setCfg] = useState<PrinterState>(DEFAULTS);
  const [previewCopy, setPreviewCopy] = useState<"KONSUMEN" | "TOKO" | "CUSTOM">("KONSUMEN");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!token) return;
    apiFetch("/settings/printer", token)
      .then((res) => {
        if (res.data) {
          setCfg({
            type: res.data.type,
            paperSize: res.data.paperSize,
            header: res.data.header ?? "",
            footer: res.data.footer ?? "",
            showLogo: res.data.showLogo,
            showPurity: res.data.showPurity,
            showLabor: res.data.showLabor ?? true,
            showDiscount: res.data.showDiscount ?? true,
            showItemPhoto: res.data.showItemPhoto,
            showSignature: res.data.showSignature,
            customWidthMm: res.data.customWidthMm ?? 210,
            customHeightMm: res.data.customHeightMm ?? 99,
            customOffsetX: res.data.customOffsetX ?? 0,
            customOffsetY: res.data.customOffsetY ?? 0,
          });
        }
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [token]);

  function switchType(type: "STANDARD" | "THERMAL") {
    setCfg((s) => ({
      ...s,
      type,
      paperSize: type === "STANDARD" ? "A5" : "80MM",
    }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/settings/printer", token, { method: "PUT", body: JSON.stringify(cfg) });
      toast.success("Pengaturan printer disimpan");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const sizeOptions = cfg.type === "STANDARD" ? STANDARD_SIZES : THERMAL_SIZES;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pengaturan Printer & Nota</h1>
        <p className="text-sm text-muted-foreground">Mendukung printer biasa (A4/A5/Letter) dan printer thermal (58mm/80mm) dengan live preview.</p>
      </div>

      {loading ? (
        <Card className="grid place-items-center p-12 text-muted-foreground"><Loader2 className="animate-spin" /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_500px]">
          <form onSubmit={save} className="space-y-4">
            <Card>
              <CardHeader><CardTitle>Jenis & Ukuran Kertas</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => switchType("STANDARD")}
                    className={cn("flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition-all", cfg.type === "STANDARD" ? "gold-gradient border-transparent" : "hover:bg-primary/10")}
                  >
                    <Printer className="size-4" /> Printer Biasa
                  </button>
                  <button
                    type="button"
                    onClick={() => switchType("THERMAL")}
                    className={cn("flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition-all", cfg.type === "THERMAL" ? "gold-gradient border-transparent" : "hover:bg-primary/10")}
                  >
                    <Receipt className="size-4" /> Printer Thermal
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="paperSize">Ukuran Kertas</Label>
                  <Select id="paperSize" value={cfg.paperSize} onChange={(e) => setCfg((s) => ({ ...s, paperSize: e.target.value as PrinterState["paperSize"] }))}>
                    {sizeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Elemen & Teks Nota</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-2 sm:grid-cols-2">
                  {([
                    ["showLogo", "Tampilkan Logo Toko"],
                    ["showPurity", "Tampilkan Info Kadar"],
                    ["showLabor", "Tampilkan Ongkos"],
                    ["showDiscount", "Tampilkan Diskon"],
                    ["showItemPhoto", "Tampilkan Foto Data Barang (Nota Konsumen)"],
                    ["showSignature", "Tampilkan Kolom Tanda Tangan"],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/60 bg-white/40 p-3 text-sm dark:border-white/10 dark:bg-white/5">
                      <input
                        type="checkbox"
                        className="size-4 accent-[#d4a62a]"
                        checked={cfg[key]}
                        onChange={(e) => setCfg((s) => ({ ...s, [key]: e.target.checked }))}
                      />
                      {label}
                    </label>
                  ))}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="header">Header Nota</Label>
                  <Textarea id="header" value={cfg.header} onChange={(e) => setCfg((s) => ({ ...s, header: e.target.value }))} placeholder="Ucapan selamat datang atau catatan atas..." />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="footer">Footer Nota</Label>
                  <Textarea id="footer" value={cfg.footer} onChange={(e) => setCfg((s) => ({ ...s, footer: e.target.value }))} placeholder="Syarat & ketentuan buyback..." />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Kalibrasi Nota Custom (Kertas Template)</CardTitle></CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cw">Lebar Kertas (mm)</Label>
                  <Input id="cw" type="number" min={50} max={400} value={cfg.customWidthMm} onChange={(e) => setCfg((s) => ({ ...s, customWidthMm: Number(e.target.value) || 210 }))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ch">Tinggi Kertas (mm)</Label>
                  <Input id="ch" type="number" min={40} max={400} value={cfg.customHeightMm} onChange={(e) => setCfg((s) => ({ ...s, customHeightMm: Number(e.target.value) || 99 }))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cox">Geser Kiri/Kanan (mm)</Label>
                  <Input id="cox" type="number" min={-50} max={50} value={cfg.customOffsetX} onChange={(e) => setCfg((s) => ({ ...s, customOffsetX: Number(e.target.value) || 0 }))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="coy">Geser Atas/Bawah (mm)</Label>
                  <Input id="coy" type="number" min={-50} max={50} value={cfg.customOffsetY} onChange={(e) => setCfg((s) => ({ ...s, customOffsetY: Number(e.target.value) || 0 }))} />
                </div>
              </CardContent>
            </Card>

            <div className="flex justify-end">
              <Button type="submit" size="lg" disabled={saving} className="w-full sm:w-auto">
                {saving && <Loader2 className="animate-spin" />}
                Simpan Pengaturan
              </Button>
            </div>
          </form>

          <Card className="h-fit space-y-3 p-4 lg:sticky lg:top-24">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Live Preview (2 Rangkap)</span>
              <span className="text-xs text-muted-foreground">{cfg.type === "STANDARD" ? "Biasa" : "Thermal"} · {cfg.paperSize}</span>
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/5 p-1 dark:bg-white/5">
              <button
                type="button"
                onClick={() => setPreviewCopy("KONSUMEN")}
                className={cn("rounded-lg px-2 py-1.5 text-xs font-medium transition-all", previewCopy === "KONSUMEN" ? "gold-gradient" : "text-muted-foreground")}
              >
                Nota Konsumen
              </button>
              <button
                type="button"
                onClick={() => setPreviewCopy("TOKO")}
                className={cn("rounded-lg px-2 py-1.5 text-xs font-medium transition-all", previewCopy === "TOKO" ? "gold-gradient" : "text-muted-foreground")}
              >
                Rekap Toko
              </button>
              <button
                type="button"
                onClick={() => setPreviewCopy("CUSTOM")}
                className={cn("rounded-lg px-2 py-1.5 text-xs font-medium transition-all", previewCopy === "CUSTOM" ? "gold-gradient" : "text-muted-foreground")}
              >
                Nota Custom
              </button>
            </div>
            <div className="rounded-2xl bg-black/5 p-3 dark:bg-black/30">
              {previewCopy === "CUSTOM" ? (
                <CustomPreview cfg={cfg} />
              ) : (
                <ReceiptPreview cfg={cfg} store={store} copy={previewCopy} />
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
