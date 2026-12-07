import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { getReadBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { asyncHandler } from "../utils/http";
import { parsePaging } from "./crud";

export const reportsRouter = Router();

function dateRange(from?: unknown, to?: unknown): Prisma.DateTimeFilter | undefined {
  const f = typeof from === "string" && from ? new Date(from) : null;
  const t = typeof to === "string" && to ? new Date(`${to}T23:59:59.999`) : null;
  if (!f && !t) return undefined;
  return { ...(f && !isNaN(f.getTime()) ? { gte: f } : {}), ...(t && !isNaN(t.getTime()) ? { lte: t } : {}) };
}

reportsRouter.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const branchId = getReadBranchId(req);
    const bf = branchId ? { branchId } : {};

    const [salesToday, purchasesToday, readyAgg, customerCount, memberCount, recentSales] = await Promise.all([
      prisma.sale.aggregate({ where: { ...bf, date: { gte: start } }, _sum: { total: true }, _count: true }),
      prisma.purchase.aggregate({ where: { ...bf, date: { gte: start } }, _sum: { totalPrice: true }, _count: true }),
      prisma.item.aggregate({ where: { ...bf, status: "READY" }, _sum: { stock: true, totalWeight: true } }),
      prisma.customer.count(),
      prisma.customer.count({ where: { memberNo: { not: null } } }),
      prisma.sale.findMany({
        where: bf,
        take: 5,
        orderBy: { date: "desc" },
        include: {
          branch: { select: { name: true } },
          customer: { select: { name: true } },
          paymentMethod: { select: { name: true } },
        },
      }),
    ]);

    res.json({
      success: true,
      data: {
        salesTodayTotal: salesToday._sum.total ?? 0,
        salesTodayCount: salesToday._count,
        purchasesTodayTotal: purchasesToday._sum.totalPrice ?? 0,
        purchasesTodayCount: purchasesToday._count,
        readyStock: readyAgg._sum.stock ?? 0,
        readyWeight: readyAgg._sum.totalWeight ?? 0,
        customerCount,
        memberCount,
        recentSales,
      },
    });
  })
);

reportsRouter.get(
  "/sales",
  requirePermission("/penjualan/daftar", "/penjualan/ringkasan"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const date = dateRange(req.query.from, req.query.to);
    const branchId = getReadBranchId(req);

    const where: Prisma.SaleWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(date ? { date } : {}),
      ...(req.query.paymentMethodId ? { paymentMethodId: String(req.query.paymentMethodId) } : {}),
      ...(q
        ? {
            OR: [
              { invoiceNo: { contains: q } },
              { customer: { name: { contains: q } } },
              { user: { name: { contains: q } } },
            ],
          }
        : {}),
    };

    const [rows, total, agg, grouped, methods] = await Promise.all([
      prisma.sale.findMany({
        where,
        orderBy: { date: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          branch: { select: { id: true, code: true, name: true } },
          customer: { select: { id: true, name: true, memberNo: true } },
          user: { select: { id: true, name: true } },
          paymentMethod: { select: { id: true, name: true, type: true } },
          bank: { select: { id: true, name: true, accountNumber: true } },
          items: {
            include: {
              item: { select: { image: true, itemType: { select: { name: true } } } },
              buybackItems: { select: { qty: true } },
            },
          },
        },
      }),
      prisma.sale.count({ where }),
      prisma.sale.aggregate({ where, _sum: { total: true } }),
      prisma.sale.groupBy({ by: ["paymentMethodId"], where, _count: true, _sum: { total: true } }),
      prisma.paymentMethod.findMany({ select: { id: true, name: true } }),
    ]);

    const methodMap = new Map(methods.map((m) => [m.id, m.name]));
    const byPaymentMethod = grouped.map((g) => ({
      id: g.paymentMethodId,
      name: methodMap.get(g.paymentMethodId) ?? "-",
      count: g._count,
      total: g._sum.total ?? 0,
    }));

    const data = rows.map((s) => ({
      ...s,
      items: s.items.map(({ buybackItems, ...si }) => {
        const boughtBackQty = buybackItems.reduce((sum, b) => sum + b.qty, 0);
        return { ...si, boughtBackQty, isBoughtBack: boughtBackQty > 0 };
      }),
    }));

    res.json({
      success: true,
      data,
      meta: { page, pageSize, total },
      summary: {
        totalTransactions: total,
        totalAmount: agg._sum.total ?? 0,
        byPaymentMethod,
      },
    });
  })
);

reportsRouter.get(
  "/purchases",
  requirePermission("/pembelian/daftar", "/pembelian/ringkasan"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const date = dateRange(req.query.from, req.query.to);
    const branchId = getReadBranchId(req);

    const where: Prisma.PurchaseWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(date ? { date } : {}),
      ...(req.query.purchaseTypeId ? { purchaseTypeId: String(req.query.purchaseTypeId) } : {}),
      ...(q
        ? {
            OR: [
              { invoiceNo: { contains: q } },
              { customer: { name: { contains: q } } },
              { supplier: { name: { contains: q } } },
              { user: { name: { contains: q } } },
            ],
          }
        : {}),
    };

    const [rows, total, agg] = await Promise.all([
      prisma.purchase.findMany({
        where,
        orderBy: { date: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          branch: { select: { id: true, code: true, name: true } },
          purchaseType: { select: { id: true, code: true, name: true, mode: true } },
          supplier: { select: { id: true, code: true, name: true } },
          customer: { select: { id: true, name: true, memberNo: true } },
          user: { select: { id: true, name: true } },
          items: {
            include: {
              item: {
                select: {
                  code: true,
                  series: true,
                  image: true,
                  itemType: { select: { name: true } },
                  purity: { select: { code: true } },
                },
              },
              refSaleItem: { select: { sale: { select: { invoiceNo: true } } } },
            },
          },
        },
      }),
      prisma.purchase.count({ where }),
      prisma.purchase.aggregate({ where, _sum: { totalPrice: true, totalWeight: true, totalQty: true } }),
    ]);

    res.json({
      success: true,
      data: rows,
      meta: { page, pageSize, total },
      summary: {
        totalTransactions: total,
        totalAmount: agg._sum.totalPrice ?? 0,
        totalWeight: agg._sum.totalWeight ?? 0,
        totalQty: agg._sum.totalQty ?? 0,
      },
    });
  })
);
