"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { rupiah } from "@/lib/format";
import { Field, usePosLookups, useToken } from "@/components/pos/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";

interface LedgerRow {
  id: string;
  date: string;
  refNo: string;
  source: "SALE" | "SERVICE" | "PURCHASE" | "MANUAL";
  category: string;
  direction: "MASUK" | "KELUAR";
  entryType?: "MASUK" | "KELUAR" | "PENARIKAN";
  amount: number;
  paymentMethodId: string | null;
  paymentMethodName: string;
  paymentType: "BANK" | "NON_BANK";
  bankId: string | null;
  bankName: string | null;
  partner: string | null;
  operator: string;
  note: string | null;
  isManual: boolean;
}

interface AccountBalances {
  cashBalance: number;
  totalBankBalance: number;
  otherBankBalance: number;
  totalLiquid: number;
  banks: {
    id: string;
    code: string;
    name: string;
    accountNumber: string;
    balance: number;
  }[];
}

const CATEGORIES_IN = [
  "Modal / Setoran Pemilik",
  "Tarik / Setor Bank",
  "Pendapatan Lainnya",
];

const CATEGORIES_OUT = [
  "Gaji Karyawan",
  "Listrik, Air & Internet",
  "Sewa Toko",
  "Perlengkapan & Kemasan",
  "Ongkos Tukang Luar",
  "Lainnya",
];

const CATEGORIES_WITHDRAWAL = [
  "Penarikan Dana / Prive",
  "Setoran ke Pemilik",
  "Tarik / Pindah Dana Bank",
  "Penarikan Lainnya",
];

function jakartaYmd(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export default function ArusKasPage() {
  const token = useToken();
  const { payments, banks } = usePosLookups();

  const [from, setFrom] = useState(() => `${jakartaYmd(0).slice(0, 8)}01`);
  const [to, setTo] = useState(() => jakartaYmd(0));
  const [dir, setDir] = useState("");
  const [source, setSource] = useState("");
  const [payType, setPayType] = useState("");
  const [bankFilter, setBankFilter] = useState("");
  const [q, setQ] = useState("");

  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [summary, setSummary] = useState({ count: 0, totalIn: 0, totalOut: 0, net: 0 });
  const [accountBalances, setAccountBalances] = useState<AccountBalances | null>(null);
  const [loading, setLoading] = useState(true);

  // Modal tambah / edit kas manual
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<LedgerRow | null>(null);
  const [type, setType] = useState<"MASUK" | "KELUAR" | "PENARIKAN">("KELUAR");
  const [category, setCategory] = useState(CATEGORIES_OUT[0]);
  const [amount, setAmount] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [bankId, setBankId] = useState("");
  const [entryDate, setEntryDate] = useState(() => jakartaYmd(0));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        from,
        to,
        type: dir,
        source,
        paymentType: payType,
        bankId: bankFilter,
        q,
      });
      const res = await apiFetch(`/finance/cashflow?${qs}`, token);
      setRows(res.data ?? []);
      setSummary(res.summary ?? { count: 0, totalIn: 0, totalOut: 0, net: 0 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, from, to, dir, source, payType, bankFilter, q]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const loadAccountBalances = useCallback(async () => {
    if (!token) return;
    try {
      const params = new URLSearchParams({ from: to, to });
      const res = await apiFetch(`/finance/summary?${params}`, token);
      setAccountBalances(res.data.accounts);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [token, to]);

  useEffect(() => {
    loadAccountBalances();
  }, [loadAccountBalances]);

  function openCreate(defaultType: "MASUK" | "KELUAR" | "PENARIKAN" = "KELUAR") {
    setEditing(null);
    setType(defaultType);
    setCategory(
      defaultType === "MASUK"
        ? CATEGORIES_IN[0]
        : defaultType === "PENARIKAN"
          ? CATEGORIES_WITHDRAWAL[0]
          : CATEGORIES_OUT[0]
    );
    setAmount("");
    setPaymentMethodId(payments[0]?.id ?? "");
    setBankId("");
    setEntryDate(jakartaYmd(0));
    setNote("");
    setOpen(true);
  }

  function openEdit(r: LedgerRow) {
    setEditing(r);
    setType(r.entryType ?? r.direction);
    setCategory(r.category);
    setAmount(String(r.amount));
    setPaymentMethodId(r.paymentMethodId ?? payments[0]?.id ?? "");
    setBankId(r.bankId ?? "");
    setEntryDate(new Date(new Date(r.date).getTime() + 7 * 3600000).toISOString().slice(0, 10));
    setNote(r.note ?? "");
    setOpen(true);
  }

  const selectedPayment = payments.find((p) => p.id === paymentMethodId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    if (!category.trim()) return toast.error("Kategori wajib diisi");
    if (!(Number(amount) > 0)) return toast.error("Nominal harus > 0");
    if (!paymentMethodId) return toast.error("Pilih metode pembayaran");
    if (selectedPayment?.type === "BANK" && !bankId) return toast.error("Pilih bank");

    const todayYmd = jakartaYmd(0);
    const origYmd = editing ? new Date(new Date(editing.date).getTime() + 7 * 3600000).toISOString().slice(0, 10) : "";
    const dateIso =
      editing && entryDate === origYmd
        ? editing.date
        : entryDate === todayYmd
          ? new Date().toISOString()
          : `${entryDate}T${new Date().toTimeString().slice(0, 8)}+07:00`;

    savingRef.current = true;
    setSaving(true);
    try {
      await apiFetch(editing ? `/finance/entries/${editing.id}` : "/finance/entries", token, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify({
          type,
          category: category.trim(),
          amount: Number(amount),
          paymentMethodId,
          bankId: selectedPayment?.type === "BANK" ? bankId : null,
          date: dateIso,
          note: note.trim() || null,
        }),
      });
      toast.success(editing ? "Catatan kas diperbarui" : "Catatan kas disimpan");
      setOpen(false);
      load();
      loadAccountBalances();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function remove(r: LedgerRow) {
    if (!confirm(`Hapus catatan kas ${r.refNo} (${rupiah(r.amount)})?`)) return;
    try {
      await apiFetch(`/finance/entries/${r.id}`, token, { method: "DELETE" });
      toast.success("Catatan kas dihapus");
      load();
      loadAccountBalances();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Arus Kas (Kas &amp; Bank)</h1>
          <p className="text-sm text-muted-foreground">
            Buku kas gabungan otomatis (Penjualan, Layanan, Pembelian) dan pencatatan operasional manual.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => openCreate("MASUK")}>
            <Plus className="size-4 text-emerald-600" /> Kas Masuk
          </Button>
          <Button variant="outline" onClick={() => openCreate("PENARIKAN")}>
            <Plus className="size-4 text-amber-600" /> Kas Keluar
          </Button>
          <Button onClick={() => openCreate("KELUAR")}>
            <Plus className="size-4" /> Pengeluaran
          </Button>
        </div>
      </div>

      {accountBalances && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Saldo Akun per {to}</h2>
            <span className="text-xs text-muted-foreground">Diperbarui dari mutasi sampai tanggal akhir filter</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(175px,1fr))]">
            <Card className="p-4">
              <p className="text-xs text-muted-foreground">Saldo Tunai</p>
              <p className="mt-1 text-lg font-bold xl:text-xl">{rupiah(accountBalances.cashBalance)}</p>
            </Card>
            {accountBalances.banks.map((bank) => (
              <Card key={bank.id} className="p-4">
                <p className="truncate text-xs text-muted-foreground">{bank.name} · {bank.accountNumber}</p>
                <p className="mt-1 text-lg font-bold xl:text-xl">{rupiah(bank.balance)}</p>
              </Card>
            ))}
            {accountBalances.otherBankBalance !== 0 && (
              <Card className="p-4">
                <p className="text-xs text-muted-foreground">Bank tanpa rekening terpilih</p>
                <p className="mt-1 text-lg font-bold xl:text-xl">{rupiah(accountBalances.otherBankBalance)}</p>
              </Card>
            )}
            <Card className="p-4">
              <p className="text-xs text-muted-foreground">Total Saldo Bank</p>
              <p className="mt-1 text-lg font-bold xl:text-xl">{rupiah(accountBalances.totalBankBalance)}</p>
            </Card>
            <Card className="p-4 ring-1 ring-amber-500/30 sm:col-span-2 lg:col-span-1">
              <p className="text-xs text-muted-foreground">Total Kas &amp; Bank</p>
              <p className="gold-text mt-1 text-lg font-bold xl:text-xl">{rupiah(accountBalances.totalLiquid)}</p>
            </Card>
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Masuk (Terfilter)</p>
          <p className="mt-1 text-xl font-bold text-emerald-600 xl:text-2xl">+ {rupiah(summary.totalIn)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total Keluar (Terfilter)</p>
          <p className="mt-1 text-xl font-bold text-rose-600 xl:text-2xl">- {rupiah(summary.totalOut)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Selisih Bersih ({summary.count} transaksi)</p>
          <p className={`mt-1 text-xl font-bold xl:text-2xl ${summary.net >= 0 ? "text-amber-700 dark:text-amber-400" : "text-rose-600"}`}>
            {rupiah(summary.net)}
          </p>
        </Card>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <div className="relative sm:col-span-2 lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari faktur, kategori, bank, catatan..." className="pl-9" />
        </div>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <Select value={dir} onChange={(e) => setDir(e.target.value)}>
          <option value="">Masuk &amp; Keluar</option>
          <option value="MASUK">Kas Masuk</option>
          <option value="KELUAR">Pengeluaran</option>
          <option value="PENARIKAN">Kas Keluar (Penarikan)</option>
        </Select>
        <Select value={bankFilter} onChange={(e) => setBankFilter(e.target.value)}>
          <option value="">Semua Akun / Bank</option>
          {banks.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </Select>
      </div>

      <div className="flex flex-wrap gap-2">
        <Select value={source} onChange={(e) => setSource(e.target.value)} className="w-44">
          <option value="">Semua Sumber</option>
          <option value="SALE">Penjualan POS</option>
          <option value="SERVICE">Layanan Toko</option>
          <option value="PURCHASE">Pembelian / Buyback</option>
          <option value="MANUAL">Operasional Manual</option>
        </Select>
        <Select value={payType} onChange={(e) => setPayType(e.target.value)} className="w-44">
          <option value="">Tunai &amp; Bank</option>
          <option value="NON_BANK">Tunai (Non-Bank)</option>
          <option value="BANK">Transfer / Bank</option>
        </Select>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Waktu</th>
                <th className="px-4 py-3 font-medium">No. Ref &amp; Kategori</th>
                <th className="px-4 py-3 font-medium">Akun / Bank</th>
                <th className="px-4 py-3 font-medium">Keterangan</th>
                <th className="px-4 py-3 text-right font-medium">Nominal</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">Tidak ada transaksi arus kas.</td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-primary/5">
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                      {new Date(r.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        {r.direction === "MASUK" ? (
                          <ArrowDownLeft className="size-3.5 text-emerald-600" />
                        ) : (
                          <ArrowUpRight className="size-3.5 text-rose-600" />
                        )}
                        <span className="font-semibold">{r.refNo}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span>{r.category}</span>
                        {r.entryType === "PENARIKAN" && (
                          <Badge variant="gold" className="px-1.5 py-0 text-[10px]">Kas Keluar</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={r.paymentType === "BANK" ? "gold" : "muted"}>{r.paymentMethodName}</Badge>
                      {r.bankName && <div className="mt-0.5 text-xs text-muted-foreground">{r.bankName}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">
                      <div>{r.partner ? `${r.partner} · ` : ""}{r.operator}</div>
                      {r.note && <div className="text-foreground/80">{r.note}</div>}
                    </td>
                    <td className={`whitespace-nowrap px-4 py-2.5 text-right font-bold ${r.direction === "MASUK" ? "text-emerald-600" : "text-rose-600"}`}>
                      {r.direction === "MASUK" ? "+ " : "- "}{rupiah(r.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {r.isManual ? (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => openEdit(r)}><Pencil className="size-3.5" /></Button>
                          <Button size="sm" variant="outline" onClick={() => remove(r)}><Trash2 className="size-3.5 text-destructive" /></Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Otomatis</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y lg:hidden">
          {rows.map((r) => (
            <div key={r.id} className="space-y-1.5 p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  {r.refNo} · {r.category}
                  {r.entryType === "PENARIKAN" ? " (Kas Keluar)" : ""}
                </span>
                <span className={`font-bold ${r.direction === "MASUK" ? "text-emerald-600" : "text-rose-600"}`}>
                  {r.direction === "MASUK" ? "+ " : "- "}{rupiah(r.amount)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{new Date(r.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</span>
                <span>{r.paymentMethodName}{r.bankName ? ` · ${r.bankName}` : ""}</span>
              </div>
              {r.note && <p className="text-xs text-muted-foreground">{r.note}</p>}
              {r.isManual && (
                <div className="flex justify-end gap-1 pt-1">
                  <Button size="sm" variant="outline" onClick={() => openEdit(r)}><Pencil className="size-3.5" /></Button>
                  <Button size="sm" variant="outline" onClick={() => remove(r)}><Trash2 className="size-3.5 text-destructive" /></Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Dialog open={open} onClose={() => setOpen(false)} title={editing ? `Edit Catatan ${editing.refNo}` : "Catat Arus Kas Manual"}>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { value: "MASUK", label: "Kas Masuk" },
                { value: "KELUAR", label: "Pengeluaran" },
                { value: "PENARIKAN", label: "Kas Keluar" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  const t = opt.value;
                  setType(t);
                  const allDefaults = [...CATEGORIES_IN, ...CATEGORIES_OUT, ...CATEGORIES_WITHDRAWAL];
                  if (!category || allDefaults.includes(category)) {
                    setCategory(
                      t === "MASUK"
                        ? CATEGORIES_IN[0]
                        : t === "PENARIKAN"
                          ? CATEGORIES_WITHDRAWAL[0]
                          : CATEGORIES_OUT[0]
                    );
                  }
                }}
                className={`rounded-xl py-2 text-sm font-medium transition ${
                  type === opt.value ? "gold-gradient" : "border border-border text-muted-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Field
            label={
              type === "MASUK"
                ? "Kategori Pemasukan *"
                : type === "PENARIKAN"
                  ? "Kategori Penarikan / Kas Keluar *"
                  : "Kategori Pengeluaran *"
            }
          >
            <Input list="finance-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Pilih atau ketik kategori..." />
            <datalist id="finance-categories">
              {(type === "MASUK"
                ? CATEGORIES_IN
                : type === "PENARIKAN"
                  ? CATEGORIES_WITHDRAWAL
                  : CATEGORIES_OUT
              ).map((c) => <option key={c} value={c} />)}
            </datalist>
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nominal (Rp) *">
              <MoneyInput value={amount} onValueChange={setAmount} />
            </Field>
            <Field label="Tanggal *">
              <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Metode Pembayaran *">
              <Select value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)}>
                <option value="">Pilih metode...</option>
                {payments.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            {selectedPayment?.type === "BANK" && (
              <Field label="Rekening Bank *">
                <Select value={bankId} onChange={(e) => setBankId(e.target.value)}>
                  <option value="">Pilih bank...</option>
                  {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
            )}
          </div>

          <Field label="Catatan (opsional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Keterangan transaksi..." />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Simpan
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
