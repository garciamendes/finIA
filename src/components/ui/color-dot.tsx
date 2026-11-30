import type { LucideIcon } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";

/** Round badge tinted with a palette color (see --palette-* in theme.css). */
export function ColorIcon({
  color,
  icon: Icon,
  className,
  size = "md",
}: {
  color: string;
  icon: LucideIcon;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      aria-hidden
      style={{ "--tint": `var(--palette-${color}, var(--palette-slate))` } as React.CSSProperties}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-pill bg-[color-mix(in_oklab,var(--tint)_15%,transparent)] text-[var(--tint)]",
        size === "sm" && "size-8 [&>svg]:size-4",
        size === "md" && "size-10 [&>svg]:size-5",
        size === "lg" && "size-12 [&>svg]:size-6",
        className,
      )}
    >
      <Icon />
    </span>
  );
}
