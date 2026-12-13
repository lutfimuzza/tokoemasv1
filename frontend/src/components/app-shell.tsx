"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Building2, Check, ChevronDown, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { assetUrl, PUBLIC_API_URL, type MenuNode, type StoreInfo } from "@/lib/api";
import { clearSelectedBranchId, getSelectedBranchId, setSelectedBranchId } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DynamicIcon } from "@/components/dynamic-icon";
import { ThemeToggle } from "@/components/theme-toggle";

interface Props {
  store: StoreInfo;
  menus: MenuNode[];
  branches: { id: string; code: string; name: string }[];
  userBranchId: string | null;
  branchName: string | null;
  user: { name?: string | null; email?: string | null };
  roleCode: string;
  permissions: string[];
  accessToken: string;
  children: React.ReactNode;
}

const isActive = (pathname: string, path?: string | null) =>
  !!path && (pathname === path || pathname.startsWith(path + "/"));

function Brand({ store, collapsed }: { store: StoreInfo; collapsed?: boolean }) {
  const logo = assetUrl(store.sidebarLogo);
  return (
    <div className="flex items-center gap-3 overflow-hidden">
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt={store.name} className="size-9 shrink-0 rounded-md object-contain" />
      ) : (
        <div className="grid size-9 shrink-0 place-items-center rounded-xl gold-gradient font-bold">
          {store.name.charAt(0)}
        </div>
      )}
      {!collapsed && <span className="truncate font-semibold tracking-wide gold-text">{store.name}</span>}
    </div>
  );
}

function NavTree({
  menus,
  pathname,
  collapsed,
  onNavigate,
}: {
  menus: MenuNode[];
  pathname: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const itemCls = (active: boolean) =>
    cn(
      "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all duration-200",
      active ? "gold-gradient font-semibold" : "text-sidebar-foreground/75 hover:bg-white/10 hover:text-sidebar-foreground",
      collapsed && "justify-center px-0"
    );

  return (
    <nav className="flex flex-col gap-1">
      {menus.map((m) => {
        if (!m.children?.length) {
          return (
            <Link key={m.id} href={m.path ?? "#"} onClick={onNavigate} title={m.name} className={itemCls(isActive(pathname, m.path))}>
              <DynamicIcon name={m.icon} className="size-4 shrink-0" />
              {!collapsed && <span className="truncate">{m.name}</span>}
            </Link>
          );
        }
        const childActive = m.children.some((c) => isActive(pathname, c.path));
        const expanded = open[m.id] ?? childActive;
        return (
          <div key={m.id}>
            <button
              type="button"
              title={m.name}
              onClick={() => setOpen((s) => ({ ...s, [m.id]: !expanded }))}
              className={cn(itemCls(false), "w-full", childActive && "text-sidebar-foreground")}
            >
              <DynamicIcon name={m.icon} className="size-4 shrink-0" />
              {!collapsed && (
                <>
                  <span className="flex-1 truncate text-left">{m.name}</span>
                  <ChevronDown className={cn("size-4 transition-transform duration-200", expanded && "rotate-180")} />
                </>
              )}
            </button>
            {!collapsed && (
              <div className={cn("grid transition-all duration-200", expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
                <div className="overflow-hidden">
                  <div className="ml-4 mt-1 flex flex-col gap-1 border-l border-white/10 pl-2">
                    {m.children.map((c) => (
                      <Link key={c.id} href={c.path ?? "#"} onClick={onNavigate} className={itemCls(isActive(pathname, c.path))}>
                        <DynamicIcon name={c.icon} className="size-4 shrink-0" />
                        <span className="truncate">{c.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function AppShell({ store, menus, branches, userBranchId, branchName, user, roleCode, permissions, accessToken, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [branchId, setBranchId] = useState("ALL");
  const [branchReady, setBranchReady] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [pendingBranchId, setPendingBranchId] = useState("");

  const isMultiBranchUser = roleCode !== "SUPERADMIN" && userBranchId === null;
  const activeBranch = branches.find((b) => b.id === branchId);
  const needsInitialBranch = isMultiBranchUser && branchReady && !activeBranch;

  useEffect(() => {
    const saved = getSelectedBranchId();
    setBranchId(saved);
    if (saved && saved !== "ALL") setPendingBranchId(saved);
    else if (branches[0]) setPendingBranchId(branches[0].id);
    setBranchReady(true);
  }, [branches]);

  useEffect(() => setDrawer(false), [pathname]);

  function onBranchChange(id: string) {
    setBranchId(id);
    setSelectedBranchId(id);
    router.refresh();
  }

  function confirmBranchSelect(e: React.FormEvent) {
    e.preventDefault();
    const target = branches.find((b) => b.id === pendingBranchId);
    if (!target) {
      toast.error("Pilih cabang terlebih dahulu");
      return;
    }
    onBranchChange(target.id);
    setSwitchOpen(false);
    toast.success(`Aktif di cabang ${target.name}`);
  }

  const allowed = useMemo(() => {
    if (roleCode === "SUPERADMIN") return true;
    if (pathname === "/dashboard") return true;
    return permissions.some((p) => isActive(pathname, p));
  }, [pathname, permissions, roleCode]);

  // Bottom nav: hingga 3 menu tingkat atas berpath + tombol "Menu"
  const quick = menus.filter((m) => m.path).slice(0, 3);

  async function logout() {
    try {
      await fetch(`${PUBLIC_API_URL}/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
    } catch {}
    if (roleCode !== "SUPERADMIN") clearSelectedBranchId();
    toast.success("Anda telah keluar");
    await signOut({ redirectTo: "/login" });
  }

  const userBox = (
    <div className="flex items-center justify-between gap-2 border-t border-white/10 p-3">
      {!collapsed && (
        <div className="min-w-0 text-xs">
          <div className="truncate font-medium text-sidebar-foreground">{user.name}</div>
          <div className="truncate text-sidebar-foreground/60">{roleCode}</div>
        </div>
      )}
      <Button variant="ghost" size="icon" aria-label="Keluar" onClick={logout} className="text-sidebar-foreground hover:bg-white/10">
        <LogOut />
      </Button>
    </div>
  );

  return (
    <div className="flex min-h-dvh">
      {/* Sidebar desktop */}
      <aside
        className={cn(
          "sticky top-3 m-3 mr-0 hidden h-[calc(100dvh-1.5rem)] shrink-0 flex-col rounded-3xl glass-dark text-sidebar-foreground transition-[width] duration-300 md:flex",
          collapsed ? "w-[68px]" : "w-64"
        )}
      >
        <div className={cn("flex h-16 items-center border-b border-white/10 px-4", collapsed && "justify-center px-0")}>
          <Brand store={store} collapsed={collapsed} />
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <NavTree menus={menus} pathname={pathname} collapsed={collapsed} />
        </div>
        {userBox}
      </aside>

      {/* Drawer mobile */}
      <div className={cn("fixed inset-0 z-50 md:hidden", drawer ? "visible" : "invisible delay-300")}>
        <div
          className={cn("absolute inset-0 bg-black/50 transition-opacity duration-300", drawer ? "opacity-100" : "opacity-0")}
          onClick={() => setDrawer(false)}
        />
        <aside
          className={cn(
            "absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col glass-dark text-sidebar-foreground transition-transform duration-300",
            drawer ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
            <Brand store={store} />
            <Button variant="ghost" size="icon" onClick={() => setDrawer(false)} aria-label="Tutup" className="hover:bg-white/10">
              <X />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            <NavTree menus={menus} pathname={pathname} onNavigate={() => setDrawer(false)} />
          </div>
          {userBox}
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-3 z-30 mx-3 mt-3 flex h-14 items-center justify-between gap-2 rounded-2xl glass px-3 md:h-16 md:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Button variant="ghost" size="icon" className="hidden md:inline-flex" onClick={() => setCollapsed((c) => !c)} aria-label="Ciutkan sidebar">
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            <span className="truncate font-semibold md:hidden">{store.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {roleCode === "SUPERADMIN" ? (
              <div className="flex items-center gap-1 rounded-xl border border-white/60 bg-white/40 px-2 py-1 text-xs dark:border-white/10 dark:bg-white/5 sm:gap-1.5 sm:px-2.5">
                <Building2 className="size-3.5 shrink-0 text-primary" />
                <select
                  aria-label="Pilih cabang"
                  value={branchId}
                  onChange={(e) => onBranchChange(e.target.value)}
                  className="max-w-28 truncate bg-transparent font-medium outline-none sm:max-w-48 dark:[&>option]:bg-neutral-900"
                >
                  <option value="ALL">Semua Cabang</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            ) : isMultiBranchUser ? (
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-200">
                  <Building2 className="size-3.5 shrink-0" />
                  <span className="max-w-24 truncate sm:max-w-40">{activeBranch?.name ?? "Pilih Cabang"}</span>
                </div>
                {activeBranch && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 rounded-full px-2.5 text-xs"
                    onClick={() => {
                      setPendingBranchId(activeBranch.id);
                      setSwitchOpen(true);
                    }}
                  >
                    <ArrowLeftRight className="size-3" />
                    <span className="hidden sm:inline">Pindah Cabang</span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1 rounded-full bg-primary/15 px-2 py-1 text-xs font-medium text-amber-800 dark:text-amber-200 sm:gap-1.5 sm:px-2.5">
                <Building2 className="size-3.5 shrink-0" />
                <span className="max-w-24 truncate sm:max-w-none">{branchName ?? "Belum ada cabang"}</span>
              </div>
            )}
            <span className="mr-1 hidden text-sm text-muted-foreground lg:inline">{user.email}</span>
            <ThemeToggle />
          </div>
        </header>

        <main key={roleCode === "SUPERADMIN" || isMultiBranchUser ? branchId : "fixed"} className="flex-1 px-3 py-4 pb-28 sm:px-4 md:p-6 md:pb-6">
          {!allowed ? (
            <div className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-3 text-center">
              <ShieldAlert className="size-12 text-destructive" />
              <h1 className="text-xl font-semibold">Akses ditolak</h1>
              <p className="text-sm text-muted-foreground">Role Anda tidak memiliki hak akses ke halaman ini.</p>
            </div>
          ) : isMultiBranchUser && !activeBranch ? (
            <div className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-2 text-center text-sm text-muted-foreground">
              <Building2 className="size-10 text-primary" />
              <p>Pilih cabang kerja terlebih dahulu untuk melanjutkan.</p>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Modal wajib pilih cabang saat masuk & modal pindah cabang untuk user multi-cabang */}
      <Dialog
        open={needsInitialBranch || switchOpen}
        onClose={() => {
          if (!needsInitialBranch) setSwitchOpen(false);
        }}
        title={needsInitialBranch ? "Pilih Cabang Kerja" : "Pindah Cabang"}
        description={
          needsInitialBranch
            ? "Pilih cabang tempat Anda bertugas sebelum melanjutkan."
            : `Cabang aktif saat ini: ${activeBranch?.name ?? "-"}. Pilih cabang tujuan.`
        }
      >
        <form onSubmit={confirmBranchSelect} className="space-y-4">
          {branches.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada cabang aktif. Hubungi Superadmin.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {branches.map((b) => {
                const selected = pendingBranchId === b.id;
                const isCurrent = activeBranch?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setPendingBranchId(b.id)}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl border p-3 text-left text-sm transition",
                      selected
                        ? "border-primary bg-primary/10 ring-1 ring-primary"
                        : "border-border hover:bg-muted/60"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{b.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {b.code}{isCurrent ? " · Aktif" : ""}
                      </div>
                    </div>
                    {selected && <Check className="size-4 shrink-0 text-primary" />}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {!needsInitialBranch && (
              <Button type="button" variant="outline" onClick={() => setSwitchOpen(false)}>
                Batal
              </Button>
            )}
            <Button type="submit" disabled={!pendingBranchId || branches.length === 0}>
              {needsInitialBranch ? "Masuk ke Cabang" : "Pindah ke Cabang Ini"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Bottom nav mobile */}
      <nav className="pb-safe fixed inset-x-3 bottom-3 z-40 grid rounded-2xl glass-strong md:hidden" style={{ gridTemplateColumns: `repeat(${quick.length + 1}, 1fr)` }}>
        {quick.map((m) => (
          <Link
            key={m.id}
            href={m.path!}
            className={cn(
              "flex flex-col items-center gap-0.5 px-1 py-2 text-[11px] transition-colors duration-200",
              isActive(pathname, m.path) ? "text-primary" : "text-muted-foreground"
            )}
          >
            <DynamicIcon name={m.icon} className="size-5" />
            <span className="max-w-full truncate">{m.name}</span>
          </Link>
        ))}
        <button type="button" onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted-foreground">
          <MenuIcon className="size-5" />
          Menu
        </button>
      </nav>
    </div>
  );
}
