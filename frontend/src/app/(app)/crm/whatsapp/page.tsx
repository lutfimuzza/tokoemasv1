import { Clock, MessageCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "WhatsApp Member" };

export default function Page() {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">WhatsApp Member</h1>
        <p className="text-sm text-muted-foreground">Broadcast pesan WhatsApp ke seluruh member.</p>
      </div>
      <Card>
        <CardHeader className="items-center text-center">
          <div className="gold-gradient grid size-16 place-items-center rounded-2xl">
            <MessageCircle className="size-8" />
          </div>
          <CardTitle className="mt-2">Coming Soon</CardTitle>
          <CardDescription>Menunggu integrasi pihak ketiga (WhatsApp Business API).</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Clock className="size-4" /> Fitur akan diaktifkan setelah integrasi tersedia.
        </CardContent>
      </Card>
    </div>
  );
}
