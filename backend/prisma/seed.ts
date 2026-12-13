import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type M = { name: string; icon: string; path?: string; children?: { name: string; icon: string; path: string }[] };

const MENUS: M[] = [
  { name: "Dashboard", icon: "LayoutDashboard", path: "/dashboard" },
  { name: "POS", icon: "ShoppingCart", path: "/pos" },
  {
    name: "Transaksi", icon: "Receipt",
    children: [
      { name: "Daftar Penjualan", icon: "List", path: "/penjualan/daftar" },
      { name: "Ringkasan Penjualan", icon: "ListTree", path: "/penjualan/ringkasan" },
      { name: "Transaksi Web", icon: "Globe", path: "/penjualan/web" },
      { name: "Daftar Pembelian", icon: "ListOrdered", path: "/pembelian/daftar" },
      { name: "Ringkasan Pembelian", icon: "ListTree", path: "/pembelian/ringkasan" },
    ],
  },
  { name: "Layanan", icon: "Wrench", path: "/layanan" },
  {
    name: "Inventori", icon: "Gem",
    children: [
      { name: "Stok Barang", icon: "Package", path: "/inventori/stok" },
      { name: "Kelola Barang", icon: "ArrowLeftRight", path: "/inventori/kelola" },
      { name: "Kelola Cucian", icon: "Sparkles", path: "/inventori/cucian" },
      { name: "Data Lebur", icon: "Flame", path: "/inventori/lebur" },
      { name: "Histori Barang", icon: "History", path: "/inventori/histori" },
    ],
  },
  {
    name: "CRM", icon: "Users",
    children: [
      { name: "Customer", icon: "UserRound", path: "/crm/customer" },
      { name: "Kartu Member", icon: "IdCard", path: "/crm/kartu-member" },
      { name: "WhatsApp Member", icon: "MessageCircle", path: "/crm/whatsapp" },
      { name: "WhatsApp Template", icon: "MessageSquareText", path: "/crm/whatsapp-template" },
    ],
  },
  {
    name: "CMS", icon: "Globe",
    children: [
      { name: "Pengaturan Front Store", icon: "SlidersHorizontal", path: "/cms/pengaturan" },
      { name: "Banner", icon: "Image", path: "/cms/banner" },
      { name: "Produk", icon: "Package", path: "/cms/produk" },
    ],
  },
  {
    name: "Keuangan", icon: "Landmark",
    children: [
      { name: "Ringkasan Keuangan", icon: "Wallet", path: "/keuangan/ringkasan" },
      { name: "Arus Kas", icon: "ArrowLeftRight", path: "/keuangan/arus-kas" },
      { name: "Histori Keuangan", icon: "History", path: "/keuangan/histori" },
      { name: "Buka / Tutup Kasir", icon: "Receipt", path: "/keuangan/kasir" },
    ],
  },
  {
    name: "Data Master", icon: "Database",
    children: [
      { name: "Kadar", icon: "Percent", path: "/master/kadar" },
      { name: "Jenis Konsumen", icon: "Users", path: "/master/jenis-konsumen" },
      { name: "Jenis Barang", icon: "Tags", path: "/master/jenis-barang" },
      { name: "Jenis Layanan", icon: "Wrench", path: "/master/jenis-layanan" },
      { name: "Jenis Pembelian", icon: "ShoppingBag", path: "/master/jenis-pembelian" },
      { name: "Supplier", icon: "Truck", path: "/master/supplier" },
      { name: "Jenis Pembayaran", icon: "Wallet", path: "/master/jenis-pembayaran" },
      { name: "Bank", icon: "Landmark", path: "/master/bank" },
    ],
  },
  {
    name: "Pengaturan", icon: "Settings",
    children: [
      { name: "Pengaturan Toko", icon: "Store", path: "/pengaturan/toko" },
      { name: "Printer & Nota", icon: "Printer", path: "/pengaturan/printer" },
    ],
  },
  {
    name: "Administrasi", icon: "ShieldCheck",
    children: [
      { name: "Manajemen Cabang", icon: "Building2", path: "/admin/cabang" },
      { name: "Manajemen Menu", icon: "Menu", path: "/admin/menu" },
      { name: "Manajemen Role", icon: "KeyRound", path: "/admin/role" },
      { name: "Manajemen Pengguna", icon: "UserCog", path: "/admin/pengguna" },
      { name: "Log Akses", icon: "ScrollText", path: "/admin/log-akses" },
    ],
  },
];

async function main() {
  // Menu (idempotent berdasarkan path / nama parent)
  // Layanan kini menu utama (bukan anak Transaksi): hapus entri lama di bawah Transaksi
  await prisma.menu.deleteMany({ where: { path: "/layanan", parentId: { not: null } } });

  let order = 0;
  const allMenuIds: string[] = [];
  const kasirPaths = ["/dashboard", "/pos", "/penjualan/daftar", "/penjualan/ringkasan", "/penjualan/web", "/pembelian/daftar",
    "/pembelian/ringkasan", "/layanan", "/keuangan/kasir", "/inventori/stok", "/crm/customer", "/crm/kartu-member"];
  for (const m of MENUS) {
    let parent = await prisma.menu.findFirst({ where: { parentId: null, name: m.name } });
    const pdata = { name: m.name, icon: m.icon, path: m.path ?? null, sortOrder: ++order * 10 };
    parent = parent
      ? await prisma.menu.update({ where: { id: parent.id }, data: pdata })
      : await prisma.menu.create({ data: pdata });
    if (m.path) allMenuIds.push(parent.id);
    let co = 0;
    for (const c of m.children ?? []) {
      const ex = await prisma.menu.findFirst({ where: { parentId: parent.id, path: c.path } });
      const cdata = { name: c.name, icon: c.icon, path: c.path, parentId: parent.id, sortOrder: ++co * 10 };
      const menu = ex
        ? await prisma.menu.update({ where: { id: ex.id }, data: cdata })
        : await prisma.menu.create({ data: cdata });
      allMenuIds.push(menu.id);
    }
  }

  // Role
  const superRole = await prisma.role.upsert({
    where: { code: "SUPERADMIN" }, update: {}, create: { code: "SUPERADMIN", name: "Super Admin" },
  });
  const adminRole = await prisma.role.upsert({
    where: { code: "ADMIN" }, update: {}, create: { code: "ADMIN", name: "Admin Toko" },
  });
  const kasirRole = await prisma.role.upsert({
    where: { code: "KASIR" }, update: {}, create: { code: "KASIR", name: "Kasir" },
  });
  const menus = await prisma.menu.findMany({ where: { path: { not: null } } });
  const assign = async (roleId: string, ids: string[]) => {
    await prisma.roleMenu.deleteMany({ where: { roleId } });
    await prisma.roleMenu.createMany({ data: ids.map((menuId) => ({ roleId, menuId })), skipDuplicates: true });
  };
  await assign(superRole.id, menus.map((m) => m.id));
  await assign(adminRole.id, menus.filter((m) => !m.path!.startsWith("/admin/")).map((m) => m.id));
  await assign(kasirRole.id, menus.filter((m) => kasirPaths.includes(m.path!)).map((m) => m.id));

  // Cabang default & backfill data lama
  const pusat = await prisma.branch.upsert({
    where: { code: "PUSAT" },
    update: {},
    create: { code: "PUSAT", name: "Cabang Pusat", address: "Jl. Contoh No. 1", phone: "08123456789" },
  });
  await Promise.all([
    prisma.item.updateMany({ where: { branchId: null }, data: { branchId: pusat.id } }),
    prisma.stockMovement.updateMany({ where: { branchId: null }, data: { branchId: pusat.id } }),
    prisma.sale.updateMany({ where: { branchId: null }, data: { branchId: pusat.id } }),
    prisma.purchase.updateMany({ where: { branchId: null }, data: { branchId: pusat.id } }),
    prisma.user.updateMany({ where: { branchId: null, roleId: { not: superRole.id } }, data: { branchId: pusat.id } }),
  ]);

  // Superadmin
  const email = process.env.SEED_ADMIN_EMAIL || "admin@tokoemas.local";
  const password = process.env.SEED_ADMIN_PASSWORD || "Admin123!";
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: { name: "Super Admin", email, password: await bcrypt.hash(password, 10), roleId: superRole.id },
  });

  // Pengaturan default
  await prisma.storeSetting.upsert({
    where: { id: 1 }, update: {},
    create: {
      id: 1,
      name: "Toko Emas",
      address: "Jl. Contoh No. 1",
      phone: "08123456789",
      waTemplate:
        "Halo {storeName}, saya ingin konfirmasi pesanan web:\nNo. Order: {orderNo}\nNama: {customerName}\nNo. HP: {customerPhone}\n\nDaftar Barang:\n{items}\n\nEstimasi Total: {total}\nCatatan: {note}",
    },
  });
  await prisma.printerSetting.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });

  // Master contoh
  const purities = [
    { code: "24K", percent: 99.99, sellPrice: 1500000 },
    { code: "22K", percent: 91.6, sellPrice: 1400000 },
    { code: "18K", percent: 75, sellPrice: 1150000 },
    { code: "16K", percent: 66.6, sellPrice: 1000000 },
  ];
  for (const p of purities) await prisma.purity.upsert({ where: { code: p.code }, update: {}, create: p });

  for (const c of [
    { code: "VVIP", name: "VVIP", isMember: true },
    { code: "VIP", name: "VIP", isMember: true },
    { code: "UMUM", name: "Umum", isMember: false },
  ]) await prisma.customerType.upsert({ where: { code: c.code }, update: {}, create: c });

  for (const [code, name] of [["CC", "Cincin"], ["KL", "Kalung"], ["GL", "Gelang"], ["AT", "Anting"], ["LM", "Logam Mulia"]])
    await prisma.itemType.upsert({ where: { code }, update: {}, create: { code, name } });

  for (const [code, name] of [["PRW", "Perawatan"], ["PRB", "Perbaikan"], ["CUC", "Cuci"]])
    await prisma.serviceType.upsert({ where: { code }, update: {}, create: { code, name } });

  for (const t of [
    { code: "BB", name: "Pembelian Konsumen (Buyback)", mode: "BUYBACK" as const },
    { code: "PS", name: "Pembelian Supplier", mode: "SUPPLIER" as const },
    { code: "PL", name: "Pembelian Barang Luar", mode: "BARANG_LUAR" as const },
  ]) await prisma.purchaseType.upsert({ where: { code: t.code }, update: {}, create: t });

  for (const [i, [name, type]] of [["Tunai", "NON_BANK"], ["Transfer", "BANK"], ["Debit", "BANK"], ["QRIS", "NON_BANK"]].entries()) {
    const code = `PAY-${String(i + 1).padStart(3, "0")}`;
    await prisma.paymentMethod.upsert({
      where: { code }, update: {}, create: { code, name, type: type as "BANK" | "NON_BANK" },
    });
  }

  console.log(`Seed selesai. Login: ${email} / ${password}`);
}

main().finally(() => prisma.$disconnect());
