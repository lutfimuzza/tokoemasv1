import { PUBLIC_API_URL } from "@/lib/api";

const BRANCH_KEY = "tokoemas_branch_id";

export function getSelectedBranchId(): string {
  if (typeof window === "undefined") return "ALL";
  return localStorage.getItem(BRANCH_KEY) || "ALL";
}

export function setSelectedBranchId(id: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(BRANCH_KEY, id);
  document.cookie = `${BRANCH_KEY}=${encodeURIComponent(id)}; path=/; max-age=2592000; SameSite=Lax`;
}

export function clearSelectedBranchId() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(BRANCH_KEY);
  document.cookie = `${BRANCH_KEY}=; path=/; max-age=0; SameSite=Lax`;
}

export async function apiFetch<T = any>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const branchId = getSelectedBranchId();
  const res = await fetch(`${PUBLIC_API_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body && !isForm ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...(branchId && branchId !== "ALL" ? { "X-Branch-Id": branchId } : {}),
      ...(init.headers ?? {}),
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const fe = json?.errors?.fieldErrors as Record<string, string[]> | undefined;
    const first = fe && Object.values(fe).flat()[0];
    throw new Error(first ?? json?.message ?? "Terjadi kesalahan");
  }
  if (json === null || typeof json !== "object") {
    throw new Error("Respons server tidak valid. Muat ulang halaman atau coba lagi sebentar.");
  }
  // Pastikan halaman daftar tidak crash bila server tidak mengirim meta paginasi
  if (Array.isArray(json.data) && !json.meta) {
    json.meta = { page: 1, pageSize: json.data.length || 10, total: json.data.length };
  }
  return json as T;
}
