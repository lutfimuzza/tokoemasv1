import { assetUrl, type StoreInfo } from "@/lib/api";
import { gram, rupiah } from "@/lib/format";

export interface PrinterConfig {
  type: "STANDARD" | "THERMAL";
  paperSize: "A4" | "A5" | "LETTER" | "HALF_LETTER" | "58MM" | "80MM";
  header?: string | null;
  footer?: string | null;
  showLogo: boolean;
  showPurity: boolean;
  showLabor?: boolean;
  showDiscount?: boolean;
  showItemPhoto: boolean;
  showSignature: boolean;
  customWidthMm?: number;
  customHeightMm?: number;
  customOffsetX?: number;
  customOffsetY?: number;
}

export interface PrintableSale {
  invoiceNo: string;
  date: string;
  subtotal: string | number;
  discount: string | number;
  total: string | number;
  paidAmount?: string | number;
  note?: string | null;
  customer?: { name: string; memberNo?: string | null } | null;
  user?: { name: string } | null;
  paymentMethod?: { name: string } | null;
  bank?: { name: string } | null;
  items: {
    series: string;
    itemCode: string;
    purityCode: string;
    image?: string | null; // real pict saat dijual
    weight: string | number;
    qty: number;
    pricePerGram: string | number;
    labor: string | number;
    discount: string | number;
    total: string | number;
    item?: { image?: string | null; itemType?: { name: string } | null } | null; // item.image = foto data barang
  }[];
}

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function renderCopy(
  kind: "KONSUMEN" | "TOKO",
  sale: PrintableSale,
  store: StoreInfo,
  cfg: PrinterConfig
): string {
  const isConsumer = kind === "KONSUMEN";
  const showItemPhoto = isConsumer && cfg.showItemPhoto;
  const showLabor = cfg.showLabor ?? true;
  const showDiscount = cfg.showDiscount ?? true;
  const logo = cfg.showLogo ? assetUrl(store.sidebarLogo) : undefined;
  const dt = new Date(sale.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
  const customerLabel = sale.customer
    ? `${sale.customer.name}${sale.customer.memberNo ? ` (${sale.customer.memberNo})` : ""}`
    : "Umum";
  const payLabel = `${sale.paymentMethod?.name ?? "-"}${sale.bank?.name ? ` · ${sale.bank.name}` : ""}`;

  // Foto real pict saat dijual (hanya di Nota Konsumen, ditampilkan setelah Total)
  const realPicts = isConsumer
    ? sale.items
        .map((it) => ({ series: it.series, code: it.itemCode, url: assetUrl(it.image) }))
        .filter((x): x is { series: string; code: string; url: string } => !!x.url)
    : [];

  if (cfg.type === "THERMAL") {
    const itemsHtml = sale.items
      .map((it) => {
        const catalogPhoto = showItemPhoto ? assetUrl(it.item?.image) : undefined;
        return `
        <div class="t-item">
          ${catalogPhoto ? `<img src="${esc(catalogPhoto)}" class="t-img" />` : ""}
          <div class="t-info">
            <div class="b">${esc(it.series)}</div>
            <div class="muted">${esc(it.itemCode)} · ${esc(gram(it.weight))} × ${it.qty}${cfg.showPurity ? ` · ${esc(it.purityCode)}` : ""}</div>
            <div class="muted">Harga/g: ${esc(rupiah(it.pricePerGram))}</div>
            ${showLabor && Number(it.labor) > 0 ? `<div class="muted">Ongkos: ${esc(rupiah(it.labor))}</div>` : ""}
            ${showDiscount && Number(it.discount) > 0 ? `<div class="muted">Diskon: -${esc(rupiah(it.discount))}</div>` : ""}
            <div class="r b">${esc(rupiah(it.total))}</div>
          </div>
        </div>`;
      })
      .join("");

    const realPictHtml = realPicts.length
      ? `<div class="dash-t py">
          <div class="b center" style="font-size:10px;margin-bottom:4px">FOTO BARANG (REAL PICT)</div>
          <div class="rp-grid-t">
            ${realPicts
              .map(
                (p) => `<div class="rp-card-t"><img src="${esc(p.url)}" /><div>${esc(p.series)}</div></div>`
              )
              .join("")}
          </div>
        </div>`
      : "";

    return `
    <div class="copy thermal ${cfg.paperSize === "58MM" ? "w58" : "w80"}">
      <div class="center dash-b pb">
        <div class="badge">${isConsumer ? "NOTA KONSUMEN" : "NOTA REKAP TOKO"}</div>
        ${logo ? `<img src="${esc(logo)}" class="logo" />` : ""}
        <div class="title">${esc(store.name)}</div>
        ${store.address ? `<div class="muted">${esc(store.address)}</div>` : ""}
        ${store.phone ? `<div class="muted">Telp: ${esc(store.phone)}</div>` : ""}
        ${isConsumer && cfg.header ? `<div class="italic mt1">${esc(cfg.header)}</div>` : ""}
      </div>
      <div class="dash-b py">
        <div class="row"><span>Faktur</span><span>${esc(sale.invoiceNo)}</span></div>
        <div class="row"><span>Tanggal</span><span>${esc(dt)}</span></div>
        <div class="row"><span>Kasir</span><span>${esc(sale.user?.name ?? "-")}</span></div>
        <div class="row"><span>Pembeli</span><span>${esc(customerLabel)}</span></div>
      </div>
      <div class="dash-b py">${itemsHtml}</div>
      <div class="py">
        <div class="row"><span>Subtotal</span><span>${esc(rupiah(sale.subtotal))}</span></div>
        ${showDiscount && Number(sale.discount) > 0 ? `<div class="row"><span>Diskon</span><span>-${esc(rupiah(sale.discount))}</span></div>` : ""}
        <div class="row b total"><span>TOTAL</span><span>${esc(rupiah(sale.total))}</span></div>
        ${
          Number(sale.paidAmount ?? 0) > 0
            ? `<div class="row muted"><span>Dibayar</span><span>${esc(rupiah(sale.paidAmount))}</span></div>
               <div class="row muted"><span>Kembalian</span><span>${esc(rupiah(Math.max(0, Number(sale.paidAmount) - Number(sale.total))))}</span></div>`
            : ""
        }
        <div class="row muted"><span>Metode</span><span>${esc(payLabel)}</span></div>
        ${sale.note ? `<div class="muted mt1">Catatan: ${esc(sale.note)}</div>` : ""}
      </div>
      ${realPictHtml}
      ${
        cfg.showSignature
          ? `<div class="sig-t"><div>Kasir<div class="line"></div></div><div>Pembeli<div class="line"></div></div></div>`
          : ""
      }
      ${isConsumer && cfg.footer ? `<div class="center dash-t pt muted">${esc(cfg.footer)}</div>` : ""}
    </div>`;
  }

  const rowsHtml = sale.items
    .map((it) => {
      const catalogPhoto = showItemPhoto ? assetUrl(it.item?.image) : undefined;
      return `
      <tr>
        ${showItemPhoto ? `<td>${catalogPhoto ? `<img src="${esc(catalogPhoto)}" class="s-img" />` : `<div class="s-img empty">-</div>`}</td>` : ""}
        <td><div class="b">${esc(it.series)}</div><div class="muted">${esc(it.itemCode)}${it.item?.itemType?.name ? ` · ${esc(it.item.itemType.name)}` : ""}</div></td>
        ${cfg.showPurity ? `<td>${esc(it.purityCode)}</td>` : ""}
        <td class="r">${esc(gram(it.weight))} × ${it.qty}</td>
        <td class="r">${esc(rupiah(it.pricePerGram))}</td>
        ${showLabor ? `<td class="r">${esc(rupiah(it.labor))}</td>` : ""}
        ${showDiscount ? `<td class="r">${esc(rupiah(it.discount))}</td>` : ""}
        <td class="r b">${esc(rupiah(it.total))}</td>
      </tr>`;
    })
    .join("");

    const realPictStandardHtml = realPicts.length
    ? `<div class="rp-box">
        <div class="b" style="font-size:11px;margin-bottom:8px">Foto Barang (Real Pict)</div>
        <div class="rp-grid">
          ${realPicts
            .map(
              (p) =>
                `<div class="rp-card"><img src="${esc(p.url)}" /><div class="muted">${esc(p.series)} (${esc(p.code)})</div></div>`
            )
            .join("")}
        </div>
      </div>`
    : "";

  return `
  <div class="copy standard">
    <div class="head">
      <div class="brand">
        ${logo ? `<img src="${esc(logo)}" class="logo-s" />` : ""}
        <div>
          <div class="title-s">${esc(store.name)}</div>
          ${store.address ? `<div class="muted">${esc(store.address)}</div>` : ""}
          ${store.phone ? `<div class="muted">Telp: ${esc(store.phone)}</div>` : ""}
        </div>
      </div>
      <div class="r">
        <div class="badge">${isConsumer ? "NOTA KONSUMEN" : "NOTA REKAP TOKO"}</div>
        <div class="b">${esc(sale.invoiceNo)}</div>
        <div class="muted">${esc(dt)}</div>
      </div>
    </div>
    ${isConsumer && cfg.header ? `<div class="note-box">${esc(cfg.header)}</div>` : ""}
    <div class="meta">
      <div><span class="muted">Konsumen:</span> <b>${esc(customerLabel)}</b></div>
      <div class="r"><span class="muted">Operator:</span> ${esc(sale.user?.name ?? "-")}</div>
      <div><span class="muted">Pembayaran:</span> ${esc(payLabel)}</div>
      <div class="r">${sale.note ? `<span class="muted">Catatan:</span> ${esc(sale.note)}` : ""}</div>
    </div>
    <table>
      <thead>
        <tr>
          ${showItemPhoto ? `<th>Foto</th>` : ""}
          <th>Barang</th>
          ${cfg.showPurity ? `<th>Kadar</th>` : ""}
          <th class="r">Berat</th>
          <th class="r">Harga/g</th>
          ${showLabor ? `<th class="r">Ongkos</th>` : ""}
          ${showDiscount ? `<th class="r">Diskon</th>` : ""}
          <th class="r">Total</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="summary">
      <div><span>Subtotal</span><span>${esc(rupiah(sale.subtotal))}</span></div>
      ${showDiscount && Number(sale.discount) > 0 ? `<div><span>Diskon</span><span>-${esc(rupiah(sale.discount))}</span></div>` : ""}
      <div class="grand"><span>Total</span><span>${esc(rupiah(sale.total))}</span></div>
      ${
        Number(sale.paidAmount ?? 0) > 0
          ? `<div class="muted"><span>Dibayar</span><span>${esc(rupiah(sale.paidAmount))}</span></div>
             <div class="muted"><span>Kembalian</span><span>${esc(rupiah(Math.max(0, Number(sale.paidAmount) - Number(sale.total))))}</span></div>`
          : ""
      }
    </div>
    ${realPictStandardHtml}
    ${
      cfg.showSignature
        ? `<div class="sig-s"><div>Hormat Kami,<div class="line">Kasir</div></div><div>Penerima,<div class="line">Konsumen</div></div></div>`
        : ""
    }
    ${isConsumer && cfg.footer ? `<div class="foot">${esc(cfg.footer)}</div>` : ""}
  </div>`;
}

const PAGE_CSS: Record<PrinterConfig["paperSize"], string> = {
  A4: "A4",
  A5: "A5",
  LETTER: "letter",
  HALF_LETTER: "140mm 216mm",
  "58MM": "58mm auto",
  "80MM": "80mm auto",
};

/** Cetak 2 rangkap nota (Nota Konsumen dengan foto + Nota Rekap Toko tanpa foto). */
export function printDualReceipt(sale: PrintableSale, store: StoreInfo, cfg: PrinterConfig) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("Pop-up diblokir browser. Izinkan pop-up untuk mencetak nota.");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Nota ${esc(sale.invoiceNo)}</title>
  <style>
    @page { size: ${PAGE_CSS[cfg.paperSize]}; margin: ${cfg.type === "THERMAL" ? "3mm" : "10mm"}; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #111; }
    .b { font-weight: 700; }
    .r { text-align: right; }
    .center { text-align: center; }
    .muted { color: #555; font-size: 0.9em; }
    .italic { font-style: italic; }
    .mt1 { margin-top: 4px; }
    .badge { display: inline-block; padding: 2px 8px; border: 1px solid #999; border-radius: 4px; font-size: 10px; font-weight: 700; letter-spacing: 0.5px; margin-bottom: 4px; }

    /* Standard */
    .standard { font-size: 12px; page-break-after: always; }
    .standard:last-child { page-break-after: auto; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1.5px solid #222; padding-bottom: 10px; }
    .brand { display: flex; align-items: center; gap: 10px; }
    .logo-s { height: 44px; object-fit: contain; }
    .title-s { font-size: 16px; font-weight: 700; color: #8a5a00; }
    .note-box { margin-top: 8px; padding: 6px 10px; background: #fff8e6; border-radius: 4px; font-size: 11px; font-style: italic; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; margin: 10px 0; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { padding: 6px; border-bottom: 1px solid #ddd; vertical-align: middle; }
    th { background: #f5f5f5; text-align: left; border-top: 1px solid #ccc; border-bottom: 1px solid #ccc; }
    .s-img { width: 38px; height: 38px; object-fit: cover; border-radius: 4px; border: 1px solid #ddd; }
    .s-img.empty { display: grid; place-items: center; color: #999; }
    .summary { width: 220px; margin-left: auto; margin-top: 10px; font-size: 12px; }
    .summary > div { display: flex; justify-content: space-between; padding: 2px 0; }
    .summary .grand { border-top: 1.5px solid #222; margin-top: 4px; padding-top: 4px; font-weight: 700; font-size: 14px; }
    .rp-box { margin-top: 14px; padding-top: 12px; border-top: 1px dashed #ccc; text-align: center; }
    .rp-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; }
    .rp-card { width: 200px; text-align: center; font-size: 11px; }
    .rp-card img { width: 200px; height: 150px; object-fit: cover; border-radius: 8px; border: 1px solid #ccc; display: block; margin: 0 auto 4px; }
    .sig-s { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; text-align: center; margin-top: 24px; font-size: 11px; }
    .sig-s .line { margin-top: 40px; border-top: 1px solid #444; padding-top: 4px; }
    .foot { margin-top: 16px; padding-top: 8px; border-top: 1px solid #ddd; text-align: center; font-size: 10px; color: #555; }

    /* Thermal */
    .thermal { font-family: ui-monospace, Consolas, monospace; font-size: 11px; margin: 0 auto 14mm; }
    .thermal.w58 { max-width: 52mm; }
    .thermal.w80 { max-width: 72mm; }
    .thermal:not(:last-child) { border-bottom: 2px dashed #000; padding-bottom: 10mm; }
    .logo { max-height: 36px; display: block; margin: 4px auto; object-fit: contain; }
    .title { font-size: 13px; font-weight: 700; text-transform: uppercase; }
    .dash-b { border-bottom: 1px dashed #666; }
    .dash-t { border-top: 1px dashed #666; }
    .pb { padding-bottom: 6px; }
    .pt { padding-top: 6px; }
    .py { padding: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
    .total { font-size: 13px; margin-top: 2px; }
    .t-item { display: flex; gap: 6px; padding: 4px 0; }
    .t-img { width: 32px; height: 32px; object-fit: cover; border-radius: 3px; border: 1px solid #ccc; flex-shrink: 0; }
    .t-info { flex: 1; min-width: 0; }
    .rp-grid-t { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
    .rp-card-t { width: 100%; max-width: 180px; text-align: center; font-size: 10px; }
    .rp-card-t img { width: 100%; height: 130px; object-fit: cover; border-radius: 6px; border: 1px solid #ccc; display: block; margin: 0 auto 3px; }
    .sig-t { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; text-align: center; font-size: 10px; margin-top: 8px; }
    .sig-t .line { margin-top: 24px; border-top: 1px solid #555; }
  </style>
</head>
<body>
  ${renderCopy("KONSUMEN", sale, store, cfg)}
  ${renderCopy("TOKO", sale, store, cfg)}
  <script>
    window.addEventListener("load", () => setTimeout(() => { window.print(); window.close(); }, 250));
  </script>
</body>
</html>`;
  w.document.write(html);
  w.document.close();
}

const numId = (n: string | number) => new Intl.NumberFormat("id-ID").format(Math.round(Number(n ?? 0)));

/**
 * Cetak Nota Custom (untuk kertas pre-printed template toko emas, 1 slip per barang).
 * Hanya mencetak isi data pada posisi kotak template tanpa mencetak ulang background/label kertas.
 */
export function printCustomReceipt(sale: PrintableSale, cfg?: Partial<PrinterConfig>) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("Pop-up diblokir browser. Izinkan pop-up untuk mencetak nota.");

  const widthMm = cfg?.customWidthMm ?? 210;
  const heightMm = cfg?.customHeightMm ?? 99;
  const offX = cfg?.customOffsetX ?? 0;
  const offY = cfg?.customOffsetY ?? 0;

  const customerName = sale.customer?.name ?? "Umum";
  const pages = sale.items
    .map((it) => {
      const photo = assetUrl(it.image ?? it.item?.image);
      const laborVal = Number(it.labor ?? 0);
      return `
      <div class="slip">
        <!-- Kanan atas: No Transaksi & Kepada Yth -->
        <div class="f-invoice">${esc(sale.invoiceNo)}</div>
        <div class="f-customer">${esc(customerName)}</div>

        <!-- Kiri: Nama Barang & Kode -->
        <div class="f-name">${esc(it.series)}${it.qty > 1 ? ` (${it.qty} pcs)` : ""}</div>
        <div class="f-code">${esc(it.itemCode)}</div>

        <!-- Tengah atas: Kadar (%) ; Berat Batu, No/Cm, Berat SS dikosongkan -->
        <div class="f-purity">${esc(it.purityCode)}</div>

        <!-- Tengah bawah: Berat Mas, Harga/gram, Jumlah (+ ongkos), Keterangan (ongkos) -->
        <div class="f-weight">${esc(Number(it.weight))}</div>
        <div class="f-price">${esc(numId(it.pricePerGram))}</div>
        <div class="f-total">${esc(numId(it.total))}</div>
        <div class="f-note">${laborVal > 0 ? `Ongkos: Rp ${esc(numId(laborVal))}` : "-"}</div>

        <!-- Kanan: Jenis / Bentuk Barang (Real Pict) -->
        <div class="f-photo">
          ${photo ? `<img src="${esc(photo)}" alt="" />` : ""}
        </div>
      </div>`;
    })
    .join("");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Nota Custom ${esc(sale.invoiceNo)}</title>
  <style>
    @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
    .slip {
      position: relative;
      width: ${widthMm}mm;
      height: ${heightMm}mm;
      transform: translate(${offX}mm, ${offY}mm);
      page-break-after: always;
      overflow: hidden;
    }
    .slip:last-child { page-break-after: auto; }
    .slip > div { position: absolute; font-size: 11pt; font-weight: 600; }

    /* Posisi kanan atas (kotak No Transaksi & Kepada Yth) */
    .f-invoice  { top: 13mm; left: 130mm; width: 68mm; font-size: 10pt; }
    .f-customer { top: 22mm; left: 147mm; width: 52mm; }

    /* Posisi kiri (kotak Nama Barang & Kode) */
    .f-name { top: 43mm; left: 16mm; width: 52mm; font-size: 11pt; line-height: 1.25; }
    .f-code { top: 61mm; left: 26mm; width: 42mm; font-size: 10pt; }

    /* Posisi tengah (Kadar %, Berat Mas, Harga, Jumlah, Keterangan) */
    .f-purity { top: 41mm; left: 74mm; width: 16mm; text-align: center; }
    .f-weight { top: 60mm; left: 73mm; width: 18mm; text-align: center; }
    .f-price  { top: 60mm; left: 95mm; width: 22mm; text-align: center; font-size: 10pt; }
    .f-total  { top: 60mm; left: 119mm; width: 28mm; text-align: right; }
    .f-note   { top: 71mm; left: 74mm; width: 73mm; font-size: 9.5pt; font-weight: 500; }

    /* Posisi kanan (kotak Jenis / Bentuk Barang -> Real Pict) */
    .f-photo { top: 42mm; left: 152mm; width: 46mm; height: 34mm; display: flex; align-items: center; justify-content: center; }
    .f-photo img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 3px; }
  </style>
</head>
<body>
  ${pages}
  <script>
    window.addEventListener("load", () => setTimeout(() => { window.print(); window.close(); }, 250));
  </script>
</body>
</html>`;
  w.document.write(html);
  w.document.close();
}
