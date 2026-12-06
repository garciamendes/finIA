"use client";

import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { celebrate } from "@/lib/celebrate";
import { cn } from "@/lib/utils";

export type RecapTone = "indigo" | "emerald" | "rose" | "sky" | "fuchsia" | "amber";

/** Gradients are tokens in theme.css (--recap-*), dark enough for white text in both themes. */
const TONE: Record<RecapTone, string> = {
  indigo: "bg-[linear-gradient(160deg,var(--recap-indigo-from),var(--recap-indigo-to))]",
  emerald: "bg-[linear-gradient(160deg,var(--recap-emerald-from),var(--recap-emerald-to))]",
  rose: "bg-[linear-gradient(160deg,var(--recap-rose-from),var(--recap-rose-to))]",
  sky: "bg-[linear-gradient(160deg,var(--recap-sky-from),var(--recap-sky-to))]",
  fuchsia: "bg-[linear-gradient(160deg,var(--recap-fuchsia-from),var(--recap-fuchsia-to))]",
  amber: "bg-[linear-gradient(160deg,var(--recap-amber-from),var(--recap-amber-to))]",
};

/** Horizontal distance (px) that counts as a swipe. */
const SWIPE = 40;

/**
 * Story-style cards: tap the right or left half (or swipe, or use the arrow
 * keys) to move. Nothing advances on its own, so every card can be read at
 * its own pace. Confetti on the last card when `celebrateEnd` is set.
 */
export function RecapStories({
  slides,
  celebrateEnd,
  labels,
}: {
  slides: Array<{ id: string; tone: RecapTone; content: ReactNode }>;
  celebrateEnd: boolean;
  labels: { region: string; slide: string; previous: string; next: string; again: string; goTo: string };
}) {
  const [index, setIndex] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const celebrated = useRef(false);
  const count = slides.length;
  const last = index === count - 1;

  const go = useCallback((to: number) => setIndex(Math.max(0, Math.min(count - 1, to))), [count]);

  useEffect(() => {
    if (!last || !celebrateEnd || celebrated.current) return;
    celebrated.current = true;
    // Automated browsers (screenshots, e2e) get no confetti.
    if (!navigator.webdriver) celebrate({ pieces: 48 });
  }, [last, celebrateEnd]);

  const slideLabel = (i: number) => labels.slide.replace("{current}", String(i + 1)).replace("{total}", String(count));

  return (
    <section
      aria-roledescription="carousel"
      aria-label={labels.region}
      className="flex flex-col gap-3"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(index + 1);
        else if (e.key === "ArrowLeft") go(index - 1);
        else return;
        e.preventDefault();
      }}
      data-testid="recap"
    >
      <div className="flex gap-1" role="group" aria-label={labels.goTo}>
        {slides.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => go(i)}
            aria-label={slideLabel(i)}
            aria-current={i === index ? "step" : undefined}
            className="flex h-6 flex-1 items-center"
          >
            <span
              className={cn(
                "h-1 w-full rounded-pill transition-colors duration-(--motion-base)",
                i <= index ? "bg-primary" : "bg-border",
              )}
            />
          </button>
        ))}
      </div>

      <div
        className="relative h-[min(600px,calc(100dvh-15.5rem))] min-h-[440px] touch-pan-y overflow-hidden rounded-[24px] shadow-md select-none"
        onPointerDown={(e) => (start.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(e.clientY - s.y)) go(index + (dx < 0 ? 1 : -1));
        }}
      >
        {slides.map((s, i) => (
          <div
            key={s.id}
            role="group"
            aria-roledescription="slide"
            aria-label={slideLabel(i)}
            hidden={i !== index}
            className={cn("absolute inset-0 text-white", TONE[s.tone])}
            data-testid={`recap-slide-${s.id}`}
          >
            <div aria-hidden className="recap-glow pointer-events-none absolute inset-0" />
            {/* Tap zones sit under the content; links and buttons in it opt back in. */}
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize"
              onClick={() => go(index - 1)}
            />
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              className="absolute inset-y-0 right-0 w-2/3 cursor-e-resize"
              onClick={() => go(index + 1)}
            />
            {i === index ? (
              <div className="recap-rise pointer-events-none relative flex h-full flex-col gap-5 p-6 [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
                {s.content}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="icon"
          onClick={() => go(index - 1)}
          disabled={index === 0}
          aria-label={labels.previous}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {slideLabel(index)}
        </span>
        {last ? (
          <Button variant="outline" size="icon" onClick={() => go(0)} aria-label={labels.again}>
            <RotateCcw aria-hidden />
          </Button>
        ) : (
          <Button variant="outline" size="icon" onClick={() => go(index + 1)} aria-label={labels.next}>
            <ChevronRight aria-hidden />
          </Button>
        )}
      </div>
    </section>
  );
}
