import * as React from "react";
import { cn } from "@/lib/utils";

export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-10 w-full rounded-xl border border-white/60 bg-white/50 px-3 text-base outline-none backdrop-blur transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:border-white/10 dark:bg-white/5 md:text-sm dark:[&>option]:bg-neutral-900",
        className
      )}
      {...props}
    />
  );
}
