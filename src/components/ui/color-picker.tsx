"use client";

import { Check } from "lucide-react";
import type * as React from "react";
import { COLOR_KEYS } from "@/db/schema";
import { cn } from "@/lib/utils";

/** Radio group of palette swatches (keyboard: arrow keys). */
export function ColorPicker({
  legend,
  value,
  onChange,
  name,
  labels,
}: {
  legend: string;
  value: string;
  onChange: (value: (typeof COLOR_KEYS)[number]) => void;
  name: string;
  labels: (key: (typeof COLOR_KEYS)[number]) => string;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {COLOR_KEYS.map((key) => (
          <label
            key={key}
            title={labels(key)}
            style={{ "--tint": `var(--palette-${key})` } as React.CSSProperties}
            className={cn(
              "flex size-11 cursor-pointer items-center justify-center rounded-pill bg-[var(--tint)] text-white has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
              value === key && "ring-2 ring-foreground ring-offset-2 ring-offset-surface",
            )}
          >
            <input
              type="radio"
              name={name}
              value={key}
              checked={value === key}
              onChange={() => onChange(key)}
              className="sr-only"
              aria-label={labels(key)}
            />
            {value === key ? <Check className="size-5" aria-hidden /> : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
