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

    const [banks, salesAll, servicesAll, purchasesAll, entriesAll, cashShifts, activeItems] = await Promise.all([
      prisma.bank.findMany({ orderBy: { code: "asc" } }),
      prisma.sale.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: { branchId: true, date: true, total: true, bankId: true, paymentMethod: { select: { type: true } } },
      }),
      prisma.serviceOrder.findMany({
        where: { ...bWhere, status: { not: "BATAL" }, createdAt: { lte: toDate } },
        select: { branchId: true, createdAt: true, fee: true, bankId: true, paymentMethod: { select: { type: true } } },
      }),
      prisma.purchase.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: { branchId: true, date: true, totalPrice: true, purchaseType: { select: { mode: true } } },
      }),
      prisma.financeEntry.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        select: { branchId: true, date: true, type: true, amount: true, bankId: true, paymentMethod: { select: { type: true } } },
      }),
      prisma.cashShift.findMany({
        where: { ...bWhere, openedAt: { lte: toDate } },
        orderBy: { openedAt: "asc" },
        select: { branchId: true, openedAt: true, openingCash: true },
      }),
      prisma.item.findMany({
        where: { ...bWhere, stock: { gt: 0 } },
        select: {
          stock: true,
          totalWeight: true,
          itemType: { select: { id: true, code: true, name: true } },
          purity: { select: { sellPrice: true } },
        },
      }),
    ]);

    // Saldo kumulatif per akun (Kas Tunai + per Bank)
    let cashIn = 0;
    let cashOut = 0;
    const cashLedgerEvents: { branchId: string | null; date: Date; delta: number; openingCash?: number }[] = [];
    let stockWeightTotal = 0;
    let stockValueTotal = 0;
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
        cashLedgerEvents.push({ branchId: s.branchId, date: s.date, delta: amt });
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
        cashLedgerEvents.push({ branchId: sv.branchId, date: sv.createdAt, delta: amt });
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
      cashLedgerEvents.push({ branchId: p.branchId, date: p.date, delta: -amt });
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
          cashLedgerEvents.push({ branchId: e.branchId, date: e.date, delta: amt });
        }
        if (e.date >= fromDate) manualInTotal += amt;
      } else {
        if (isBank) {
          if (e.bankId && bankStats.has(e.bankId)) bankStats.get(e.bankId)!.outAmount += amt;
          else otherBankOut += amt;
        } else {
          cashOut += amt;
          cashLedgerEvents.push({ branchId: e.branchId, date: e.date, delta: -amt });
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

    cashLedgerEvents.push(
      ...cashShifts.map((shift) => ({
        branchId: shift.branchId,
        date: shift.openedAt,
        delta: 0,
        openingCash: Number(shift.openingCash),
      }))
    );
    cashLedgerEvents.sort((a, b) =>
      a.date.getTime() - b.date.getTime() ||
      Number(b.openingCash !== undefined) - Number(a.openingCash !== undefined)
    );
    const firstShiftByBranch = new Map<string, (typeof cashShifts)[number]>();
    for (const shift of cashShifts) {
      const key = shift.branchId ?? "__unassigned";
      if (!firstShiftByBranch.has(key)) firstShiftByBranch.set(key, shift);
    }
    const cashByBranch = new Map<string, number>();
    for (const event of cashLedgerEvents) {
      const key = event.branchId ?? "__unassigned";
      const firstShift = firstShiftByBranch.get(key);
      if (firstShift && event.date < firstShift.openedAt) continue;
      if (event.openingCash !== undefined) cashByBranch.set(key, event.openingCash);
      else cashByBranch.set(key, (cashByBranch.get(key) ?? 0) + event.delta);
    }
    const cashBalance = Math.round([...cashByBranch.values()].reduce((sum, amount) => sum + amount, 0));
    const totalBankBalance =
      bankAccounts.reduce((s, b) => s + b.balance, 0) + Math.round(otherBankIn - otherBankOut);
    const totalLiquid = cashBalance + totalBankBalance;
    const stockByTypeMap = new Map<string, {
      itemTypeId: string;
      code: string;
      name: string;
      quantity: number;
      itemCount: number;
      weight: number;
      value: number;
    }>();
    for (const item of activeItems) {
      const weight = Number(item.totalWeight);
      const value = weight * Number(item.purity.sellPrice);
      stockWeightTotal += weight;
      stockValueTotal += value;
      const type = stockByTypeMap.get(item.itemType.id) ?? {
        itemTypeId: item.itemType.id,
        code: item.itemType.code,
        name: item.itemType.name,
        quantity: 0,
        itemCount: 0,
        weight: 0,
        value: 0,
      };
      type.quantity += item.stock;
      type.itemCount += 1;
      type.weight += weight;
      type.value += value;
      stockByTypeMap.set(item.itemType.id, type);
    }
    const stockByType = [...stockByTypeMap.values()]
      .map((type) => ({
        ...type,
        weight: Number(type.weight.toFixed(3)),
        value: Math.round(type.value),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
    const stockWeight = Number(stockWeightTotal.toFixed(3));
    const stockAssetValue = Math.round(stockValueTotal);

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
          stockWeight,
          stockByType,
          totalWealth: totalLiquid + stockAssetValue,
        },
      },
    });
  })
);

/* ============================== HISTORI KEUANGAN HARIAN ============================== */
financeRouter.get(
  "/daily-history",
  requirePermission("/keuangan/histori", "/keuangan/ringkasan"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const { fromYmd, toYmd, toDate } = parsePeriod(req.query);
    const bWhere = branchId ? { branchId } : {};

    const [shifts, sales, services, purchases, entries] = await Promise.all([
      prisma.cashShift.findMany({
        where: { ...bWhere, openedAt: { lte: toDate } },
        orderBy: { openedAt: "asc" },
        select: { id: true, branchId: true, openedAt: true, openingCash: true, openNote: true, openedBy: { select: { name: true } } },
      }),
      prisma.sale.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        include: {
          customer: { select: { name: true } },
          paymentMethod: { select: { name: true, type: true } },
          bank: { select: { name: true, accountNumber: true } },
          user: { select: { name: true } },
        },
      }),
      prisma.serviceOrder.findMany({
        where: { ...bWhere, status: { not: "BATAL" }, createdAt: { lte: toDate } },
        include: {
          serviceType: { select: { name: true } },
          customer: { select: { name: true } },
          paymentMethod: { select: { name: true, type: true } },
          bank: { select: { name: true, accountNumber: true } },
          user: { select: { name: true } },
        },
      }),
      prisma.purchase.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        include: {
          purchaseType: { select: { name: true } },
          supplier: { select: { name: true } },
          customer: { select: { name: true } },
          user: { select: { name: true } },
        },
      }),
      prisma.financeEntry.findMany({
        where: { ...bWhere, date: { lte: toDate } },
        include: {
          paymentMethod: { select: { name: true, type: true } },
          bank: { select: { name: true, accountNumber: true } },
          user: { select: { name: true } },
        },
      }),
    ]);

    const firstShiftByBranch = new Map<string, (typeof shifts)[number]>();
    for (const shift of shifts) {
      const key = shift.branchId ?? "__unassigned";
      if (!firstShiftByBranch.has(key)) firstShiftByBranch.set(key, shift);
    }

    type HistoryDetail = {
      id: string;
      time: string;
      reference: string;
      source: "SALE" | "PURCHASE" | "SERVICE" | "MANUAL" | "SHIFT";
      category: string;
      direction: "MASUK" | "KELUAR";
      amount: number;
      paymentMethod: string;
      bank: string | null;
      partner: string | null;
      operator: string;
      note: string | null;
    };
    type HistoryEvent = {
      branchId: string | null;
      date: Date;
      cashDelta: number;
      detail: HistoryDetail;
      category:
        | "SALE"
        | "PURCHASE"
        | "SERVICE"
        | "CASH_IN"
        | "CASH_OUT"
        | "WITHDRAWAL"
        | "OPENING_CASH"
        | "BANK_IN"
        | "BANK_OUT";
      amount: number;
    };
    type DayBucket = {
      sales: number;
      purchases: number;
      services: number;
      openingModal: number;
      cashIn: number;
      cashOut: number;
      cashWithdrawal: number;
      bankIn: number;
      bankOut: number;
      details: HistoryDetail[];
    };

    const events: HistoryEvent[] = [];
    for (const shift of shifts) {
      const amount = Math.round(Number(shift.openingCash));
      events.push({
        branchId: shift.branchId,
        date: shift.openedAt,
        cashDelta: 0,
        category: "OPENING_CASH",
        amount,
        detail: {
          id: `shift_${shift.id}`,
          time: shift.openedAt.toISOString(),
          reference: "MODAL-AWAL",
          source: "SHIFT",
          category: "Modal Awal Kasir",
          direction: "MASUK",
          amount,
          paymentMethod: "Tunai",
          bank: null,
          partner: null,
          operator: shift.openedBy.name,
          note: shift.openNote,
        },
      });
    }

    for (const sale of sales) {
      const amount = Math.round(Number(sale.total));
      const isBank = sale.paymentMethod.type === "BANK";
      events.push({
        branchId: sale.branchId,
        date: sale.date,
        cashDelta: isBank ? 0 : amount,
        category: isBank ? "BANK_IN" : "SALE",
        amount,
        detail: {
          id: `sale_${sale.id}`,
          time: sale.date.toISOString(),
          reference: sale.invoiceNo,
          source: "SALE",
          category: "Penjualan",
          direction: "MASUK",
          amount,
          paymentMethod: sale.paymentMethod.name,
          bank: sale.bank ? `${sale.bank.name} (${sale.bank.accountNumber})` : null,
          partner: sale.customer?.name ?? "Umum",
          operator: sale.user.name,
          note: sale.note,
        },
      });
    }

    for (const service of services) {
      const amount = Math.round(Number(service.fee));
      const isBank = service.paymentMethod.type === "BANK";
      events.push({
        branchId: service.branchId,
        date: service.createdAt,
        cashDelta: isBank ? 0 : amount,
        category: isBank ? "BANK_IN" : "SERVICE",
        amount,
        detail: {
          id: `service_${service.id}`,
          time: service.createdAt.toISOString(),
          reference: service.serviceNo,
          source: "SERVICE",
          category: `Layanan (${service.serviceType.name})`,
          direction: "MASUK",
          amount,
          paymentMethod: service.paymentMethod.name,
          bank: service.bank ? `${service.bank.name} (${service.bank.accountNumber})` : null,
          partner: service.customer?.name ?? "Umum",
          operator: service.user.name,
          note: service.note,
        },
      });
    }

    for (const purchase of purchases) {
      const amount = Math.round(Number(purchase.totalPrice));
      events.push({
        branchId: purchase.branchId,
        date: purchase.date,
        cashDelta: -amount,
        category: "PURCHASE",
        amount,
        detail: {
          id: `purchase_${purchase.id}`,
          time: purchase.date.toISOString(),
          reference: purchase.invoiceNo,
          source: "PURCHASE",
          category: purchase.purchaseType.name,
          direction: "KELUAR",
          amount,
          paymentMethod: "Tunai",
          bank: null,
          partner: purchase.supplier?.name ?? purchase.customer?.name ?? "Umum",
          operator: purchase.user.name,
          note: purchase.note,
        },
      });
    }

    for (const entry of entries) {
      const amount = Math.round(Number(entry.amount));
      const isBank = entry.paymentMethod.type === "BANK";
      const isIn = entry.type === "MASUK";
      const isWithdrawal = entry.type === "PENARIKAN";
      const category: HistoryEvent["category"] = isBank
        ? isIn ? "BANK_IN" : "BANK_OUT"
        : isIn ? "CASH_IN" : isWithdrawal ? "WITHDRAWAL" : "CASH_OUT";
      events.push({
        branchId: entry.branchId,
        date: entry.date,
        cashDelta: isBank ? 0 : isIn ? amount : -amount,
        category,
        amount,
        detail: {
          id: `entry_${entry.id}`,
          time: entry.date.toISOString(),
          reference: entry.entryNo,
          source: "MANUAL",
          category: entry.category,
          direction: isIn ? "MASUK" : "KELUAR",
          amount,
          paymentMethod: entry.paymentMethod.name,
          bank: entry.bank ? `${entry.bank.name} (${entry.bank.accountNumber})` : null,
          partner: null,
          operator: entry.user.name,
          note: entry.note,
        },
      });
    }

    const byDay = new Map<string, DayBucket>();
    const ensureDay = (date: string) => {
      let day = byDay.get(date);
      if (!day) {
        day = { sales: 0, purchases: 0, services: 0, openingModal: 0, cashIn: 0, cashOut: 0, cashWithdrawal: 0, bankIn: 0, bankOut: 0, details: [] };
        byDay.set(date, day);
      }
      return day;
    };

    events.sort((a, b) =>
      a.date.getTime() - b.date.getTime() ||
      Number(b.category === "OPENING_CASH") - Number(a.category === "OPENING_CASH")
    );

    const cashByBranch = new Map<string, number>();
    let eventIndex = 0;
    const applyCashEvent = (event: HistoryEvent) => {
      const firstShift = firstShiftByBranch.get(event.branchId ?? "__unassigned");
      if (firstShift && event.date < firstShift.openedAt) return false;
      const branchKey = event.branchId ?? "__unassigned";
      if (event.category === "OPENING_CASH") cashByBranch.set(branchKey, event.amount);
      else cashByBranch.set(branchKey, (cashByBranch.get(branchKey) ?? 0) + event.cashDelta);
      return true;
    };

    while (eventIndex < events.length && toJakartaYmd(events[eventIndex].date) < fromYmd) {
      applyCashEvent(events[eventIndex]);
      eventIndex += 1;
    }

    const rows = [];
    for (let cursor = parseStart(fromYmd); ; cursor = new Date(cursor.getTime() + 86400000)) {
      const date = toJakartaYmd(cursor);
      const day = ensureDay(date);
      const openingCash = Math.round([...cashByBranch.values()].reduce((sum, amount) => sum + amount, 0));
      const openedBranches = new Set<string>();
      while (eventIndex < events.length && toJakartaYmd(events[eventIndex].date) <= date) {
        const event = events[eventIndex];
        eventIndex += 1;
        if (!applyCashEvent(event)) continue;

        day.details.push(event.detail);
        const branchKey = event.branchId ?? "__unassigned";
        if (event.category === "OPENING_CASH") {
          if (!openedBranches.has(branchKey)) {
            day.openingModal += event.amount;
            openedBranches.add(branchKey);
          }
        } else if (event.category === "SALE") day.sales += event.amount;
        else if (event.category === "PURCHASE") day.purchases += event.amount;
        else if (event.category === "SERVICE") day.services += event.amount;
        else if (event.category === "CASH_IN") day.cashIn += event.amount;
        else if (event.category === "CASH_OUT") day.cashOut += event.amount;
        else if (event.category === "WITHDRAWAL") day.cashWithdrawal += event.amount;
        else if (event.category === "BANK_IN") day.bankIn += event.amount;
        else if (event.category === "BANK_OUT") day.bankOut += event.amount;
      }
      const closingCash = Math.round([...cashByBranch.values()].reduce((sum, amount) => sum + amount, 0));
      day.details.sort((a, b) => b.time.localeCompare(a.time));
      rows.push({
        date,
        openingCash,
        sales: day.sales,
        purchases: day.purchases,
        services: day.services,
        openingModal: day.openingModal,
        cashIn: day.cashIn,
        cashOut: day.cashOut,
        cashWithdrawal: day.cashWithdrawal,
        bankIn: day.bankIn,
        bankOut: day.bankOut,
        closingCash,
        detailCount: day.details.length,
        details: day.details,
      });
      if (date >= toYmd) break;
    }

    res.json({ success: true, data: rows.reverse() });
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
    const branchId = await getWriteBranchId(req);
    const shift = await prisma.cashShift.findFirst({
      where: { status: "OPEN", branchId },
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
