import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { API_URL } from "@/lib/api";
import { StorefrontClient, type PublicStorefrontData } from "@/components/cms/storefront-client";

export const dynamic = "force-dynamic";

async function getPublicStorefront(): Promise<PublicStorefrontData | null> {
  try {
    const res = await fetch(`${API_URL}/cms/public`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data ?? null;
  } catch {
    return null;
  }
}

export default async function Home() {
  const [session, data] = await Promise.all([auth(), getPublicStorefront()]);

  if (data?.cmsEnabled) {
    return <StorefrontClient initialData={data} isLoggedIn={!!session?.user} />;
  }

  redirect(session?.user ? "/dashboard" : "/login");
}
