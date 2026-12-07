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
    <div className="relative grid min-h-dvh place-items-center p-4">
      <div className="absolute right-3 top-3">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={store.name} className="h-16 object-contain" />
          ) : (
            <div className="grid size-20 place-items-center rounded-3xl gold-gradient text-3xl font-bold shadow-2xl">
              {store.name.charAt(0)}
            </div>
          )}
          <h1 className="gold-text text-3xl font-semibold tracking-tight">{store.name}</h1>
          <p className="text-sm text-muted-foreground">Masuk untuk melanjutkan</p>
        </div>
        <LoginForm expired={!!expired} />
      </div>
    </div>
  );
}
