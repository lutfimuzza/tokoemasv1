import * as React from "react";
import { cn } from "@/lib/utils";

const VARIANTS = {
  default: "bg-primary/15 text-primary",
  gold: "gold-gradient",
  muted: "bg-muted text-muted-foreground",
} as const;

export function Badge({
  variant = "default",
  className,
  ...props
}: React.ComponentProps<"span"> & { variant?: keyof typeof VARIANTS }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        VARIANTS[variant],
        className
      )}
      {...props}
    />
  );
}
