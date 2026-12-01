"use client";

import { PartyPopper } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

const PIECES = 28;

/**
 * Goal reached. Confetti falls unless the user prefers reduced motion (the
 * pieces are hidden then, and the message stays).
 */
export function Celebration({ goalName, onClose }: { goalName: string; onClose: () => void }) {
  const t = useTranslations("goals");
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="celebration-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden">
        {Array.from({ length: PIECES }, (_, i) => (
          <span
            key={i}
            className="confetti-piece absolute top-0 block h-3 w-2 rounded-sm"
            style={{
              left: `${(i * 37) % 100}%`,
              background: `var(--palette-${["indigo", "amber", "green", "pink", "sky", "orange"][i % 6]})`,
              animationDelay: `${(i % 7) * 120}ms`,
              animationDuration: `${1600 + (i % 5) * 250}ms`,
            }}
          />
        ))}
      </div>
      <div
        className="relative flex max-w-sm flex-col items-center gap-3 rounded-card bg-surface p-6 text-center shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <PartyPopper className="size-10 text-primary" aria-hidden />
        <h2 id="celebration-title" className="text-xl font-semibold">
          {t("celebrateTitle")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("celebrateBody", { name: goalName })}</p>
        <Button ref={button} onClick={onClose}>
          {t("celebrateClose")}
        </Button>
      </div>
    </div>
  );
}
