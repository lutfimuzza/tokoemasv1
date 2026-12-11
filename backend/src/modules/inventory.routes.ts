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

inventoryRouter.get(
  "/daily-history",
  requirePermission("/inventori/histori"),
  asyncHandler(async (req, res) => {
    const branchId = getReadBranchId(req);
    const todayKey = toJakartaDateKey(new Date());
    const defaultFromKey = toJakartaDateKey(new Date(Date.now() - 13 * 86400000));
    const fromKey = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from ?? "")) ? String(req.query.from) : defaultFromKey;
    const toKey = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to ?? "")) ? String(req.query.to) : todayKey;

    const fromDate = parseJakartaDayStart(fromKey <= toKey ? fromKey : toKey);
    const actualToKey = fromKey <= toKey ? toKey : fromKey;
    const actualFromKey = fromKey <= toKey ? fromKey : toKey;

    const [activeItems, movements] = await Promise.all([
      prisma.item.findMany({
        where: { ...(branchId ? { branchId } : {}), stock: { gt: 0 } },
        select: { totalWeight: true, purity: { select: { sellPrice: true } } },
      }),
      prisma.stockMovement.findMany({
        where: {
          ...(branchId ? { branchId } : {}),
          createdAt: { gte: fromDate },
        },
        include: {
          item: { select: { id: true, code: true, series: true, weight: true, purity: { select: { code: true, sellPrice: true } } } },
          user: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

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

    const parseStatusDelta = (note?: string | null) => {
      if (!note) return 0;
      const susut = note.match(/Susut\s+([\d.]+)\s*g/i);
      if (susut) return -Number(susut[1]);
      const selisih = note.match(/Selisih\s+\+([\d.]+)\s*g/i);
      if (selisih) return Number(selisih[1]);
      return 0;
    };

    let afterRangeDelta = 0;
    let afterRangeValueDelta = 0;

    for (const m of movements) {
      const k = toJakartaDateKey(m.createdAt);
      const w = Number(m.item.weight) * m.qty;
      const sellPrice = Number(m.item.purity.sellPrice ?? 0);
      const estVal = w * sellPrice;
      const net =
        m.type === "MASUK" || m.type === "PEMBELIAN"
          ? w
          : m.type === "PENJUALAN" || m.type === "KELUAR"
            ? -w
            : m.type === "UBAH_STATUS"
              ? parseStatusDelta(m.note)
              : 0;
      const netVal = net * sellPrice;

      if (k > actualToKey) {
        afterRangeDelta += net;
        afterRangeValueDelta += netVal;
        continue;
      }
      if (k < actualFromKey) continue;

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
        subType = `Ubah Status (${m.fromStatus ?? "-"} → ${m.toStatus ?? "-"})`;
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
        unitWeight: Number(m.item.weight),
        totalWeight: Number(w.toFixed(3)),
        amount,
        userName: m.user.name,
        note: m.note,
      });
    }

    const currentTotalWeight = activeItems.reduce((s, it) => s + Number(it.totalWeight), 0);
    const currentTotalValue = activeItems.reduce((s, it) => s + Number(it.totalWeight) * Number(it.purity.sellPrice), 0);
    let runningClosing = currentTotalWeight - afterRangeDelta;
    let runningClosingValue = currentTotalValue - afterRangeValueDelta;

    const rowsDesc = [...dayKeys].reverse().map((date) => {
      const d = ensureDay(date);
      const closingWeight = Number(runningClosing.toFixed(3));
      const dayNet = d.inWeight + d.purchaseWeight - d.salesWeight - d.outWeight + d.adjustWeight;
      const openingWeight = Number((closingWeight - dayNet).toFixed(3));
      runningClosing = openingWeight;

      const closingValue = Math.round(runningClosingValue);
      const dayValueNet = d.inValue + d.purchaseEstValue - d.salesEstValue - d.outValue + d.adjustValue;
      const openingValue = Math.round(closingValue - dayValueNet);
      runningClosingValue = openingValue;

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

    res.json({ success: true, data: rowsDesc });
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
      const target = await tx.item.findUniqueOrThrow({ where: { id: b.itemId }, select: { branchId: true, status: true } });
      if (target.status === "LEBUR") throw new HttpError(422, "Barang berstatus Lebur tidak dapat ditambah ke stok");
      if (target.branchId && target.branchId !== branchId) throw new HttpError(403, "Barang bukan milik cabang ini");
      const updated = await adjustStock(tx, b.itemId, b.qty);
      await tx.stockMovement.create({
        data: { branchId: updated.branchId ?? branchId, itemId: b.itemId, type: "MASUK", qty: b.qty, toStatus: updated.status, refType: "MANUAL", note: b.note, userId: req.user!.id },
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
        data: { branchId: updated.branchId ?? branchId, itemId: b.itemId, type: "KELUAR", qty: b.qty, fromStatus: updated.status, refType: "MANUAL", note: b.note, userId: req.user!.id },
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
