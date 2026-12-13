import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { authenticate, AuthUser, signToken } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { asyncHandler, HttpError } from "../utils/http";
import { writeAudit } from "../utils/audit";

export const authRouter = Router();

async function buildAuthUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      branch: { select: { id: true, name: true } },
      role: { include: { menus: { include: { menu: true } } } },
    },
  });
  if (!user) throw new HttpError(401, "User tidak ditemukan");
  const menus = user.role.menus.map((rm) => rm.menu).filter((m) => m.isActive);
  const permissions = menus.map((m) => m.path).filter((p): p is string => !!p);
  const authUser: AuthUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    roleCode: user.role.code,
    branchId: user.branchId,
    branchName: user.branch?.name ?? null,
    permissions,
  };
  return { authUser, menus };
}

authRouter.post(
  "/login",
  validate({ body: z.object({ email: z.string().email(), password: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.password)))
      throw new HttpError(401, "Email atau password salah");
    const { authUser } = await buildAuthUser(user.id);
    await writeAudit({ userId: user.id, branchId: authUser.branchId, action: "LOGIN", module: "auth", ip: req.ip });
    res.json({ success: true, data: { accessToken: signToken(authUser), user: authUser } });
  })
);

authRouter.post(
  "/logout",
  authenticate,
  asyncHandler(async (req, res) => {
    await writeAudit({ userId: req.user!.id, branchId: req.user!.branchId, action: "LOGOUT", module: "auth", ip: req.ip });
    res.json({ success: true });
  })
);

/** Profil + menu hierarkis (untuk sidebar dinamis) */
authRouter.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const { authUser, menus } = await buildAuthUser(req.user!.id);
    const allowedIds = new Set(menus.map((m) => m.id));
    const all = await prisma.menu.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
    const isSuper = authUser.roleCode === "SUPERADMIN";
    const visible = all.filter((m) => isSuper || allowedIds.has(m.id));
    const parentsNeeded = new Set(visible.map((m) => m.parentId).filter(Boolean));
    const list = all.filter((m) => visible.includes(m) || parentsNeeded.has(m.id));
    const tree = list
      .filter((m) => !m.parentId)
      .map((p) => ({ ...p, children: list.filter((c) => c.parentId === p.id) }));
    const branches =
      isSuper || !authUser.branchId
        ? await prisma.branch.findMany({ where: { isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } })
        : [];
    res.json({ success: true, data: { user: authUser, menus: tree, branches } });
  })
);
