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
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fe = json?.errors?.fieldErrors as Record<string, string[]> | undefined;
    const first = fe && Object.values(fe).flat()[0];
    throw new Error(first ?? json?.message ?? "Terjadi kesalahan");
  }
  return json as T;
}
