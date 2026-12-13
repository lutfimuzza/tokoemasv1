import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { createApp } from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";

const execFileAsync = promisify(execFile);

function resolveBackendDir() {
  const candidates = [
    path.resolve(__dirname, "../.."),
    path.resolve(__dirname, ".."),
    process.cwd(),
  ];
  return candidates.find((d) => fs.existsSync(path.join(d, "prisma/schema.prisma"))) ?? candidates[0];
}

async function ensureDatabaseReady() {
  const shouldAutoPush = process.env.AUTO_DB_PUSH !== "false" &&
    (process.env.NODE_ENV === "production" || process.env.AUTO_DB_PUSH === "true");

  if (!shouldAutoPush) {
    try {
      await ensureNewMenus();
      console.log("Sinkronisasi menu otomatis selesai.");
    } catch (err: any) {
      console.error("Gagal seed/sinkronisasi menu otomatis:", err?.stderr || err?.stdout || err);
    }
    return;
  }

  const backendDir = resolveBackendDir();
  const prismaBin = path.join(backendDir, "node_modules/prisma/build/index.js");
  const tsxBin = path.join(backendDir, "node_modules/tsx/dist/cli.mjs");

  try {
    if (fs.existsSync(prismaBin)) {
      console.log("Menjalankan prisma db push otomatis...");
      await execFileAsync(process.execPath, [prismaBin, "db", "push", "--skip-generate"], {
        cwd: backendDir,
      });
    }
  } catch (err: any) {
    console.error("Gagal prisma db push otomatis:", err?.stderr || err?.stdout || err);
  }

  try {
    const userCount = await prisma.user.count();
    if (userCount === 0 && fs.existsSync(tsxBin)) {
      console.log("Database masih kosong, menjalankan seed awal...");
      await execFileAsync(process.execPath, [tsxBin, path.join(backendDir, "prisma/seed.ts")], {
        cwd: backendDir,
      });
    } else {
      await ensureNewMenus();
    }
    console.log("Sinkronisasi database otomatis selesai.");
  } catch (err: any) {
    console.error("Gagal seed/sinkronisasi menu otomatis:", err?.stderr || err?.stdout || err);
  }
}

async function ensureNewMenus() {
  const ensureChild = async (parentName: string, parentIcon: string, parentOrder: number, name: string, icon: string, pathVal: string, sortOrder: number) => {
    let parent = await prisma.menu.findFirst({ where: { parentId: null, name: parentName } });
    if (!parent) {
      parent = await prisma.menu.create({ data: { name: parentName, icon: parentIcon, path: null, sortOrder: parentOrder } });
    }
    let child = await prisma.menu.findFirst({ where: { path: pathVal } });
    if (!child) {
      child = await prisma.menu.create({ data: { name, icon, path: pathVal, parentId: parent.id, sortOrder } });
      const superRole = await prisma.role.findUnique({ where: { code: "SUPERADMIN" } });
      if (superRole) {
        await prisma.roleMenu.createMany({ data: [{ roleId: superRole.id, menuId: child.id }], skipDuplicates: true });
      }
    }
  };

  const ensureTop = async (name: string, icon: string, pathVal: string, sortOrder: number) => {
    const superRole = await prisma.role.findUnique({ where: { code: "SUPERADMIN" } });
    const existing = await prisma.menu.findFirst({ where: { path: pathVal } });
    if (existing) {
      if (existing.parentId !== null) {
        await prisma.menu.update({ where: { id: existing.id }, data: { parentId: null, name, icon, sortOrder } });
      }
      return;
    }
    const created = await prisma.menu.create({ data: { name, icon, path: pathVal, parentId: null, sortOrder } });
    if (superRole) {
      await prisma.roleMenu.createMany({ data: [{ roleId: superRole.id, menuId: created.id }], skipDuplicates: true });
    }
  };

  await ensureChild("Transaksi", "Receipt", 30, "Transaksi Web", "Globe", "/penjualan/web", 30);
  await ensureTop("Layanan", "Wrench", "/layanan", 35);
  await ensureChild("Keuangan", "Landmark", 58, "Ringkasan Keuangan", "Wallet", "/keuangan/ringkasan", 10);
  await ensureChild("Keuangan", "Landmark", 58, "Arus Kas", "ArrowLeftRight", "/keuangan/arus-kas", 20);
  await ensureChild("Keuangan", "Landmark", 58, "Histori Keuangan", "History", "/keuangan/histori", 25);
  const historyMenu = await prisma.menu.findFirst({ where: { path: "/keuangan/histori" }, select: { id: true } });
  if (historyMenu) {
    const financeRoleMenus = await prisma.roleMenu.findMany({
      where: { menu: { path: { in: ["/keuangan/ringkasan", "/keuangan/arus-kas"] } } },
      select: { roleId: true },
    });
    const financeRoleIds = [...new Set(financeRoleMenus.map(({ roleId }) => roleId))];
    await prisma.roleMenu.createMany({
      data: financeRoleIds.map((roleId) => ({ roleId, menuId: historyMenu.id })),
      skipDuplicates: true,
    });
  }
  await ensureChild("Keuangan", "Landmark", 58, "Buka / Tutup Kasir", "Receipt", "/keuangan/kasir", 30);
  await ensureChild("Inventori", "Gem", 40, "Kelola Cucian", "Sparkles", "/inventori/cucian", 25);
  await ensureChild("Inventori", "Gem", 40, "Data Lebur", "Flame", "/inventori/lebur", 28);
  await ensureChild("Inventori", "Gem", 40, "Histori Barang", "History", "/inventori/histori", 30);
  await ensureChild("CRM", "Users", 50, "WhatsApp Template", "MessageSquareText", "/crm/whatsapp-template", 40);
  await ensureChild("CMS", "Globe", 55, "Pengaturan Front Store", "SlidersHorizontal", "/cms/pengaturan", 10);
  await ensureChild("CMS", "Globe", 55, "Banner", "Image", "/cms/banner", 20);
  await ensureChild("CMS", "Globe", 55, "Produk", "Package", "/cms/produk", 30);
  await ensureChild("Data Master", "Database", 60, "Jenis Layanan", "Wrench", "/master/jenis-layanan", 35);

  const stCount = await prisma.serviceType.count();
  if (stCount === 0) {
    for (const [code, name] of [["PRW", "Perawatan"], ["PRB", "Perbaikan"], ["CUC", "Cuci"]]) {
      await prisma.serviceType.upsert({ where: { code }, update: {}, create: { code, name } });
    }
  }
}

function resolveFrontendDir() {
  const candidates = [
    path.resolve(__dirname, "../../frontend-app"),
    path.resolve(process.cwd(), "frontend-app"),
    path.resolve(__dirname, "../../../frontend"),
    path.resolve(process.cwd(), "../frontend"),
    path.resolve(process.cwd(), "frontend"),
  ];
  return candidates.find((d) => fs.existsSync(path.join(d, ".next"))) ?? candidates[0];
}

async function start() {
  let nextHandler: any;

  if (process.env.SERVE_FRONTEND === "true") {
    const frontendDir = resolveFrontendDir();
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const next = require(path.join(frontendDir, "node_modules/next"));
      const nextApp = next({ dev: false, dir: frontendDir });
      await nextApp.prepare();
      nextHandler = nextApp.getRequestHandler();
      console.log("Frontend Next.js siap dilayani dari Express:", frontendDir);
    } catch (err) {
      console.error("Gagal memuat Frontend Next.js dari", frontendDir, err);
    }
  }

  const app = createApp(nextHandler);
  const server = app.listen(env.PORT, () => {
    console.log(`Server berjalan di http://localhost:${env.PORT}`);
    void ensureDatabaseReady();
  });

  const shutdown = async () => {
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err) => {
  console.error("Gagal menjalankan server:", err);
  process.exit(1);
});
