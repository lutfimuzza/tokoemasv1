# Aplikasi Manajemen Toko Emas (Perhiasan & Logam Mulia)

Aplikasi web manajemen **Toko Emas** berskala produksi dengan arsitektur monorepo sederhana (`/backend` dan `/frontend`), responsif untuk desktop, tablet, dan mobile (siap PWA), serta mendukung multi-cabang.

---

## Fitur Utama

- **Multi-Cabang:**
  - Data **Customer & Jenis Konsumen** bersifat global (terintegrasi lintas cabang).
  - **Stok Barang, Mutasi, Penjualan, Pembelian, Pengguna, dan Log Akses** terisolasi per cabang.
  - **Superadmin** dapat berpindah cabang atau melihat **Semua Cabang** langsung dari header.
- **POS (Point of Sale) 4 Mode:**
  - **Penjualan:** Harga jual otomatis dari Master Kadar + ongkos default per gram (dapat diedit), foto barang langsung via webcam / kamera HP (Real Pict), modal pembayaran (metode bayar, bank, dibayar, kembalian, catatan), dan cetak nota.
  - **Buyback:** Cari/scan nomor faktur penjualan lama untuk verifikasi item, kadar, dan sisa qty yang bisa di-buyback.
  - **Pembelian Lain:** Pembelian barang luar / tanpa nota toko.
  - **Pembelian Supplier:** Pembelian barang baru maupun restok barang existing dari supplier, dilengkapi peringatan otomatis jika harga beli melebihi harga jual kadar saat ini.
- **Cetak Nota Fleksibel:**
  - **Nota 2 Rangkap:** Nota Konsumen (dengan Foto Data Barang & Foto Real Pict) + Nota Rekap Toko (rincian saja). Mendukung Printer Biasa (`A4`, `A5`, `Letter`, `Half-Letter`) dan Printer Thermal (`58mm`, `80mm`).
  - **Nota Custom:** Cetak isi data ke kertas template pre-printed (1 slip per barang) dengan kalibrasi ukuran kertas & offset posisi (mm) + Live Preview.
- **Inventori & Auto-Merge:**
  - Kode barang otomatis (`[Kode Kadar][Kode Jenis][Nomor Unik]`).
  - Pengelolaan status barang (`READY`, `CUCI_POLES`, `LEBUR`) dengan pencatatan **penyusutan (susut)** berat saat selesai cuci/poles dan **auto-merge** kembali ke stok etalase jika beratnya sama.
- **Laporan Transaksi (2 Tampilan):**
  - **Daftar Penjualan / Pembelian:** Modal detail transaksi.
  - **Ringkasan Penjualan / Pembelian:** Accordion row + kartu ringkasan sesuai filter aktif (Total Transaksi, Total Jenis Pembayaran, Total Pembayaran / Pembelian) & filter metode pembayaran.
- **CRM:**
  - Manajemen Customer, auto-generate **Nomor Member**, **Kartu Member Digital** (QR Code siap unduh PNG & cetak), riwayat transaksi lengkap per customer (Penjualan, Buyback, Pembelian Lain), serta placeholder WhatsApp Member.
- **Data Master & Pengaturan:**
  - 7 Data Master (Kadar + Update Harga Harian 1 klik, Jenis Konsumen, Jenis Barang, Jenis Pembelian, Supplier, Jenis Pembayaran, Bank).
  - Pengaturan Toko (logo sidebar, logo login, favicon, nama & kontak dinamis) dan Pengaturan Printer & Nota.
- **Keamanan & Administrasi:**
  - Autentikasi JWT + Auth.js v5, RBAC dinamis (Manajemen Menu, Role dengan checkbox hak akses, Pengguna + reset password), dan Log Akses (Audit Trail otomatis).

---

## Tech Stack

- **Backend (`/backend`):** Node.js, Express.js, TypeScript, Prisma ORM, MySQL 8 / MariaDB 10.4+, Zod, JWT, bcryptjs, Multer, Sharp.
- **Frontend (`/frontend`):** Next.js 15 (App Router), TypeScript, Tailwind CSS v4, Lucide React, React Hook Form + Zod, Sonner, `next-themes`, Auth.js (NextAuth v5), `qrcode`, PWA (`manifest.ts` & `sw.js`).

---

## Struktur Proyek

```text
tokoemas/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── seed.ts
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── modules/
│   │   └── utils/
│   └── uploads/
└── frontend/
    ├── public/
    └── src/
        ├── app/
        ├── components/
        └── lib/
```

---

## Cara Menjalankan (Local Development)

### 1. Persiapan Database
Pastikan **MySQL 8** atau **MariaDB** (mis. via XAMPP) sudah berjalan.

### 2. Backend (`/backend`)
```powershell
cd backend
npm install
copy .env.example .env
```
Sesuaikan `DATABASE_URL` dan `JWT_SECRET` di `backend/.env`, contoh untuk XAMPP:
```env
DATABASE_URL="mysql://root:@127.0.0.1:3306/tokoemas"
```
Lalu jalankan migrasi, seeder, dan server:
```powershell
npx prisma migrate dev --name init
npm run seed
npm run dev
```
Server API berjalan di `http://localhost:4000` (cek `http://localhost:4000/api/health`).

### 3. Frontend (`/frontend`)
Buka terminal baru:
```powershell
cd frontend
npm install --legacy-peer-deps
copy .env.example .env.local
npm run dev
```
Aplikasi web berjalan di `http://localhost:3000`.

### Akun Default (Seeder)
- **Email:** `admin@tokoemas.local`
- **Password:** `Admin123!`

---

## Build Production
```powershell
# Backend
cd backend
npm run build
npm start

# Frontend
cd frontend
npm run build
npm start
```
