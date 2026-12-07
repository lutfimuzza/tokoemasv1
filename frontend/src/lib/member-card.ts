import QRCode from "qrcode";

export interface CardData {
  storeName: string;
  logoUrl?: string;
  name: string;
  memberNo: string;
  tier: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Menggambar kartu member (rasio kartu ATM 85.6 x 54 mm) ke canvas. */
export async function drawMemberCard(canvas: HTMLCanvasElement, d: CardData) {
  const W = 1012;
  const H = 638;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, W, H);

  // Latar gelap + kilau emas
  ctx.save();
  roundRect(ctx, 0, 0, W, H, 44);
  ctx.clip();
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#2b2210");
  bg.addColorStop(0.55, "#12100a");
  bg.addColorStop(1, "#1d1708");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.85, -40, 20, W * 0.85, -40, 560);
  glow.addColorStop(0, "rgba(246,224,138,0.55)");
  glow.addColorStop(1, "rgba(246,224,138,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const sheen = ctx.createLinearGradient(0, H, W, 0);
  sheen.addColorStop(0, "rgba(212,166,42,0)");
  sheen.addColorStop(0.5, "rgba(212,166,42,0.14)");
  sheen.addColorStop(1, "rgba(212,166,42,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Bingkai emas tipis
  roundRect(ctx, 10, 10, W - 20, H - 20, 36);
  const stroke = ctx.createLinearGradient(0, 0, W, H);
  stroke.addColorStop(0, "#f8e7a1");
  stroke.addColorStop(0.5, "#b9871c");
  stroke.addColorStop(1, "#f2d77a");
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Logo + nama toko
  const gold = ctx.createLinearGradient(0, 0, 500, 0);
  gold.addColorStop(0, "#f8e7a1");
  gold.addColorStop(1, "#d4a62a");
  let textX = 64;
  const logo = d.logoUrl ? await loadImage(d.logoUrl) : null;
  if (logo) {
    const s = 84;
    const r = Math.min(s / logo.width, s / logo.height);
    ctx.drawImage(logo, 64, 56 + (s - logo.height * r) / 2, logo.width * r, logo.height * r);
    textX = 64 + logo.width * r + 24;
  }
  ctx.fillStyle = gold;
  ctx.font = "700 44px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(d.storeName, textX, 98, W - textX - 280);

  // Tier
  ctx.textAlign = "right";
  ctx.font = "600 30px system-ui, sans-serif";
  ctx.fillStyle = "#f2d77a";
  ctx.fillText(d.tier.toUpperCase(), W - 64, 98);
  ctx.textAlign = "left";

  // Nomor member
  ctx.font = "600 62px ui-monospace, 'Cascadia Mono', Consolas, monospace";
  ctx.fillStyle = "#fff6d6";
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 8;
  ctx.fillText(d.memberNo.split("").join(" "), 64, 292, W - 128);
  ctx.shadowBlur = 0;

  // Nama
  ctx.font = "500 24px system-ui, sans-serif";
  ctx.fillStyle = "rgba(255,246,214,0.65)";
  ctx.fillText("MEMBER", 64, 464);
  ctx.font = "700 44px system-ui, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(d.name, 64, 516, 560);

  // QR
  const qr = await loadImage(await QRCode.toDataURL(d.memberNo, { margin: 1, width: 300, color: { dark: "#1a1306", light: "#ffffff" } }));
  const qs = 190;
  const qx = W - 64 - qs;
  const qy = H - 56 - qs;
  roundRect(ctx, qx - 14, qy - 14, qs + 28, qs + 28, 24);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  if (qr) ctx.drawImage(qr, qx, qy, qs, qs);
}
