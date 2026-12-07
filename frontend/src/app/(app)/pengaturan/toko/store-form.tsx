"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { assetUrl, PUBLIC_API_URL, type StoreInfo } from "@/lib/api";
import { revalidateStore } from "./actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";

const schema = z.object({
  name: z.string().min(1, "Nama toko wajib diisi").max(150),
  address: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email("Email tidak valid").or(z.literal("")).optional(),
});
type Values = z.infer<typeof schema>;

const FILES = [
  { key: "sidebarLogo", label: "Logo Sidebar" },
  { key: "loginLogo", label: "Logo Halaman Login" },
  { key: "favicon", label: "Favicon" },
] as const;

export function StoreSettingsForm({ store, accessToken }: { store: StoreInfo; accessToken: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [files, setFiles] = useState<Partial<Record<(typeof FILES)[number]["key"], File>>>({});
  const [previews, setPreviews] = useState<Record<string, string>>({});

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: store.name,
      address: store.address ?? "",
      phone: store.phone ?? "",
      email: store.email ?? "",
    },
  });

  function pick(key: (typeof FILES)[number]["key"], f?: File) {
    if (!f) return;
    setFiles((s) => ({ ...s, [key]: f }));
    setPreviews((s) => ({ ...s, [key]: URL.createObjectURL(f) }));
  }

  async function onSubmit(v: Values) {
    setLoading(true);
    try {
      const fd = new FormData();
      fd.set("name", v.name);
      fd.set("address", v.address ?? "");
      fd.set("phone", v.phone ?? "");
      fd.set("email", v.email ?? "");
      for (const [k, f] of Object.entries(files)) if (f) fd.set(k, f);

      const res = await fetch(`${PUBLIC_API_URL}/settings/store`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message ?? "Gagal menyimpan");
      await revalidateStore();
      toast.success("Pengaturan toko disimpan");
      setFiles({});
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Informasi Toko</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="name">Nama Toko</Label>
            <Input id="name" {...register("name")} />
            {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="phone">Telepon</Label>
            <Input id="phone" inputMode="tel" {...register("phone")} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" {...register("email")} />
            {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="address">Alamat</Label>
            <Textarea id="address" {...register("address")} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logo & Favicon</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {FILES.map(({ key, label }) => {
            const src = previews[key] ?? assetUrl(store[key]);
            return (
              <div key={key} className="flex flex-col gap-2">
                <Label htmlFor={key}>{label}</Label>
                <div className="grid h-24 place-items-center rounded-md border border-dashed bg-muted/40">
                  {src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={src} alt={label} className="max-h-20 max-w-full object-contain" />
                  ) : (
                    <span className="text-xs text-muted-foreground">Belum ada</span>
                  )}
                </div>
                <Input id={key} type="file" accept="image/*" onChange={(e) => pick(key, e.target.files?.[0])} />
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={loading} className="w-full sm:w-auto">
          {loading && <Loader2 className="animate-spin" />}
          Simpan
        </Button>
      </div>
    </form>
  );
}
