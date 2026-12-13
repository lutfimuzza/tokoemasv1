import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId, getWriteBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { adjustStock, D, findOrCreateItemInStatus, retryUnique } from "../utils/stock";
import { nextItemCode } from "../utils/codegen";
import { itemInclude } from "./items.routes";
import { optStr, parsePaging } from "./crud";

export const inventoryRouter = Router();
const PERM = "/inventori/kelola";
const STATUS = z.enum(["READY", "CUCI_POLES", "LEBUR"]);

inventoryRouter.get(
  "/movements",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const type = z.enum(["MASUK", "KELUAR", "UBAH_STATUS", "PENJUALAN", "PEMBELIAN"]).safeParse(req.query.type);
    const status = STATUS.safeParse(req.query.status);
    const branchId = getReadBranchId(req);
    const where: Prisma.StockMovementWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(type.success ? { type: type.data } : {}),
      ...(status.success
        ? {
            OR: [
              { toStatus: status.data },
              { AND: [{ toStatus: null }, { fromStatus: status.data }] },
            ],
          }
        : {}),
      ...(q ? { item: { OR: [{ code: { contains: q } }, { series: { contains: q } }] } } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        include: {
          branch: { select: { code: true, name: true } },
          item: { select: { code: true, series: true, image: true, weight: true, purity: { select: { code: true } } } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.stockMovement.count({ where }),
    ]);
    res.json({ success: true, data: rows, meta: { page, pageSize, total } });
  })
);

function toJakartaDateKey(d: Date) {
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseJakartaDayStart(ymd: string) {
  return new Date(`${ymd}T00:00:00.000+07:00`);
}

function movementWeightDelta(m: { type: string; qty: number; weightDelta: Prisma.Decimal | null; note?: string | null; item: { weight: Prisma.Decimal } }) {
  if (m.weightDelta !== null) return Number(m.weightDelta);
  const weight = Number(m.item.weight) * m.qty;
  if (m.type === "MASUK" || m.type === "PEMBELIAN") return weight;
  if (m.type === "PENJUALAN" || m.type === "KELUAR") return -weight;
  const shrinkage = m.note?.match(/Susut\s+([\d.]+)\s*g/i);
  if (shrinkage) return -Number(shrinkage[1]);
  const increase = m.note?.match(/Selisih\s+\+([\d.]+)\s*g/i);
  if (increase) return Number(increase[1]);
  return 0;
}

inventoryRouter.post(
  "/history-baseline",
  requirePermission("/inventori/histori"),
  asyncHandler(async (req, res) => {
    const headerBranchId = String(req.headers["x-branch-id"] ?? "").trim();
    const allBranches = req.user!.roleCode === "SUPERADMIN" && (!headerBranchId || headerBranchId === "ALL");
    const branchIds = allBranches
      ? (await prisma.branch.findMany({ select: { id: true } })).map((b) => b.id)
      : [await getWriteBranchId(req)];
    if (!branchIds.length) throw new HttpError(422, "Belum ada cabang aktif untuk memulai histori");

    const now = new Date();
    const baselines = await prisma.$transaction(async (tx) => {
      const existing = await tx.inventoryHistoryBaseline.findMany({
        where: { branchId: { in: branchIds } },
        select: { branchId: true },
      });
      const existingIds = new Set(existing.map((b) => b.branchId));
      const created = [];
      for (const branchId of branchIds) {
        if (existingIds.has(branchId)) continue;
        const items = await tx.item.findMany({
          where: { branchId, stock: { gt: 0 } },
          select: { totalWeight: true, purity: { select: { sellPrice: true } } },
        });
        const openingWeight = items.reduce((sum, item) => sum.add(item.totalWeight), D(0));
        const openingValue = items.reduce(
          (sum, item) => sum.add(item.totalWeight.mul(item.purity.sellPrice)),
          D(0)
        );
        created.push(
          await tx.inventoryHistoryBaseline.create({
            data: { branchId, startedAt: now, openingWeight, openingValue },
          })
        );
      }
      return created;
    });

    res.status(201).json({ success: true, data: baselines });
  })
);

inventoryRouter.get(
  "/daily-history",
  requirePermission("/inventori/histori"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const todayKey = toJakartaDateKey(new Date());
    const defaultFromKey = toJakartaDateKey(new Date(Date.now() - 13 * 86400000));
    const fromKey = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from ?? "")) ? String(req.query.from) : defaultFromKey;
    const toKey = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to ?? "")) ? String(req.query.to) : todayKey;

    const requestedFromKey = fromKey <= toKey ? fromKey : toKey;
    const actualToKey = fromKey <= toKey ? toKey : fromKey;
    const activeBranches = branchId
      ? [{ id: branchId }]
      : await prisma.branch.findMany({ select: { id: true } });
    const baselines = await prisma.inventoryHistoryBaseline.findMany({
      where: { branchId: { in: activeBranches.map((branch) => branch.id) } },
      orderBy: { startedAt: "asc" },
    });
    const baselineByBranch = new Map(baselines.map((baseline) => [baseline.branchId, baseline]));
    const baselineReady = activeBranches.length > 0 && activeBranches.every((branch) => baselineByBranch.has(branch.id));
    if (!baselineReady) {
      res.json({ success: true, data: [], baseline: null, baselineReady: false });
      return;
    }

    const latestBaselineAt = baselines.reduce(
      (latest, baseline) => (baseline.startedAt > latest ? baseline.startedAt : latest),
      baselines[0].startedAt
    );
    const baselineDate = toJakartaDateKey(latestBaselineAt);
    const actualFromKey = requestedFromKey < baselineDate ? baselineDate : requestedFromKey;
    const branchIds = activeBranches.map((branch) => branch.id);
    const [rebaseMovements, movements] = await Promise.all([
      prisma.stockMovement.findMany({
        where: {
          branchId: { in: branchIds },
          createdAt: {
            gte: baselines[0].startedAt,
            lt: latestBaselineAt,
          },
        },
        include: {
          item: { select: { weight: true, purity: { select: { sellPrice: true } } } },
        },
      }),
      prisma.stockMovement.findMany({
        where: {
          branchId: { in: branchIds },
          createdAt: { gt: latestBaselineAt },
        },
        include: {
          item: { select: { id: true, code: true, series: true, weight: true, purity: { select: { code: true, sellPrice: true } } } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    let openingBaselineWeight = D(0);
    let openingBaselineValue = D(0);
    for (const baseline of baselines) {
      openingBaselineWeight = openingBaselineWeight.add(baseline.openingWeight);
      openingBaselineValue = openingBaselineValue.add(baseline.openingValue);
    }
    for (const movement of rebaseMovements) {
      if (!movement.branchId) continue;
      const baseline = baselineByBranch.get(movement.branchId);
      if (!baseline || movement.createdAt < baseline.startedAt) continue;
      const delta = movementWeightDelta(movement);
      openingBaselineWeight = openingBaselineWeight.add(delta);
      openingBaselineValue = openingBaselineValue.add(delta * Number(movement.item.purity.sellPrice));
    }
    if (actualToKey < baselineDate) {
      res.json({
        success: true,
        data: [],
        baseline: {
          startedAt: latestBaselineAt.toISOString(),
          openingWeight: Number(openingBaselineWeight.toFixed(3)),
          openingValue: Math.round(Number(openingBaselineValue)),
        },
        baselineReady: true,
      });
      return;
    }

    const saleIds = [...new Set(movements.filter((m) => m.refType === "SALE" && m.refId).map((m) => m.refId!))];
    const purchaseIds = [...new Set(movements.filter((m) => m.refType === "PURCHASE" && m.refId).map((m) => m.refId!))];

    const [sales, purchases] = await Promise.all([
      saleIds.length
        ? prisma.sale.findMany({
            where: { id: { in: saleIds } },
            select: {
              id: true,
              invoiceNo: true,
              customer: { select: { name: true } },
              items: { select: { itemId: true, total: true } },
            },
          })
        : [],
      purchaseIds.length
        ? prisma.purchase.findMany({
            where: { id: { in: purchaseIds } },
            select: {
              id: true,
              invoiceNo: true,
              purchaseType: { select: { name: true, mode: true } },
              supplier: { select: { name: true } },
              customer: { select: { name: true } },
              items: { select: { itemId: true, subtotal: true } },
            },
          })
        : [],
    ]);

    const saleMap = new Map(sales.map((s) => [s.id, s]));
    const purchaseMap = new Map(purchases.map((p) => [p.id, p]));

    // Hitung daftar tanggal dari actualFromKey..actualToKey
    const dayKeys: string[] = [];
    for (let cur = parseJakartaDayStart(actualFromKey); ; ) {
      const k = toJakartaDateKey(cur);
      dayKeys.push(k);
      if (k >= actualToKey || dayKeys.length >= 90) break;
      cur = new Date(cur.getTime() + 86400000);
    }

    type DetailRow = {
      id: string;
      time: string;
      type: string;
      subType: string;
      invoiceNo: string | null;
      partner: string | null;
      itemCode: string;
      itemSeries: string;
      purityCode: string;
      qty: number;
      unitWeight: number;
      totalWeight: number;
      amount: number;
      userName: string;
      note: string | null;
    };

    const byDay = new Map<
      string,
      {
        salesWeight: number;
        salesValue: number;
        salesEstValue: number;
        inWeight: number;
        inValue: number;
        outWeight: number;
        outValue: number;
        purchaseWeight: number;
        purchaseValue: number;
        purchaseEstValue: number;
        buybackWeight: number;
        barangLuarWeight: number;
        supplierWeight: number;
        adjustWeight: number;
        adjustValue: number;
        details: DetailRow[];
      }
    >();
    const ensureDay = (k: string) => {
      let entry = byDay.get(k);
      if (!entry) {
        entry = {
          salesWeight: 0,
          salesValue: 0,
          salesEstValue: 0,
          inWeight: 0,
          inValue: 0,
          outWeight: 0,
          outValue: 0,
          purchaseWeight: 0,
          purchaseValue: 0,
          purchaseEstValue: 0,
          buybackWeight: 0,
          barangLuarWeight: 0,
          supplierWeight: 0,
          adjustWeight: 0,
          adjustValue: 0,
          details: [],
        };
        byDay.set(k, entry);
      }
      return entry;
    };

    let beforeRangeDelta = 0;
    let beforeRangeValueDelta = 0;

    for (const m of movements) {
      const k = toJakartaDateKey(m.createdAt);
      const net = movementWeightDelta(m);
      const w = net === 0 ? Number(m.item.weight) * m.qty : Math.abs(net);
      const sellPrice = Number(m.item.purity.sellPrice ?? 0);
      const estVal = w * sellPrice;
      const netVal = net * sellPrice;

      if (k < actualFromKey) {
        beforeRangeDelta += net;
        beforeRangeValueDelta += netVal;
        continue;
      }
      if (k > actualToKey) continue;

      const d = ensureDay(k);
      const sale = m.refType === "SALE" && m.refId ? saleMap.get(m.refId) : undefined;
      const purchase = m.refType === "PURCHASE" && m.refId ? purchaseMap.get(m.refId) : undefined;

      let subType: string = m.type;
      let amount = Math.round(estVal);

      if (m.type === "PENJUALAN") {
        const line = sale?.items.find((si) => si.itemId === m.itemId);
        const actual = line ? Number(line.total) : Math.round(estVal);
        d.salesWeight += w;
        d.salesValue += actual;
        d.salesEstValue += estVal;
        amount = Math.round(actual);
        subType = "Penjualan";
      } else if (m.type === "MASUK") {
        d.inWeight += w;
        d.inValue += estVal;
        subType = "Stok Masuk";
      } else if (m.type === "KELUAR") {
        d.outWeight += w;
        d.outValue += estVal;
        subType = m.toStatus === "LEBUR" ? "Stok Keluar (Lebur)" : "Stok Keluar";
      } else if (m.type === "PEMBELIAN") {
        const line = purchase?.items.find((pi) => pi.itemId === m.itemId);
        const actual = line ? Number(line.subtotal) : Math.round(estVal);
        d.purchaseWeight += w;
        d.purchaseValue += actual;
        d.purchaseEstValue += estVal;
        amount = Math.round(actual);
        const mode = purchase?.purchaseType?.mode;
        if (mode === "BUYBACK") {
          d.buybackWeight += w;
          subType = "Pembelian (Buyback)";
        } else if (mode === "BARANG_LUAR") {
          d.barangLuarWeight += w;
          subType = "Pembelian (Beli Lain)";
        } else if (mode === "SUPPLIER") {
          d.supplierWeight += w;
          subType = "Pembelian (Supplier)";
        } else {
          subType = purchase?.purchaseType?.name ?? "Pembelian";
        }
      } else if (m.type === "UBAH_STATUS") {
        d.adjustWeight += net;
        d.adjustValue += netVal;
        amount = Math.round(Math.abs(netVal));
        subType =
          m.fromStatus === m.toStatus
            ? "Penyesuaian Berat"
            : `Ubah Status (${m.fromStatus ?? "-"} → ${m.toStatus ?? "-"})`;
      }

      d.details.push({
        id: m.id,
        time: m.createdAt.toISOString(),
        type: m.type,
        subType,
        invoiceNo: sale?.invoiceNo ?? purchase?.invoiceNo ?? null,
        partner: sale?.customer?.name ?? purchase?.supplier?.name ?? purchase?.customer?.name ?? null,
        itemCode: m.item.code,
        itemSeries: m.item.series,
        purityCode: m.item.purity.code,
        qty: m.qty,
        unitWeight: m.type === "UBAH_STATUS" ? Number(m.item.weight) : Number((w / m.qty).toFixed(3)),
        totalWeight: Number(w.toFixed(3)),
        amount,
        userName: m.user.name,
        note: m.note,
      });
    }

    let runningWeight = Number(openingBaselineWeight) + beforeRangeDelta;
    let runningValue = Number(openingBaselineValue) + beforeRangeValueDelta;
    const rowsAsc = dayKeys.map((date) => {
      const d = ensureDay(date);
      const openingWeight = Number(runningWeight.toFixed(3));
      const openingValue = Math.round(runningValue);
      const dayValueNet = d.inValue + d.purchaseEstValue - d.salesEstValue - d.outValue + d.adjustValue;
      const dayNet = d.inWeight + d.purchaseWeight - d.salesWeight - d.outWeight + d.adjustWeight;
      const closingWeight = Number((runningWeight + dayNet).toFixed(3));
      const closingValue = Math.round(runningValue + dayValueNet);
      runningWeight = closingWeight;
      runningValue += dayValueNet;

      return {
        date,
        openingWeight,
        openingValue,
        salesWeight: Number(d.salesWeight.toFixed(3)),
        salesValue: Math.round(d.salesValue),
        inWeight: Number(d.inWeight.toFixed(3)),
        inValue: Math.round(d.inValue),
        outWeight: Number(d.outWeight.toFixed(3)),
        outValue: Math.round(d.outValue),
        purchaseWeight: Number(d.purchaseWeight.toFixed(3)),
        purchaseValue: Math.round(d.purchaseValue),
        adjustWeight: Number(d.adjustWeight.toFixed(3)),
        purchaseBreakdown: {
          buyback: Number(d.buybackWeight.toFixed(3)),
          barangLuar: Number(d.barangLuarWeight.toFixed(3)),
          supplier: Number(d.supplierWeight.toFixed(3)),
        },
        closingWeight,
        closingValue,
        detailCount: d.details.length,
        details: d.details,
      };
    });

    res.json({
      success: true,
      data: rowsAsc.reverse(),
      baseline: {
        startedAt: latestBaselineAt.toISOString(),
        openingWeight: Number(openingBaselineWeight.toFixed(3)),
        openingValue: Math.round(Number(openingBaselineValue)),
      },
      baselineReady: true,
    });
  })
);

const qtyBody = z.object({
  itemId: z.string().min(1, "Pilih barang"),
  qty: z.coerce.number().int().min(1, "Jumlah minimal 1"),
  note: optStr(255),
});

inventoryRouter.post(
  "/in",
  requirePermission(PERM),
  validate({ body: qtyBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof qtyBody>;
    const branchId = await getWriteBranchId(req);
    const item = await prisma.$transaction(async (tx) => {
      const target = await tx.item.findUniqueOrThrow({ where: { id: b.itemId }, select: { branchId: true, status: true, weight: true } });
      if (target.status === "LEBUR") throw new HttpError(422, "Barang berstatus Lebur tidak dapat ditambah ke stok");
      if (target.branchId && target.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
      const updated = await adjustStock(tx, b.itemId, b.qty);
      await tx.stockMovement.create({
        data: {
          branchId: updated.branchId ?? branchId,
          itemId: b.itemId,
          type: "MASUK",
          qty: b.qty,
          weightDelta: D(target.weight).mul(b.qty),
          toStatus: updated.status,
          refType: "MANUAL",
          note: b.note,
          userId: req.user!.id,
        },
      });
      return tx.item.findUniqueOrThrow({ where: { id: b.itemId }, include: itemInclude });
    });
    res.json({ success: true, data: item });
  })
);

inventoryRouter.post(
  "/out",
  requirePermission(PERM),
  validate({ body: qtyBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof qtyBody>;
    const branchId = await getWriteBranchId(req);
    const item = await prisma.$transaction(async (tx) => {
      const target = await tx.item.findUniqueOrThrow({ where: { id: b.itemId }, select: { branchId: true } });
      if (target.branchId && target.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
      const updated = await adjustStock(tx, b.itemId, -b.qty);
      await tx.stockMovement.create({
        data: {
          branchId: updated.branchId ?? branchId,
          itemId: b.itemId,
          type: "KELUAR",
          qty: b.qty,
          weightDelta: D(updated.weight).mul(b.qty).negated(),
          fromStatus: updated.status,
          refType: "MANUAL",
          note: b.note,
          userId: req.user!.id,
        },
      });
      return tx.item.findUniqueOrThrow({ where: { id: b.itemId }, include: itemInclude });
    });
    res.json({ success: true, data: item });
  })
);

const statusBody = qtyBody.extend({
  toStatus: STATUS,
  newWeight: z.coerce.number().positive("Berat harus > 0").max(9999999.999).optional(),
});

inventoryRouter.get(
  "/laundry",
  requirePermission("/inventori/cucian", PERM),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const branchId = getReadBranchId(req);
    const itemFilter = q ? { OR: [{ code: { contains: q } }, { series: { contains: q } }] } : {};
    const [rows, history] = await Promise.all([
      prisma.item.findMany({
        where: {
          status: "CUCI_POLES",
          stock: { gt: 0 },
          ...(branchId ? { branchId } : {}),
          ...itemFilter,
        },
        include: {
          ...itemInclude,
          sourceItem: { select: { id: true, code: true, series: true, weight: true, stock: true, status: true } },
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.stockMovement.findMany({
        where: {
          ...(branchId ? { branchId } : {}),
          OR: [{ fromStatus: "CUCI_POLES" }, { toStatus: "CUCI_POLES" }],
          ...(q ? { item: itemFilter } : {}),
        },
        include: {
          item: { select: { code: true, series: true, image: true, weight: true, purity: { select: { code: true } } } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);
    res.json({ success: true, data: rows, history });
  })
);

inventoryRouter.get(
  "/lebur",
  requirePermission("/inventori/lebur", PERM),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const branchId = getReadBranchId(req);
    const itemFilter = q ? { OR: [{ code: { contains: q } }, { series: { contains: q } }] } : {};

    const [activeItems, history] = await Promise.all([
      prisma.item.findMany({
        where: {
          status: "LEBUR",
          stock: { gt: 0 },
          ...(branchId ? { branchId } : {}),
          ...itemFilter,
        },
        include: itemInclude,
        orderBy: { updatedAt: "desc" },
      }),
      prisma.stockMovement.findMany({
        where: {
          ...(branchId ? { branchId } : {}),
          toStatus: "LEBUR",
          ...(q ? { item: itemFilter } : {}),
        },
        include: {
          item: { select: { code: true, series: true, image: true, weight: true, purity: { select: { code: true } } } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    res.json({ success: true, data: history, activeItems });
  })
);

/**
 * Pindahkan status (mis. CUCI_POLES -> READY setelah selesai poles, atau -> LEBUR).
 */
inventoryRouter.post(
  "/status",
  requirePermission(PERM, "/inventori/cucian"),
  validate({ body: statusBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof statusBody>;
    const branchId = await getWriteBranchId(req);
    const result = await retryUnique(() =>
      prisma.$transaction(async (tx) => {
        const item = await tx.item.findUnique({
          where: { id: b.itemId },
          include: { purity: { select: { code: true } }, itemType: { select: { code: true } } },
        });
        if (!item) throw new HttpError(404, "Barang tidak ditemukan");
        if (item.status === "LEBUR") throw new HttpError(422, "Barang berstatus Lebur tidak dapat diubah statusnya lagi");
        if (item.branchId && item.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
        if (item.status === b.toStatus) throw new HttpError(422, "Status tujuan sama dengan status saat ini");
        if (b.qty > item.stock) throw new HttpError(409, `Stok ${item.code} tidak mencukupi`);

        const effBranchId = item.branchId ?? branchId;

        // Jika tujuan LEBUR: keluarkan stok dari inventori & catat sebagai mutasi KELUAR (toStatus: LEBUR)
        if (b.toStatus === "LEBUR") {
          await adjustStock(tx, item.id, -b.qty);
          const leburNote = b.note ? `Lebur · ${b.note}` : "Lebur";
          await tx.stockMovement.create({
            data: {
              branchId: effBranchId,
              itemId: item.id,
              type: "KELUAR",
              qty: b.qty,
              weightDelta: D(item.weight).mul(b.qty).negated(),
              fromStatus: item.status,
              toStatus: "LEBUR",
              refType: "MANUAL",
              note: leburNote,
              userId: req.user!.id,
            },
          });
          return tx.item.findUniqueOrThrow({ where: { id: item.id }, include: itemInclude });
        }

        const targetWeight = b.newWeight !== undefined ? D(b.newWeight) : item.weight;
        const sameWeight = targetWeight.eq(item.weight);
        const shrinkagePerItem = D(item.weight).sub(targetWeight);
        const totalShrinkage = shrinkagePerItem.mul(b.qty);

        let note = b.note ?? "";
        if (!shrinkagePerItem.eq(0)) {
          const info = shrinkagePerItem.gt(0)
            ? `Susut ${totalShrinkage.toFixed(3)} g (${D(item.weight).toFixed(3)} → ${targetWeight.toFixed(3)} g)`
            : `Selisih +${totalShrinkage.abs().toFixed(3)} g (${D(item.weight).toFixed(3)} → ${targetWeight.toFixed(3)} g)`;
          note = note ? `${note} · ${info}` : info;
        }

        let targetId: string | null = null;

        // 1. Jika kembali dari CUCI_POLES -> READY dengan berat sama & punya asal barang (sourceItemId)
        if (sameWeight && item.status === "CUCI_POLES" && b.toStatus === "READY" && item.sourceItemId) {
          const source = await tx.item.findUnique({ where: { id: item.sourceItemId } });
          if (source && source.status === "READY" && source.weight.eq(targetWeight)) {
            await adjustStock(tx, item.id, -b.qty);
            await adjustStock(tx, source.id, b.qty);
            targetId = source.id;
            const refInfo = `Kembali dari cucian ${item.code} → ${source.code}`;
            note = note ? `${refInfo} · ${note}` : refInfo;
          }
        }

        if (!targetId && sameWeight && b.qty === item.stock) {
          // 2. Berat sama & seluruh stok dipindah: pertahankan kode barang asalnya
          const updated = await tx.item.update({
            where: { id: item.id },
            data: { status: b.toStatus },
          });
          targetId = updated.id;
        } else if (!targetId && sameWeight && b.toStatus === "CUCI_POLES") {
          // 3. Sebagian stok etalase dikirim ke CUCI_POLES: catat sourceItemId agar nanti bisa kembali ke kode asal
          await adjustStock(tx, item.id, -b.qty);
          const existingLaundry = await tx.item.findFirst({
            where: { sourceItemId: item.id, status: "CUCI_POLES", weight: targetWeight },
          });
          if (existingLaundry) {
            await adjustStock(tx, existingLaundry.id, b.qty);
            targetId = existingLaundry.id;
          } else {
            const newCode = await nextItemCode(tx, item.purity.code, item.itemType.code);
            const created = await tx.item.create({
              data: {
                branchId: effBranchId,
                sourceItemId: item.id,
                code: newCode,
                series: item.series,
                itemTypeId: item.itemTypeId,
                purityId: item.purityId,
                weight: targetWeight,
                stock: b.qty,
                totalWeight: targetWeight.mul(b.qty),
                status: "CUCI_POLES",
                image: item.image,
              },
            });
            targetId = created.id;
          }
          const refInfo = `Dari ${item.code}`;
          note = note ? `${refInfo} · ${note}` : refInfo;
        } else if (!targetId && sameWeight) {
          // 4. Berat sama & sebagian stok dipindah ke READY / LEBUR
          await adjustStock(tx, item.id, -b.qty);
          const merged = await findOrCreateItemInStatus(tx, {
            branchId: effBranchId,
            series: item.series,
            itemTypeId: item.itemTypeId,
            purityId: item.purityId,
            weight: targetWeight,
            qty: b.qty,
            status: b.toStatus,
            image: item.image,
          });
          targetId = merged.id;
          const refInfo = `Dari ${item.code} → ${merged.code}`;
          note = note ? `${refInfo} · ${note}` : refInfo;
        } else if (!targetId && b.qty === item.stock) {
          // 5. Berat berubah & seluruh stok dipindah: pertahankan kode barangnya, perbarui berat & status
          const updated = await tx.item.update({
            where: { id: item.id },
            data: {
              weight: targetWeight,
              totalWeight: targetWeight.mul(item.stock),
              status: b.toStatus,
              sourceItemId: null,
            },
          });
          targetId = updated.id;
        } else if (!targetId) {
          // 6. Berat berubah & sebagian stok dipindah: buat kode barang baru dengan berat yang baru
          await adjustStock(tx, item.id, -b.qty);
          const newCode = await nextItemCode(tx, item.purity.code, item.itemType.code);
          const created = await tx.item.create({
            data: {
              branchId: effBranchId,
              code: newCode,
              series: item.series,
              itemTypeId: item.itemTypeId,
              purityId: item.purityId,
              weight: targetWeight,
              stock: b.qty,
              totalWeight: targetWeight.mul(b.qty),
              status: b.toStatus,
              image: item.image,
            },
          });
          targetId = created.id;
          const refInfo = `Dari ${item.code} → ${created.code}`;
          note = note ? `${refInfo} · ${note}` : refInfo;
        }

        await tx.stockMovement.create({
          data: {
            branchId: effBranchId,
            itemId: targetId,
            type: "UBAH_STATUS",
            qty: b.qty,
            weightDelta: targetWeight.sub(item.weight).mul(b.qty),
            fromStatus: item.status,
            toStatus: b.toStatus,
            refType: "MANUAL",
            note: note || null,
            userId: req.user!.id,
          },
        });
        return tx.item.findUniqueOrThrow({ where: { id: targetId }, include: itemInclude });
      })
    );
    res.json({ success: true, data: result });
  })
);
