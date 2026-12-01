"use client";

import { cn } from "@/lib/utils";

/** Accessible on/off switch (role="switch") with a 44px touch target. */
export function Switch({
  id,
  checked,
  onCheckedChange,
  disabled,
  className,
  "aria-describedby": describedBy,
}: {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  "aria-describedby"?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "group inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-pill outline-none focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-10 rounded-pill transition-colors transition-base",
          checked ? "bg-primary" : "bg-border",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-5 rounded-full bg-surface shadow-sm transition-transform transition-base motion-reduce:transition-none",
            checked && "translate-x-4",
          )}
        />
      </span>
    </button>
  );
}
