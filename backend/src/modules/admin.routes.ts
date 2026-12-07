import { Router } from "express";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { getReadBranchId } from "../middleware/branch";
import { requirePermission } from "../middleware/rbac";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { optStr, parsePaging } from "./crud";

export const adminRouter = Router();

/* ============================== MANAJEMEN CABANG ============================== */
const branchBody = z.object({
  code: z.string().trim().min(1, "Kode cabang wajib diisi").max(20).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(1, "Nama cabang wajib diisi").max(150),
  address: optStr(2000),
  phone: optStr(30),
  isActive: z.coerce.boolean().default(true),
});

adminRouter.get(
  "/branches",
  requirePermission("/admin/cabang", "/admin/pengguna"),
  asyncHandler(async (_req, res) => {
    const rows = await prisma.branch.findMany({
      orderBy: { code: "asc" },
      include: { _count: { select: { users: true, items: true, sales: true } } },
    });
    res.json({ success: true, data: rows });
  })
);

adminRouter.post(
  "/branches",
  requirePermission("/admin/cabang"),
  validate({ body: branchBody }),
  asyncHandler(async (req, res) => {
    const row = await prisma.branch.create({ data: req.body });
    res.status(201).json({ success: true, data: row });
  })
);

adminRouter.put(
  "/branches/:id",
  requirePermission("/admin/cabang"),
  validate({ body: branchBody }),
  asyncHandler(async (req, res) => {
    const row = await prisma.branch.update({ where: { id: String(req.params.id) }, data: req.body });
    res.json({ success: true, data: row });
  })
);

adminRouter.delete(
  "/branches/:id",
  requirePermission("/admin/cabang"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const b = await prisma.branch.findUniqueOrThrow({
      where: { id },
      include: { _count: { select: { users: true, items: true, sales: true, purchases: true } } },
    });
    const used = b._count.users + b._count.items + b._count.sales + b._count.purchases;
    if (used > 0) throw new HttpError(409, "Cabang masih memiliki data pengguna, stok, atau transaksi");
    await prisma.branch.delete({ where: { id } });
    res.json({ success: true });
  })
);

/* ============================== MANAJEMEN MENU ============================== */
const menuBody = z.object({
  parentId: z.string().optional().nullable().transform((v) => v || null),
  name: z.string().trim().min(1, "Nama menu wajib diisi").max(100),
  icon: optStr(50),
  path: optStr(191),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.coerce.boolean().default(true),
});

adminRouter.get(
  "/menus",
  requirePermission("/admin/menu", "/admin/role"),
  asyncHandler(async (_req, res) => {
    const rows = await prisma.menu.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { parent: { select: { id: true, name: true } } },
    });
    res.json({ success: true, data: rows });
  })
);

adminRouter.post(
  "/menus",
  requirePermission("/admin/menu"),
  validate({ body: menuBody }),
  asyncHandler(async (req, res) => {
    const row = await prisma.menu.create({ data: req.body });
    res.status(201).json({ success: true, data: row });
  })
);

adminRouter.put(
  "/menus/:id",
  requirePermission("/admin/menu"),
  validate({ body: menuBody }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (req.body.parentId === id) throw new HttpError(422, "Menu tidak boleh menjadi induk dirinya sendiri");
    const row = await prisma.menu.update({ where: { id }, data: req.body });
    res.json({ success: true, data: row });
  })
);

adminRouter.delete(
  "/menus/:id",
  requirePermission("/admin/menu"),
  asyncHandler(async (req, res) => {
    await prisma.menu.delete({ where: { id: String(req.params.id) } });
    res.json({ success: true });
  })
);

/* ============================== MANAJEMEN ROLE ============================== */
const roleBody = z.object({
  code: z.string().trim().min(1, "Kode role wajib diisi").max(30).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(1, "Nama role wajib diisi").max(100),
  menuIds: z.array(z.string()).default([]),
});

adminRouter.get(
  "/roles",
  requirePermission("/admin/role", "/admin/pengguna"),
  asyncHandler(async (_req, res) => {
    const rows = await prisma.role.findMany({
      orderBy: { code: "asc" },
      include: { _count: { select: { users: true, menus: true } }, menus: { select: { menuId: true } } },
    });
    const data = rows.map(({ _count, menus, ...r }) => ({
      ...r,
      userCount: _count.users,
      menuCount: _count.menus,
      menuIds: menus.map((m) => m.menuId),
    }));
    res.json({ success: true, data });
  })
);

adminRouter.post(
  "/roles",
  requirePermission("/admin/role"),
  validate({ body: roleBody }),
  asyncHandler(async (req, res) => {
    const { code, name, menuIds } = req.body as z.infer<typeof roleBody>;
    const role = await prisma.$transaction(async (tx) => {
      const created = await tx.role.create({ data: { code, name } });
      if (menuIds.length) {
        await tx.roleMenu.createMany({ data: menuIds.map((menuId) => ({ roleId: created.id, menuId })), skipDuplicates: true });
      }
      return created;
    });
    res.status(201).json({ success: true, data: role });
  })
);

adminRouter.put(
  "/roles/:id",
  requirePermission("/admin/role"),
  validate({ body: roleBody }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const { code, name, menuIds } = req.body as z.infer<typeof roleBody>;
    const role = await prisma.$transaction(async (tx) => {
      const cur = await tx.role.findUniqueOrThrow({ where: { id } });
      const nextCode = cur.code === "SUPERADMIN" ? "SUPERADMIN" : code;
      const updated = await tx.role.update({ where: { id }, data: { code: nextCode, name } });
      await tx.roleMenu.deleteMany({ where: { roleId: id } });
      if (menuIds.length) {
        await tx.roleMenu.createMany({ data: menuIds.map((menuId) => ({ roleId: id, menuId })), skipDuplicates: true });
      }
      return updated;
    });
    res.json({ success: true, data: role });
  })
);

adminRouter.delete(
  "/roles/:id",
  requirePermission("/admin/role"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const role = await prisma.role.findUniqueOrThrow({ where: { id }, include: { _count: { select: { users: true } } } });
    if (role.code === "SUPERADMIN") throw new HttpError(409, "Role SUPERADMIN tidak dapat dihapus");
    if (role._count.users > 0) throw new HttpError(409, "Role masih digunakan oleh pengguna");
    await prisma.role.delete({ where: { id } });
    res.json({ success: true });
  })
);

/* ============================== MANAJEMEN PENGGUNA ============================== */
const userSelect = {
  id: true,
  name: true,
  email: true,
  roleId: true,
  branchId: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
};

adminRouter.get(
  "/users",
  requirePermission("/admin/pengguna"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const branchId = getReadBranchId(req);
    const where: Prisma.UserWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(q ? { OR: [{ name: { contains: q } }, { email: { contains: q } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.user.findMany({ where, select: userSelect, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.user.count({ where }),
    ]);
    res.json({ success: true, data: rows, meta: { page, pageSize, total } });
  })
);

const createUserBody = z.object({
  name: z.string().trim().min(1, "Nama wajib diisi").max(100),
  email: z.string().trim().email("Format email tidak valid").max(191),
  password: z.string().min(6, "Password minimal 6 karakter"),
  roleId: z.string().min(1, "Role wajib dipilih"),
  branchId: z.string().optional().nullable().transform((v) => v || null),
});

adminRouter.post(
  "/users",
  requirePermission("/admin/pengguna"),
  validate({ body: createUserBody }),
  asyncHandler(async (req, res) => {
    const { name, email, password, roleId, branchId } = req.body as z.infer<typeof createUserBody>;
    const row = await prisma.user.create({
      data: { name, email, password: await bcrypt.hash(password, 10), roleId, branchId },
      select: userSelect,
    });
    res.status(201).json({ success: true, data: row });
  })
);

const updateUserBody = z.object({
  name: z.string().trim().min(1, "Nama wajib diisi").max(100),
  email: z.string().trim().email("Format email tidak valid").max(191),
  roleId: z.string().min(1, "Role wajib dipilih"),
  branchId: z.string().optional().nullable().transform((v) => v || null),
});

adminRouter.put(
  "/users/:id",
  requirePermission("/admin/pengguna"),
  validate({ body: updateUserBody }),
  asyncHandler(async (req, res) => {
    const row = await prisma.user.update({ where: { id: String(req.params.id) }, data: req.body, select: userSelect });
    res.json({ success: true, data: row });
  })
);

adminRouter.patch(
  "/users/:id/password",
  requirePermission("/admin/pengguna"),
  validate({ body: z.object({ password: z.string().min(6, "Password minimal 6 karakter") }) }),
  asyncHandler(async (req, res) => {
    await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { password: await bcrypt.hash(req.body.password, 10) },
    });
    res.json({ success: true });
  })
);

adminRouter.delete(
  "/users/:id",
  requirePermission("/admin/pengguna"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (id === req.user!.id) throw new HttpError(409, "Tidak dapat menghapus akun sendiri");
    await prisma.user.delete({ where: { id } });
    res.json({ success: true });
  })
);

/* ============================== LOG AKSES ============================== */
adminRouter.get(
  "/audit-logs",
  requirePermission("/admin/log-akses"),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const { page, pageSize } = parsePaging(req.query);
    const action = z.enum(["LOGIN", "LOGOUT", "CREATE", "UPDATE", "DELETE", "OTHER"]).safeParse(req.query.action);
    const branchId = getReadBranchId(req);
    const where: Prisma.AuditLogWhereInput = {
      ...(branchId ? { branchId } : {}),
      ...(action.success ? { action: action.data } : {}),
      ...(q
        ? {
            OR: [
              { module: { contains: q } },
              { recordId: { contains: q } },
              { user: { name: { contains: q } } },
              { user: { email: { contains: q } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          user: { select: { id: true, name: true, email: true } },
          branch: { select: { code: true, name: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);
    res.json({ success: true, data: rows, meta: { page, pageSize, total } });
  })
);
