import { Construction } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Placeholder untuk semua route menu yang belum diimplementasi (Fase 4–6). */
export default async function PlaceholderPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader className="items-center text-center">
        <Construction className="size-10 text-primary" />
        <CardTitle>Segera hadir</CardTitle>
        <CardDescription>Halaman /{slug.join("/")} akan diimplementasikan pada fase berikutnya.</CardDescription>
      </CardHeader>
      <CardContent />
    </Card>
  );
}
