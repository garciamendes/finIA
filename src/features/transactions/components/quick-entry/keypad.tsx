"use client";

import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "backspace"] as const;

/** Numeric keypad with 56px keys; digits fill from the right (cash-register style). */
export function Keypad({ onKey, backspaceLabel }: { onKey: (key: string) => void; backspaceLabel: string }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group">
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => onKey(key)}
          aria-label={key === "backspace" ? backspaceLabel : key}
          className={cn(
            "flex h-14 items-center justify-center rounded-card bg-surface-muted text-2xl font-medium tabular-nums transition-colors transition-base select-none",
            "hover:bg-surface-muted/70 focus-visible:outline-2 focus-visible:outline-ring active:bg-border",
          )}
        >
          {key === "backspace" ? <Delete className="size-6" aria-hidden /> : key}
        </button>
      ))}
    </div>
  );
}
