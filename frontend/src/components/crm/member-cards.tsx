"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Download, Loader2, Printer, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/client-api";
import { assetUrl, type StoreInfo } from "@/lib/api";
import { drawMemberCard } from "@/lib/member-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface Member {
  id: string;
  name: string;
  memberNo: string;
  customerType: { name: string };
}

export function MemberCards({ store }: { store: StoreInfo }) {
  const { data: session } = useSession();
  const token = session?.accessToken ?? "";
  const params = useSearchParams();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("id"));

  useEffect(() => {
    const t = setTimeout(() => setDq(q), 350);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    apiFetch(`/customers?memberOnly=1&pageSize=100&q=${encodeURIComponent(dq)}`, token)
      .then((res) => {
        setMembers(res.data);
        setSelectedId((cur) => cur ?? res.data[0]?.id ?? null);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [token, dq]);

  const selected = members.find((m) => m.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected || !canvasRef.current) return;
    drawMemberCard(canvasRef.current, {
      storeName: store.name,
      logoUrl: assetUrl(store.sidebarLogo),
      name: selected.name,
      memberNo: selected.memberNo,
      tier: selected.customerType.name,
    }).catch(() => toast.error("Gagal membuat kartu"));
  }, [selected, store]);

  function download() {
    if (!selected) return;
    const a = document.createElement("a");
    a.download = `kartu-member-${selected.memberNo}.png`;
    a.href = canvasRef.current!.toDataURL("image/png");
    a.click();
  }

  function print() {
    if (!selected) return;
    const w = window.open("", "_blank");
    if (!w) return toast.error("Pop-up diblokir browser");
    const src = canvasRef.current!.toDataURL("image/png");
    w.document.write(
      `<html><head><title>Kartu ${selected.memberNo}</title><style>@page{size:85.6mm 54mm;margin:0}body{margin:0}img{width:85.6mm;height:54mm;display:block}</style></head><body><img src="${src}" onload="window.print();window.close()"/></body></html>`
    );
    w.document.close();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Kartu Member</h1>
        <p className="text-sm text-muted-foreground">Pilih member untuk melihat, mengunduh, atau mencetak kartu.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="flex max-h-[70dvh] flex-col overflow-hidden">
          <div className="relative p-3">
            <Search className="pointer-events-none absolute left-6 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / no member..." className="pl-9" />
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-2">
            {loading && (
              <div className="grid place-items-center p-6 text-muted-foreground">
                <Loader2 className="animate-spin" />
              </div>
            )}
            {!loading && members.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Belum ada member.</p>}
            {members.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedId(m.id)}
                className={cn(
                  "flex w-full flex-col rounded-xl px-3 py-2.5 text-left transition-colors duration-200",
                  m.id === selectedId ? "gold-gradient" : "hover:bg-primary/10"
                )}
              >
                <span className="text-sm font-medium">{m.name}</span>
                <span className={cn("text-xs", m.id === selectedId ? "opacity-80" : "text-muted-foreground")}>
                  {m.memberNo} · {m.customerType.name}
                </span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="p-4 sm:p-6">
          {selected ? (
            <div className="space-y-4">
              <canvas ref={canvasRef} className="mx-auto w-full max-w-xl rounded-[4%] shadow-2xl shadow-black/30" style={{ aspectRatio: "1012 / 638" }} />
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Button onClick={download}>
                  <Download /> Unduh PNG
                </Button>
                <Button variant="outline" onClick={print}>
                  <Printer /> Cetak
                </Button>
              </div>
            </div>
          ) : (
            <p className="p-10 text-center text-sm text-muted-foreground">Pilih member di daftar.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
