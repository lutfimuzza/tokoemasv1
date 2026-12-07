"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: "md" | "lg" | "xl";
  children: React.ReactNode;
}

const SIZE_CLS = {
  md: "sm:max-w-lg",
  lg: "sm:max-w-2xl",
  xl: "sm:max-w-3xl",
};

/** Modal kaca; di HP tampil sebagai bottom-sheet. */
export function Dialog({ open, onClose, title, description, size = "md", children }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  return (
    <div className={cn("fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4", open ? "visible" : "invisible delay-200")}>
      <div className={cn("absolute inset-0 bg-black/45 backdrop-blur-sm transition-opacity duration-200", open ? "opacity-100" : "opacity-0")} onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          "glass-strong relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl p-5 sm:p-6 transition-all duration-200 sm:rounded-3xl",
          SIZE_CLS[size],
          open ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{title}</h2>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Tutup" className="-mr-2 -mt-2">
            <X />
          </Button>
        </div>
        {open && children}
      </div>
    </div>
  );
}
