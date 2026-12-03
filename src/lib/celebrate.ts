const COLORS = ["indigo", "amber", "green", "pink", "sky", "orange"] as const;

/** Palette colors for confetti piece `i` (shared with the goal celebration). */
export function confettiColor(i: number): string {
  return `var(--palette-${COLORS[i % COLORS.length]})`;
}

/**
 * A short confetti shower over the whole screen that cleans up after itself.
 * Purely decorative: it ignores clicks, is hidden from assistive technology
 * and does nothing when the user prefers reduced motion.
 */
export function celebrate({ pieces = 36 }: { pieces?: number } = {}): void {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;z-index:60;pointer-events:none;overflow:hidden";
  let longest = 0;
  for (let i = 0; i < pieces; i++) {
    const piece = document.createElement("span");
    const duration = 1400 + Math.random() * 900;
    const delay = Math.random() * 350;
    longest = Math.max(longest, duration + delay);
    piece.className = "confetti-piece";
    piece.style.cssText = [
      "position:absolute",
      "top:0",
      `left:${Math.random() * 100}%`,
      `width:${6 + Math.random() * 4}px`,
      `height:${10 + Math.random() * 6}px`,
      `border-radius:${i % 3 === 0 ? "9999px" : "2px"}`,
      `background:${confettiColor(i)}`,
      `--drift:${Math.round((Math.random() - 0.5) * 160)}px`,
      `animation-duration:${duration}ms`,
      `animation-delay:${delay}ms`,
    ].join(";");
    layer.appendChild(piece);
  }
  document.body.appendChild(layer);
  window.setTimeout(() => layer.remove(), longest + 200);
}
