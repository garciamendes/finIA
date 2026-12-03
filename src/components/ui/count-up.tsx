"use client";

import { type ComponentProps, useEffect, useRef } from "react";
import { formatMoney } from "@/lib/money";

const DURATION_MS = 700;

/**
 * Money that ticks to its new value when it changes (after an entry, or a live
 * update from someone else in the household). React always renders the real
 * value, so server HTML, screen readers and tests never depend on the effect;
 * the animation only rewrites the text in between frames, and reduced motion
 * skips it.
 */
export function CountUpMoney({
  minor,
  currency,
  locale,
  ...props
}: { minor: number; currency: string; locale: string } & ComponentProps<"span">) {
  const node = useRef<HTMLSpanElement>(null);
  const from = useRef(minor);

  useEffect(() => {
    const start = from.current;
    from.current = minor;
    const el = node.current;
    if (!el || start === minor || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - began) / DURATION_MS);
      const eased = 1 - (1 - p) ** 3;
      el.textContent = formatMoney(Math.round(start + (minor - start) * eased), currency, locale);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [minor, currency, locale]);

  return (
    <span ref={node} {...props}>
      {formatMoney(minor, currency, locale)}
    </span>
  );
}
