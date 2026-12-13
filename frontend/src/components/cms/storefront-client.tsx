"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Gem,
  Loader2,
  LogIn,
  MessageCircle,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { assetUrl, PUBLIC_API_URL } from "@/lib/api";
import { gram, rupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";

export interface PublicBanner {
  id: string;
  title?: string | null;
  subtitle?: string | null;
  image: string;
  linkUrl?: string | null;
}

export interface PublicProduct {
  id: string;
  code: string;
  series: string;
  image?: string | null;
  weight: string | number;
  stock: number;
  itemType: { id: string; name: string };
  purity: { id: string; code: string; sellPrice: string | number; laborPerGram?: string | number };
  branch?: { id: string; name: string } | null;
}

export interface PublicStorefrontData {
  cmsEnabled: boolean;
  cmsTitle: string;
  cmsSubtitle: string;
  store: {
    name: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    sidebarLogo?: string | null;
    loginLogo?: string | null;
  } | null;
  banners: PublicBanner[];
  itemTypes: { id: string; name: string }[];
  products: PublicProduct[];
}

interface CartLine {
  product: PublicProduct;
  qty: number;
}

const calcUnitGold = (p: PublicProduct) => Math.round(Number(p.purity.sellPrice) * Number(p.weight));
const calcUnitLabor = (p: PublicProduct) => Math.round(Number(p.purity.laborPerGram ?? 0) * Number(p.weight));
const calcUnitPrice = (p: PublicProduct) => calcUnitGold(p) + calcUnitLabor(p);

export function StorefrontClient({
  initialData,
  isLoggedIn,
}: {
  initialData: PublicStorefrontData;
  isLoggedIn: boolean;
}) {
  const [slide, setSlide] = useState(0);
  const [q, setQ] = useState("");
  const [typeId, setTypeId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [orderDone, setOrderDone] = useState<{
    orderNo: string;
    estimatedTotal: number;
    waUrl: string;
    ownerPhone: string;
  } | null>(null);

  const banners = initialData.banners;

  useEffect(() => {
    if (banners.length <= 1) return;
    const t = setInterval(() => setSlide((s) => (s + 1) % banners.length), 5000);
    return () => clearInterval(t);
  }, [banners.length]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return initialData.products.filter((p) => {
      if (typeId && p.itemType.id !== typeId) return false;
      if (!term) return true;
      return (
        p.series.toLowerCase().includes(term) ||
        p.code.toLowerCase().includes(term) ||
        p.itemType.name.toLowerCase().includes(term) ||
        p.purity.code.toLowerCase().includes(term)
      );
    });
  }, [initialData.products, q, typeId]);

  const cartCount = useMemo(() => cart.reduce((s, c) => s + c.qty, 0), [cart]);
  const cartWeight = useMemo(() => cart.reduce((s, c) => s + Number(c.product.weight) * c.qty, 0), [cart]);
  const cartGoldTotal = useMemo(() => cart.reduce((s, c) => s + calcUnitGold(c.product) * c.qty, 0), [cart]);
  const cartLaborTotal = useMemo(() => cart.reduce((s, c) => s + calcUnitLabor(c.product) * c.qty, 0), [cart]);
  const cartTotal = cartGoldTotal + cartLaborTotal;

  function addToCart(product: PublicProduct) {
    setCart((prev) => {
      const ex = prev.find((c) => c.product.id === product.id);
      if (ex) {
        if (ex.qty >= product.stock) {
          toast.error(`Stok ${product.series} maksimal ${product.stock}`);
          return prev;
        }
        toast.success(`${product.series} ditambahkan ke keranjang`);
        return prev.map((c) => (c.product.id === product.id ? { ...c, qty: c.qty + 1 } : c));
      }
      toast.success(`${product.series} ditambahkan ke keranjang`);
      return [...prev, { product, qty: 1 }];
    });
  }

  function updateQty(id: string, qty: number) {
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => c.product.id !== id));
      return;
    }
    setCart((prev) =>
      prev.map((c) => (c.product.id === id ? { ...c, qty: Math.min(c.product.stock, qty) } : c))
    );
  }

  async function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!cart.length) return toast.error("Keranjang masih kosong");
    if (!customerName.trim()) return toast.error("Nama wajib diisi");
    if (customerPhone.trim().length < 6) return toast.error("No. WhatsApp/HP wajib diisi");

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch(`${PUBLIC_API_URL}/cms/public/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          note: note.trim() || null,
          items: cart.map((c) => ({ itemId: c.product.id, qty: c.qty })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? "Gagal mengirim pesanan");

      setOrderDone({
        orderNo: json.data.order.orderNo,
        estimatedTotal: Number(json.data.order.estimatedTotal),
        waUrl: json.data.waUrl,
        ownerPhone: json.data.ownerPhone,
      });
      setCart([]);
      setNote("");
      toast.success("Pesanan berhasil dibuat!");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const storeLogo = assetUrl(initialData.store?.sidebarLogo || initialData.store?.loginLogo);

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {storeLogo ? (
              <img src={storeLogo} alt={initialData.store?.name ?? "Logo"} className="size-9 rounded-xl object-contain" />
            ) : (
              <div className="gold-gradient grid size-9 shrink-0 place-items-center rounded-xl">
                <Gem className="size-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate font-semibold leading-tight">{initialData.store?.name ?? initialData.cmsTitle}</p>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">{initialData.store?.address}</p>
            </div>
          </div>

          <div className="hidden max-w-md flex-1 md:block">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari cincin, kalung, kadar 24K..."
                className="pl-9"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setOrderDone(null);
                setCartOpen(true);
              }}
              className="relative"
            >
              <ShoppingCart className="size-4" />
              <span className="hidden sm:inline">Keranjang</span>
              {cartCount > 0 && (
                <span className="gold-gradient ml-1 grid size-5 place-items-center rounded-full text-xs font-bold">
                  {cartCount}
                </span>
              )}
            </Button>
            <Link
              href={isLoggedIn ? "/dashboard" : "/login"}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted sm:text-sm"
            >
              <LogIn className="size-4" />
              <span className="hidden sm:inline">{isLoggedIn ? "Dashboard" : "Staff Login"}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
        {/* Search Mobile */}
        <div className="relative md:hidden">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari perhiasan, kadar, kode..."
            className="pl-9"
          />
        </div>

        {/* Banner Carousel */}
        {banners.length > 0 ? (
          <section className="relative overflow-hidden rounded-3xl border border-border/60 bg-card/60 shadow-sm">
            <div className="relative h-52 w-full overflow-hidden sm:h-72 md:h-[360px]">
              {banners.map((b, idx) => {
                const imgSrc = assetUrl(b.image);
                const active = idx === slide;
                const inner = (
                  <div
                    className={cn(
                      "absolute inset-0 transition-opacity duration-500",
                      active ? "opacity-100" : "pointer-events-none opacity-0"
                    )}
                  >
                    {imgSrc && (
                      <>
                        <img
                          src={imgSrc}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
                        />
                        <img
                          src={imgSrc}
                          alt={b.title ?? "Banner"}
                          className="relative z-10 h-full w-full object-contain"
                        />
                      </>
                    )}
                    {(b.title || b.subtitle) && (
                      <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-5 text-white sm:p-8">
                        {b.title && <h2 className="text-lg font-bold sm:text-2xl">{b.title}</h2>}
                        {b.subtitle && <p className="mt-1 text-xs text-white/85 sm:text-sm">{b.subtitle}</p>}
                      </div>
                    )}
                  </div>
                );
                return b.linkUrl ? (
                  <a key={b.id} href={b.linkUrl} target="_blank" rel="noopener noreferrer">
                    {inner}
                  </a>
                ) : (
                  <div key={b.id}>{inner}</div>
                );
              })}
            </div>

            {banners.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Sebelumnya"
                  onClick={() => setSlide((s) => (s - 1 + banners.length) % banners.length)}
                  className="absolute left-3 top-1/2 z-30 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur hover:bg-black/65"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  aria-label="Berikutnya"
                  onClick={() => setSlide((s) => (s + 1) % banners.length)}
                  className="absolute right-3 top-1/2 z-30 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur hover:bg-black/65"
                >
                  <ChevronRight className="size-5" />
                </button>
                <div className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 gap-1.5">
                  {banners.map((b, i) => (
                    <button
                      key={b.id}
                      type="button"
                      aria-label={`Slide ${i + 1}`}
                      onClick={() => setSlide(i)}
                      className={cn(
                        "h-2 rounded-full transition-all",
                        i === slide ? "w-6 bg-amber-400" : "w-2 bg-white/60"
                      )}
                    />
                  ))}
                </div>
              </>
            )}
          </section>
        ) : (
          <section className="glass rounded-3xl p-6 text-center sm:p-10">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{initialData.cmsTitle}</h1>
            <p className="mt-1 text-sm text-muted-foreground sm:text-base">{initialData.cmsSubtitle}</p>
          </section>
        )}

        {/* Filter Kategori */}
        <section className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setTypeId("")}
            className={cn(
              "shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition",
              !typeId ? "gold-gradient" : "glass text-muted-foreground hover:bg-muted"
            )}
          >
            Semua Produk
          </button>
          {initialData.itemTypes.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTypeId(t.id)}
              className={cn(
                "shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition",
                typeId === t.id ? "gold-gradient" : "glass text-muted-foreground hover:bg-muted"
              )}
            >
              {t.name}
            </button>
          ))}
        </section>

        {/* Grid Produk */}
        {filtered.length === 0 ? (
          <div className="glass rounded-3xl p-12 text-center text-muted-foreground">
            <ShoppingBag className="mx-auto mb-2 size-10 opacity-40" />
            <p>Belum ada produk yang cocok untuk ditampilkan.</p>
          </div>
        ) : (
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filtered.map((p) => {
              const img = assetUrl(p.image);
              const price = calcUnitPrice(p);
              return (
                <div
                  key={p.id}
                  className="glass flex flex-col overflow-hidden rounded-2xl border border-border/60 transition hover:shadow-md"
                >
                  <div className="relative aspect-square bg-muted/40">
                    {img ? (
                      <img src={img} alt={p.series} className="h-full w-full object-cover" />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-amber-500/40">
                        <Gem className="size-12" />
                      </div>
                    )}
                    <span className="gold-gradient absolute left-2.5 top-2.5 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                      {p.purity.code}
                    </span>
                    <span className="absolute right-2.5 top-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white">
                      Stok {p.stock}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                    <div>
                      <p className="text-[11px] text-muted-foreground">
                        {p.itemType.name} • {gram(p.weight)} • Stok {p.stock}
                      </p>
                      <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{p.series}</h3>
                      <p className="mt-1 text-base font-bold text-amber-700 dark:text-amber-400">{rupiah(price)}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {rupiah(p.purity.sellPrice)}/gr
                        {Number(p.purity.laborPerGram ?? 0) > 0 ? ` + ongkos ${rupiah(p.purity.laborPerGram)}/gr` : ""}
                      </p>
                    </div>
                    <Button size="sm" className="w-full" onClick={() => addToCart(p)}>
                      <Plus className="size-4" /> Keranjang
                    </Button>
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-10 border-t border-border/60 py-6 text-center text-xs text-muted-foreground">
        <p className="font-medium text-foreground">{initialData.store?.name ?? "Toko Emas"}</p>
        {initialData.store?.address && <p className="mt-0.5">{initialData.store.address}</p>}
        {initialData.store?.phone && <p className="mt-0.5">Telp / WhatsApp: {initialData.store.phone}</p>}
      </footer>

      {/* Dialog Keranjang & Checkout */}
      <Dialog
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={orderDone ? "Pesanan Berhasil Dibuat" : "Keranjang Belanja"}
        size="md"
      >
        {orderDone ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto size-14 text-emerald-500" />
            <div>
              <p className="text-sm text-muted-foreground">Nomor Pesanan Web Anda</p>
              <p className="text-xl font-bold tracking-wide">{orderDone.orderNo}</p>
              <p className="mt-1 text-sm font-semibold text-amber-700 dark:text-amber-400">
                Estimasi Total: {rupiah(orderDone.estimatedTotal)}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Silakan klik tombol di bawah untuk konfirmasi pesanan langsung ke WhatsApp pemilik toko.
            </p>
            {orderDone.waUrl ? (
              <a
                href={orderDone.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700"
              >
                <MessageCircle className="size-5" /> Hubungi via WhatsApp
              </a>
            ) : (
              <p className="rounded-xl bg-amber-500/15 p-3 text-xs text-amber-700 dark:text-amber-300">
                Nomor WhatsApp pemilik toko belum diatur di Pengaturan Toko. Silakan simpan nomor order{" "}
                <b>{orderDone.orderNo}</b>.
              </p>
            )}
            <Button variant="outline" className="w-full" onClick={() => setCartOpen(false)}>
              Tutup
            </Button>
          </div>
        ) : !cart.length ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Keranjang masih kosong. Pilih perhiasan terlebih dahulu.
          </div>
        ) : (
          <form onSubmit={submitOrder} className="space-y-4">
            <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
              {cart.map(({ product, qty }) => {
                const goldSub = calcUnitGold(product) * qty;
                const laborSub = calcUnitLabor(product) * qty;
                const lineSub = goldSub + laborSub;
                return (
                  <div key={product.id} className="space-y-1.5 rounded-xl border border-border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{product.series}</p>
                        <p className="text-xs text-muted-foreground">
                          {product.code} • {product.purity.code} • {gram(product.weight)} • Stok {product.stock}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button type="button" size="sm" variant="outline" onClick={() => updateQty(product.id, qty - 1)}>
                          <Minus className="size-3.5" />
                        </Button>
                        <span className="w-7 text-center text-sm font-medium">{qty}</span>
                        <Button type="button" size="sm" variant="outline" onClick={() => updateQty(product.id, qty + 1)}>
                          <Plus className="size-3.5" />
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => updateQty(product.id, 0)}>
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-0.5 border-t border-border/60 pt-1.5 text-xs text-muted-foreground">
                      <div className="flex justify-between">
                        <span>
                          Harga ({rupiah(product.purity.sellPrice)}/gr × {gram(product.weight)} × {qty})
                        </span>
                        <span className="font-medium text-foreground">{rupiah(goldSub)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>
                          Ongkos ({rupiah(product.purity.laborPerGram ?? 0)}/gr × {gram(product.weight)} × {qty})
                        </span>
                        <span className="font-medium text-foreground">{rupiah(laborSub)}</span>
                      </div>
                      <div className="flex justify-between font-semibold text-foreground">
                        <span>Subtotal</span>
                        <span>{rupiah(lineSub)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5 rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Total Berat</span>
                <span className="font-medium text-foreground">{gram(cartWeight)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Total Harga Emas</span>
                <span className="font-medium text-foreground">{rupiah(cartGoldTotal)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Total Ongkos</span>
                <span className="font-medium text-foreground">{rupiah(cartLaborTotal)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-border/70 pt-1.5 text-sm font-semibold">
                <span>Estimasi Total</span>
                <span className="text-base text-amber-700 dark:text-amber-400">{rupiah(cartTotal)}</span>
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-3">
              <div>
                <Label>Nama Lengkap *</Label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Contoh: Ibu Sari"
                  required
                />
              </div>
              <div>
                <Label>No. WhatsApp / HP *</Label>
                <Input
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  required
                />
              </div>
              <div>
                <Label>Catatan (opsional)</Label>
                <Textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ukuran jari, ambil di toko / kirim..."
                />
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting && <Loader2 className="size-4 animate-spin" />}
              Buat Pesanan Web
            </Button>
          </form>
        )}
      </Dialog>
    </div>
  );
}
