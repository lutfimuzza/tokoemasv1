import { auth } from "@/auth";
import { getStore } from "@/lib/api";
import { StoreSettingsForm } from "./store-form";

export const metadata = { title: "Pengaturan Toko" };

export default async function StoreSettingsPage() {
  const [session, store] = await Promise.all([auth(), getStore()]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pengaturan Toko</h1>
        <p className="text-sm text-muted-foreground">Nama toko, kontak, logo, dan favicon.</p>
      </div>
      <StoreSettingsForm store={store} accessToken={session!.accessToken} />
    </div>
  );
}
