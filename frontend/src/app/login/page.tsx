import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { assetUrl, getStore } from "@/lib/api";
import { LoginForm } from "./login-form";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata = { title: "Masuk" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const { expired } = await searchParams;
  const session = await auth();
  if (session && !expired) redirect("/dashboard");
  const store = await getStore();
  const logo = assetUrl(store.loginLogo);

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-8">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          {logo ? (
            <div className="rounded-2xl bg-white/85 p-3 shadow-lg ring-1 ring-amber-500/25 backdrop-blur dark:bg-zinc-900/85">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} alt={store.name} className="h-14 w-auto object-contain sm:h-16" />
            </div>
          ) : (
            <div className="gold-gradient grid size-16 place-items-center rounded-2xl text-2xl font-bold shadow-xl sm:size-20 sm:rounded-3xl sm:text-3xl">
              {store.name.charAt(0)}
            </div>
          )}
          <div>
            <h1 className="gold-text text-2xl font-bold tracking-tight sm:text-3xl">{store.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Masuk ke sistem kasir &amp; manajemen toko</p>
          </div>
        </div>
        <LoginForm expired={!!expired} />
      </div>
    </div>
  );
}
