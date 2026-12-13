import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { API_URL, getStore, type MenuNode } from "@/lib/api";
import { AppShell } from "@/components/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session) redirect("/login");

  let menus: MenuNode[] = [];
  let branches: { id: string; code: string; name: string }[] = [];
  let permissions = session.permissions;
  let userBranchId: string | null = session.branchId ?? null;

  // Jalankan paralel: /auth/me dan info toko tidak saling bergantung
  const storePromise = getStore();
  try {
    const res = await fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      cache: "no-store",
    });
    if (res.status === 401) redirect("/login?expired=1");
    if (res.ok) {
      const { data } = await res.json();
      menus = data.menus;
      branches = data.branches ?? [];
      permissions = data.user.permissions;
      userBranchId = data.user.branchId ?? null;
    }
  } catch (e) {
    if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
  }

  const store = await storePromise;

  return (
    <AppShell
      store={store}
      menus={menus}
      branches={branches}
      userBranchId={userBranchId}
      branchName={session.branchName}
      user={{ name: session.user.name, email: session.user.email }}
      roleCode={session.roleCode}
      permissions={permissions}
      accessToken={session.accessToken}
    >
      {children}
    </AppShell>
  );
}
