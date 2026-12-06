"use client";

import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { DISCREET_EVENT } from "../runtime";

type DiscreetApi = { set: (on: boolean) => void; on: () => boolean };

function api(): DiscreetApi | undefined {
  return (window as unknown as { __bmDiscreet?: DiscreetApi }).__bmDiscreet;
}

function subscribe(onChange: () => void) {
  window.addEventListener(DISCREET_EVENT, onChange);
  return () => window.removeEventListener(DISCREET_EVENT, onChange);
}

/** Eye button that hides or shows every amount on this device (ADR-054). */
export function DiscreetToggle({ className }: { className?: string }) {
  const t = useTranslations("discreet");
  const hidden = useSyncExternalStore(
    subscribe,
    () => api()?.on() ?? false,
    () => false,
  );
  const Icon = hidden ? EyeOff : Eye;
  return (
    <button
      type="button"
      onClick={() => api()?.set(!hidden)}
      aria-pressed={hidden}
      // A fixed name ("Amount" would collide with form fields); aria-pressed carries the state.
      aria-label={t("label")}
      title={hidden ? t("show") : t("hide")}
      data-testid="discreet-toggle"
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-muted-foreground transition-colors transition-base hover:bg-surface-muted hover:text-foreground",
        hidden && "text-foreground",
        className,
      )}
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}
