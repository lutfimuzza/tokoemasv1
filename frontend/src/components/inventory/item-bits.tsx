"use client";

import { Gem } from "lucide-react";
import { cn } from "@/lib/utils";
import { assetUrl } from "@/lib/api";
import { STATUS_LABEL, type ItemStatus } from "@/lib/types";
import { Badge } from "@/components/crud/crud-page";

export function ItemThumb({ image, className }: { image?: string | null; className?: string }) {
  const src = assetUrl(image);
  return (
    <div className={cn("grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border bg-white/40 dark:bg-white/5", className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" loading="lazy" />
      ) : (
        <Gem className="size-5 text-muted-foreground" />
      )}
    </div>
  );
}

export function StatusBadge({ status }: { status: ItemStatus }) {
  return <Badge tone={status === "READY" ? "green" : status === "CUCI_POLES" ? "gold" : "muted"}>{STATUS_LABEL[status]}</Badge>;
}
