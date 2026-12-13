import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Aurora } from "@/components/aurora";
import { assetUrl, getStore } from "@/lib/api";

export async function generateMetadata(): Promise<Metadata> {
  const store = await getStore();
  const favicon = assetUrl(store.favicon);
  return {
    title: { default: store.name, template: `%s | ${store.name}` },
    description: `Aplikasi manajemen ${store.name}`,
    applicationName: store.name,
    appleWebApp: { capable: true, title: store.name, statusBarStyle: "default" },
    icons: favicon ? { icon: favicon } : { icon: "/icon.svg" },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#d4a62a" },
    { media: "(prefers-color-scheme: dark)", color: "#14110a" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="antialiased" suppressHydrationWarning>
        <Aurora />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
