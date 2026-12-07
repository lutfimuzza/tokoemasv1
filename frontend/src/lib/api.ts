export const API_URL = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
export const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

/** URL file upload (mis. /uploads/store/x.webp) -> absolut untuk browser */
export const assetUrl = (p?: string | null) =>
  p ? `${PUBLIC_API_URL.replace(/\/api\/?$/, "")}${p}` : undefined;

export interface StoreInfo {
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  sidebarLogo?: string | null;
  loginLogo?: string | null;
  favicon?: string | null;
}

export async function getStore(): Promise<StoreInfo> {
  try {
    const res = await fetch(`${API_URL}/settings/store/public`, { next: { revalidate: 30, tags: ["store"] } });
    if (res.ok) {
      const { data } = await res.json();
      if (data) return data;
    }
  } catch {}
  return { name: "Toko Emas" };
}

export interface MenuNode {
  id: string;
  name: string;
  icon: string | null;
  path: string | null;
  children?: MenuNode[];
}
