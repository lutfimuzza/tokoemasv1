import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { retryUnique } from "../utils/stock";
import { optStr } from "./crud";

export const financeRouter = Router();

function toJakartaYmd(d: Date) {
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseStart(ymd: string) {
  return new Date(`${ymd}T00:00:00.000+07:00`);
}

function parseEnd(ymd: string) {
  return new Date(`${ymd}T23:59:59.999+07:00`);
}

function parsePeriod(query: Record<string, unknown>) {
  const nowYmd = toJakartaYmd(new Date());
  const firstOfMonth = `${nowYmd.slice(0, 8)}01`;
  const rawFrom = String(query.from ?? "");
  const rawTo = String(query.to ?? "");
  const fromYmd = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : firstOfMonth;
  const toYmd = /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : nowYmd;
  const actualFrom = fromYmd <= toYmd ? fromYmd : toYmd;
  const actualTo = fromYmd <= toYmd ? toYmd : fromYmd;
  return { fromYmd: actualFrom, toYmd: actualTo, fromDate: parseStart(actualFrom), toDate: parseEnd(actualTo) };
}

async function nextFinanceEntryNo(tx: Prisma.TransactionClient) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const prefix = `KAS-${ymd}-`;
  const last = await tx.financeEntry.findFirst({
    where: { entryNo: { startsWith: prefix } },
    orderBy: { entryNo: "desc" },
    select: { entryNo: true },
  });
  const seq = last ? parseInt(last.entryNo.slice(prefix.length), 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

/* ============================== RINGKASAN KEUANGAN & SALDO BANK ============================== */
financeRouter.get(
  "/summary",
  requirePermission("/keuangan/ringkasan", "/keuangan/arus-kas"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const { fromYmd, toYmd, fromDate, toDate } = parsePeriod(req.query);
    const bWhere = branchId ? { branchId } : {};

    const [banks, salesAll, servicesAll, purchasesAll, entriesAll, activeItems] = await Promise.all([
      prisma.bank.findMany({ orderBy: { code: "asc" } }),
      prisma.sale.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: { date: true, total: true, bankId: true, paymentMethod: { select: { type: true } } },
      }),
      prisma.serviceOrder.findMany({
        where: { ...bWhere, status: { not: "BATAL" }, createdAt: { lte: toDate } },
        select: { createdAt: true, fee: true, bankId: true, paymentMethod: { select: { type: true } } },
      }),
      prisma.purchase.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: { date: true, totalPrice: true, purchaseType: { select: { mode: true } } },
      }),
      prisma.financeEntry.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: { date: true, type: true, amount: true, bankId: true, paymentMethod: { select: { type: true } } },
      }),
      prisma.item.findMany({
        where: { ...bWhere, stock: { gt: 0 } },
        select: { totalWeight: true, purity: { select: { sellPrice: true } } },
      }),
    ]);

    // Saldo kumulatif per akun (Kas Tunai + per Bank)
    let cashIn = 0;
    let cashOut = 0;
    const bankStats = new Map<string, { inAmount: number; outAmount: number }>(
      banks.map((b) => [b.id, { inAmount: 0, outAmount: 0 }])
    );
    let otherBankIn = 0;
    let otherBankOut = 0;

    // Ringkasan periode (fromDate .. toDate)
    let salesTotal = 0;
    let salesTunai = 0;
    let salesBank = 0;
    let servicesTotal = 0;
    let servicesTunai = 0;
    let servicesBank = 0;
    let manualInTotal = 0;
    let buybackTotal = 0;
    let supplierTotal = 0;
    let barangLuarTotal = 0;
    let manualOutTotal = 0;
    let withdrawalTotal = 0;

    for (const s of salesAll) {
      const amt = Number(s.total);
      const isBank = s.paymentMethod.type === "BANK";
      if (isBank) {
        if (s.bankId && bankStats.has(s.bankId)) bankStats.get(s.bankId)!.inAmount += amt;
        else otherBankIn += amt;
      } else {
        cashIn += amt;
      }
      if (s.date >= fromDate) {
        salesTotal += amt;
        if (isBank) salesBank += amt;
        else salesTunai += amt;
      }
    }

    for (const sv of servicesAll) {
      const amt = Number(sv.fee);
      const isBank = sv.paymentMethod.type === "BANK";
      if (isBank) {
        if (sv.bankId && bankStats.has(sv.bankId)) bankStats.get(sv.bankId)!.inAmount += amt;
        else otherBankIn += amt;
      } else {
        cashIn += amt;
      }
      if (sv.createdAt >= fromDate) {
        servicesTotal += amt;
        if (isBank) servicesBank += amt;
        else servicesTunai += amt;
      }
    }

    for (const p of purchasesAll) {
      const amt = Number(p.totalPrice);
      cashOut += amt; // Pembelian POS dicatat sebagai pengeluaran kas tunai
      if (p.date >= fromDate) {
        const mode = p.purchaseType.mode;
        if (mode === "BUYBACK") buybackTotal += amt;
        else if (mode === "SUPPLIER") supplierTotal += amt;
        else barangLuarTotal += amt;
      }
    }

    for (const e of entriesAll) {
      const amt = Number(e.amount);
      const isBank = e.paymentMethod.type === "BANK";
      if (e.type === "MASUK") {
        if (isBank) {
          if (e.bankId && bankStats.has(e.bankId)) bankStats.get(e.bankId)!.inAmount += amt;
          else otherBankIn += amt;
        } else {
          cashIn += amt;
        }
        if (e.date >= fromDate) manualInTotal += amt;
      } else {
        if (isBank) {
          if (e.bankId && bankStats.has(e.bankId)) bankStats.get(e.bankId)!.outAmount += amt;
          else otherBankOut += amt;
        } else {
          cashOut += amt;
        }
        if (e.date >= fromDate) {
          if (e.type === "PENARIKAN") withdrawalTotal += amt;
          else manualOutTotal += amt;
        }
      }
    }

    const bankAccounts = banks.map((b) => {
      const st = bankStats.get(b.id)!;
      return {
        id: b.id,
        code: b.code,
        name: b.name,
        accountNumber: b.accountNumber,
        accountHolder: b.accountHolder,
        inAmount: Math.round(st.inAmount),
        outAmount: Math.round(st.outAmount),
        balance: Math.round(st.inAmount - st.outAmount),
      };
    });

    const cashBalance = Math.round(cashIn - cashOut);
    const totalBankBalance =
      bankAccounts.reduce((s, b) => s + b.balance, 0) + Math.round(otherBankIn - otherBankOut);
    const totalLiquid = cashBalance + totalBankBalance;
    const stockAssetValue = Math.round(
      activeItems.reduce((s, it) => s + Number(it.totalWeight) * Number(it.purity.sellPrice), 0)
    );

    const totalIncome = Math.round(salesTotal + servicesTotal + manualInTotal);
    const totalExpense = Math.round(buybackTotal + supplierTotal + barangLuarTotal + manualOutTotal + withdrawalTotal);

    res.json({
      success: true,
      data: {
        period: { from: fromYmd, to: toYmd },
        accounts: {
          cashIn: Math.round(cashIn),
          cashOut: Math.round(cashOut),
          cashBalance,
          totalBankBalance,
          otherBankBalance: Math.round(otherBankIn - otherBankOut),
          banks: bankAccounts,
          totalLiquid,
        },
        periodSummary: {
          salesTotal: Math.round(salesTotal),
          salesTunai: Math.round(salesTunai),
          salesBank: Math.round(salesBank),
          servicesTotal: Math.round(servicesTotal),
          servicesTunai: Math.round(servicesTunai),
          servicesBank: Math.round(servicesBank),
          manualInTotal: Math.round(manualInTotal),
          totalIncome,
          buybackTotal: Math.round(buybackTotal),
          supplierTotal: Math.round(supplierTotal),
          barangLuarTotal: Math.round(barangLuarTotal),
          manualOutTotal: Math.round(manualOutTotal),
          withdrawalTotal: Math.round(withdrawalTotal),
          totalExpense,
          netCashflow: totalIncome - totalExpense,
        },
        assets: {
          stockAssetValue,
          totalWealth: totalLiquid + stockAssetValue,
        },
      },
    });
  })
);

/* ============================== ARUS KAS GABUNGAN ============================== */
financeRouter.get(
  "/cashflow",
  requirePermission("/keuangan/arus-kas", "/keuangan/ringkasan"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const { fromDate, toDate } = parsePeriod(req.query);
    const bWhere = branchId ? { branchId } : {};

    const typeFilter = String(req.query.type ?? "").trim(); // MASUK | KELUAR | PENARIKAN
    const sourceFilter = String(req.query.source ?? "").trim(); // SALE | PURCHASE | SERVICE | MANUAL
    const paymentTypeFilter = String(req.query.paymentType ?? "").trim(); // NON_BANK | BANK
    const bankIdFilter = String(req.query.bankId ?? "").trim();
    const q = String(req.query.q ?? "").trim().toLowerCase();

    const [sales, services, purchases, entries] = await Promise.all([
      sourceFilter && sourceFilter !== "SALE"
        ? []
        : prisma.sale.findMany({
            where: { ...bWhere, date: { gte: fromDate, lte: toDate } },
            include: {
              customer: { select: { name: true } },
              paymentMethod: { select: { id: true, name: true, type: true } },
              bank: { select: { id: true, name: true, accountNumber: true } },
              user: { select: { name: true } },
            },
            orderBy: { date: "desc" },
          }),
      sourceFilter && sourceFilter !== "SERVICE"
        ? []
        : prisma.serviceOrder.findMany({
            where: { ...bWhere, status: { not: "BATAL" }, createdAt: { gte: fromDate, lte: toDate } },
            include: {
              serviceType: { select: { name: true } },
              customer: { select: { name: true } },
              paymentMethod: { select: { id: true, name: true, type: true } },
              bank: { select: { id: true, name: true, accountNumber: true } },
              user: { select: { name: true } },
            },
            orderBy: { createdAt: "desc" },
          }),
      sourceFilter && sourceFilter !== "PURCHASE"
        ? []
        : prisma.purchase.findMany({
            where: { ...bWhere, date: { gte: fromDate, lte: toDate } },
            include: {
              purchaseType: { select: { name: true, mode: true } },
              supplier: { select: { name: true } },
              customer: { select: { name: true } },
              user: { select: { name: true } },
            },
            orderBy: { date: "desc" },
          }),
      sourceFilter && sourceFilter !== "MANUAL"
        ? []
        : prisma.financeEntry.findMany({
            where: { ...bWhere, date: { gte: fromDate, lte: toDate } },
            include: {
              paymentMethod: { select: { id: true, name: true, type: true } },
              bank: { select: { id: true, name: true, accountNumber: true } },
              user: { select: { name: true } },
            },
            orderBy: { date: "desc" },
          }),
    ]);

    type LedgerRow = {
      id: string;
      date: string;
      refNo: string;
      source: "SALE" | "SERVICE" | "PURCHASE" | "MANUAL";
      category: string;
      direction: "MASUK" | "KELUAR";
      entryType: "MASUK" | "KELUAR" | "PENARIKAN";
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
    };

    const rows: LedgerRow[] = [];

    for (const s of sales) {
      rows.push({
        id: `sale_${s.id}`,
        date: s.date.toISOString(),
        refNo: s.invoiceNo,
        source: "SALE",
        category: "Penjualan",
        direction: "MASUK",
        entryType: "MASUK",
        amount: Math.round(Number(s.total)),
        paymentMethodId: s.paymentMethodId,
        paymentMethodName: s.paymentMethod.name,
        paymentType: s.paymentMethod.type,
        bankId: s.bankId,
        bankName: s.bank ? `${s.bank.name} (${s.bank.accountNumber})` : null,
        partner: s.customer?.name ?? "Umum",
        operator: s.user.name,
        note: s.note,
        isManual: false,
      });
    }

    for (const sv of services) {
      rows.push({
        id: `srv_${sv.id}`,
        date: sv.createdAt.toISOString(),
        refNo: sv.serviceNo,
        source: "SERVICE",
        category: `Layanan (${sv.serviceType.name})`,
        direction: "MASUK",
        entryType: "MASUK",
        amount: Math.round(Number(sv.fee)),
        paymentMethodId: sv.paymentMethodId,
        paymentMethodName: sv.paymentMethod.name,
        paymentType: sv.paymentMethod.type,
        bankId: sv.bankId,
        bankName: sv.bank ? `${sv.bank.name} (${sv.bank.accountNumber})` : null,
        partner: sv.customer?.name ?? "Umum",
        operator: sv.user.name,
        note: sv.note,
        isManual: false,
      });
    }

    for (const p of purchases) {
      rows.push({
        id: `pur_${p.id}`,
        date: p.date.toISOString(),
        refNo: p.invoiceNo,
        source: "PURCHASE",
        category: p.purchaseType.name,
        direction: "KELUAR",
        entryType: "KELUAR",
        amount: Math.round(Number(p.totalPrice)),
        paymentMethodId: null,
        paymentMethodName: "Tunai",
        paymentType: "NON_BANK",
        bankId: null,
        bankName: null,
        partner: p.supplier?.name ?? p.customer?.name ?? "Umum",
        operator: p.user.name,
        note: p.note,
        isManual: false,
      });
    }

    for (const e of entries) {
      rows.push({
        id: e.id,
        date: e.date.toISOString(),
        refNo: e.entryNo,
        source: "MANUAL",
        category: e.category,
        direction: e.type === "MASUK" ? "MASUK" : "KELUAR",
        entryType: e.type,
        amount: Math.round(Number(e.amount)),
        paymentMethodId: e.paymentMethodId,
        paymentMethodName: e.paymentMethod.name,
        paymentType: e.paymentMethod.type,
        bankId: e.bankId,
        bankName: e.bank ? `${e.bank.name} (${e.bank.accountNumber})` : null,
        partner: null,
        operator: e.user.name,
        note: e.note,
        isManual: true,
      });
    }

    const filtered = rows
      .filter((r) => {
        if (typeFilter === "MASUK" && r.direction !== "MASUK") return false;
        if (typeFilter === "KELUAR" && r.entryType !== "KELUAR") return false;
        if (typeFilter === "PENARIKAN" && r.entryType !== "PENARIKAN") return false;
        if (paymentTypeFilter && r.paymentType !== paymentTypeFilter) return false;
        if (bankIdFilter && r.bankId !== bankIdFilter) return false;
        if (q) {
          const hay = `${r.refNo} ${r.category} ${r.partner ?? ""} ${r.operator} ${r.note ?? ""} ${r.bankName ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date < b.date ? 1 : -1));

    const totalIn = filtered.filter((r) => r.direction === "MASUK").reduce((s, r) => s + r.amount, 0);
    const totalOut = filtered.filter((r) => r.direction === "KELUAR").reduce((s, r) => s + r.amount, 0);

    res.json({
      success: true,
      data: filtered,
      summary: { count: filtered.length, totalIn, totalOut, net: totalIn - totalOut },
    });
  })
);

/* ============================== INPUT KAS MANUAL (OPERASIONAL) ============================== */
const entryBody = z.object({
  type: z.enum(["MASUK", "KELUAR", "PENARIKAN"]),
  category: z.string().trim().min(1, "Kategori wajib diisi").max(80),
  paymentMethodId: z.string().min(1, "Pilih metode pembayaran"),
  bankId: z.string().optional().nullable().transform((v) => v || null),
  amount: z.coerce.number().positive("Nominal harus > 0"),
  date: z.string().optional(),
  note: optStr(255),
});

financeRouter.post(
  "/entries",
  requirePermission("/keuangan/arus-kas"),
  validate({ body: entryBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof entryBody>;
    const branchId = await getWriteBranchId(req);

    const created = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const pm = await tx.paymentMethod.findUnique({ where: { id: b.paymentMethodId } });
        if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
        if (pm.type === "BANK" && !b.bankId) throw new HttpError(422, "Pilih bank untuk pembayaran ini");

        const entryNo = await nextFinanceEntryNo(tx);
        return tx.financeEntry.create({
          data: {
            entryNo,
            branchId,
            type: b.type,
            category: b.category,
            paymentMethodId: b.paymentMethodId,
            bankId: pm.type === "BANK" ? b.bankId : null,
            amount: b.amount,
            date: b.date ? new Date(b.date) : new Date(),
            note: b.note ?? null,
            userId: req.user!.id,
          },
        });
      })
    );

    res.status(201).json({ success: true, data: created });
  })
);

financeRouter.put(
  "/entries/:id",
  requirePermission("/keuangan/arus-kas"),
  validate({ body: entryBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof entryBody>;
    const pm = await prisma.paymentMethod.findUnique({ where: { id: b.paymentMethodId } });
    if (!pm) throw new HttpError(422, "Metode pembayaran tidak ditemukan");
    if (pm.type === "BANK" && !b.bankId) throw new HttpError(422, "Pilih bank untuk pembayaran ini");

    const updated = await prisma.financeEntry.update({
      where: { id: String(req.params.id) },
      data: {
        type: b.type,
        category: b.category,
        paymentMethodId: b.paymentMethodId,
        bankId: pm.type === "BANK" ? b.bankId : null,
        amount: b.amount,
        ...(b.date ? { date: new Date(b.date) } : {}),
        note: b.note ?? null,
      },
    });
    res.json({ success: true, data: updated });
  })
);

financeRouter.delete(
  "/entries/:id",
  requirePermission("/keuangan/arus-kas"),
  asyncHandler(async (req, res) => {
    await prisma.financeEntry.delete({ where: { id: String(req.params.id) } });
    res.json({ success: true });
  })
);

/* ============================== BUKA / TUTUP KASIR (SHIFT) ============================== */
async function computeShiftStats(shift: { branchId: string | null; openedAt: Date; openingCash: Prisma.Decimal }) {
  const bWhere = shift.branchId ? { branchId: shift.branchId } : {};
  const since = shift.openedAt;

  const [banks, sales, services, purchases, entries] = await Promise.all([
    prisma.bank.findMany({ orderBy: { code: "asc" } }),
    prisma.sale.findMany({
      where: { ...bWhere, date: { gte: since } },
      select: { total: true, bankId: true, paymentMethod: { select: { type: true } } },
    }),
    prisma.serviceOrder.findMany({
      where: { ...bWhere, status: { not: "BATAL" }, createdAt: { gte: since } },
      select: { fee: true, bankId: true, paymentMethod: { select: { type: true } } },
    }),
    prisma.purchase.findMany({
      where: { ...bWhere, date: { gte: since } },
      select: { totalPrice: true },
    }),
    prisma.financeEntry.findMany({
      where: { ...bWhere, date: { gte: since } },
      select: { type: true, amount: true, bankId: true, paymentMethod: { select: { type: true } } },
    }),
  ]);

  let cashSales = 0;
  let cashServices = 0;
  let cashManualIn = 0;
  let cashManualOut = 0;
  const cashPurchases = purchases.reduce((s, p) => s + Number(p.totalPrice), 0);

  const bankMap = new Map<string, { inAmount: number; outAmount: number }>(
    banks.map((b) => [b.id, { inAmount: 0, outAmount: 0 }])
  );
  let nonCashOtherIn = 0;
  let nonCashOtherOut = 0;

  for (const s of sales) {
    const amt = Number(s.total);
    if (s.paymentMethod.type === "BANK") {
      if (s.bankId && bankMap.has(s.bankId)) bankMap.get(s.bankId)!.inAmount += amt;
      else nonCashOtherIn += amt;
    } else {
      cashSales += amt;
    }
  }

  for (const sv of services) {
    const amt = Number(sv.fee);
    if (sv.paymentMethod.type === "BANK") {
      if (sv.bankId && bankMap.has(sv.bankId)) bankMap.get(sv.bankId)!.inAmount += amt;
      else nonCashOtherIn += amt;
    } else {
      cashServices += amt;
    }
  }

  for (const e of entries) {
    const amt = Number(e.amount);
    if (e.paymentMethod.type === "BANK") {
      if (e.type === "MASUK") {
        if (e.bankId && bankMap.has(e.bankId)) bankMap.get(e.bankId)!.inAmount += amt;
        else nonCashOtherIn += amt;
      } else {
        if (e.bankId && bankMap.has(e.bankId)) bankMap.get(e.bankId)!.outAmount += amt;
        else nonCashOtherOut += amt;
      }
    } else {
      if (e.type === "MASUK") cashManualIn += amt;
      else cashManualOut += amt;
    }
  }

  const openingCash = Number(shift.openingCash);
  const expectedCash = Math.round(openingCash + cashSales + cashServices + cashManualIn - cashPurchases - cashManualOut);

  const bankBreakdown = banks.map((b) => {
    const st = bankMap.get(b.id)!;
    return {
      bankId: b.id,
      name: b.name,
      accountNumber: b.accountNumber,
      inAmount: Math.round(st.inAmount),
      outAmount: Math.round(st.outAmount),
      net: Math.round(st.inAmount - st.outAmount),
    };
  });

  return {
    openingCash: Math.round(openingCash),
    cashSales: Math.round(cashSales),
    cashServices: Math.round(cashServices),
    cashManualIn: Math.round(cashManualIn),
    cashPurchases: Math.round(cashPurchases),
    cashManualOut: Math.round(cashManualOut),
    expectedCash,
    bankBreakdown,
    nonCashOtherNet: Math.round(nonCashOtherIn - nonCashOtherOut),
  };
}

financeRouter.get(
  "/shifts/current",
  requirePermission("/pos", "/keuangan/kasir"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const shift = await prisma.cashShift.findFirst({
      where: { status: "OPEN", ...(branchId ? { branchId } : {}) },
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
      },
      orderBy: { openedAt: "desc" },
    });
    if (!shift) return res.json({ success: true, data: null });

    const stats = await computeShiftStats(shift);
    res.json({ success: true, data: { shift, stats } });
  })
);

financeRouter.post(
  "/shifts/open",
  requirePermission("/pos", "/keuangan/kasir"),
  validate({
    body: z.object({
      openingCash: z.coerce.number().min(0, "Modal awal minimal 0"),
      openNote: optStr(255),
    }),
  }),
  asyncHandler(async (req, res) => {
    const branchId = await getWriteBranchId(req);
    const existing = await prisma.cashShift.findFirst({
      where: { status: "OPEN", branchId },
    });
    if (existing) throw new HttpError(409, "Kasir cabang ini masih terbuka. Tutup kasir terlebih dahulu.");

    const created = await prisma.cashShift.create({
      data: {
        branchId,
        openedById: req.user!.id,
        openingCash: req.body.openingCash,
        openNote: req.body.openNote ?? null,
        status: "OPEN",
      },
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
      },
    });
    res.status(201).json({ success: true, data: created });
  })
);

financeRouter.post(
  "/shifts/close",
  requirePermission("/pos", "/keuangan/kasir"),
  validate({
    body: z.object({
      shiftId: z.string().optional(),
      actualCash: z.coerce.number().min(0, "Uang fisik laci minimal 0"),
      closeNote: optStr(255),
    }),
  }),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const shift = req.body.shiftId
      ? await prisma.cashShift.findUnique({ where: { id: String(req.body.shiftId) } })
      : await prisma.cashShift.findFirst({
          where: { status: "OPEN", ...(branchId ? { branchId } : {}) },
          orderBy: { openedAt: "desc" },
        });
    if (!shift || shift.status !== "OPEN") throw new HttpError(404, "Tidak ada shift kasir yang sedang terbuka");

    const stats = await computeShiftStats(shift);
    const actualCash = Math.round(Number(req.body.actualCash));
    const difference = actualCash - stats.expectedCash;

    const closed = await prisma.cashShift.update({
      where: { id: shift.id },
      data: {
        status: "CLOSED",
        closedById: req.user!.id,
        closedAt: new Date(),
        expectedCash: stats.expectedCash,
        actualCash,
        difference,
        closeNote: req.body.closeNote ?? null,
      },
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
    });
    res.json({ success: true, data: { shift: closed, stats } });
  })
);

financeRouter.get(
  "/shifts",
  requirePermission("/keuangan/kasir", "/pos"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const rows = await prisma.cashShift.findMany({
      where: branchId ? { branchId } : {},
      include: {
        branch: { select: { name: true } },
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
      orderBy: { openedAt: "desc" },
      take: 50,
    });
    res.json({ success: true, data: rows });
  })
);
