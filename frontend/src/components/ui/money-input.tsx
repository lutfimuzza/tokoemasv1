"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface MoneyInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: string | number | null | undefined;
  onValueChange: (raw: string) => void;
}

const fmtThousands = (digits: string) => (digits ? Number(digits).toLocaleString("id-ID") : "");

/** Input nominal Rupiah dengan pemisah ribuan otomatis saat mengetik (mis. 2000000 -> Rp 2.000.000). */
export function MoneyInput({ value, onValueChange, className, placeholder = "0", ...props }: MoneyInputProps) {
  const digits = String(value ?? "").replace(/\D/g, "");
  const display = fmtThousands(digits);

  return (
    <div
      className={cn(
        "flex h-10 w-full items-center rounded-xl border border-white/60 bg-white/50 px-3 backdrop-blur transition-colors focus-within:ring-2 focus-within:ring-ring dark:border-white/10 dark:bg-white/5",
        props.disabled && "opacity-50",
        className
      )}
    >
      <span className="mr-1.5 shrink-0 select-none text-xs font-medium text-muted-foreground">Rp</span>
      <input
        {...props}
        type="text"
        inputMode="numeric"
        placeholder={placeholder}
        value={display}
        onChange={(e) => onValueChange(e.target.value.replace(/\D/g, ""))}
        className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
      />
    </div>
  );
}
