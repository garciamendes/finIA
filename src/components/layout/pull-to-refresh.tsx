"use client";

import { ArrowDown, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** Pull distance (px, after resistance) that triggers a refresh. */
const THRESHOLD = 72;
const MAX_PULL = 110;

function isInstalledApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** True when the touch starts inside something that scrolls on its own or a dialog. */
function startsInsideScroller(target: EventTarget | null) {
  if (document.querySelector('[role="dialog"]')) return true;
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    if (el.scrollTop > 0) return true;
  }
  return false;
}

/**
 * Pull down at the top of the page to reload its data, like a native app.
 * Only in the installed app: browsers already have their own gesture.
 */
export function PullToRefresh() {
  const t = useTranslations("nav");
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [refreshing, startTransition] = useTransition();
  const pullRef = useRef(0);

  useEffect(() => {
    if (!isInstalledApp()) return;
    let startY: number | null = null;

    const onStart = (e: TouchEvent) => {
      startY =
        window.scrollY <= 0 && e.touches.length === 1 && !startsInsideScroller(e.target) ? e.touches[0]!.clientY : null;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0]!.clientY - startY;
      if (dy <= 0 || window.scrollY > 0) {
        pullRef.current = 0;
        setPull(0);
        return;
      }
      // Resistance: the indicator moves slower than the finger.
      const next = Math.min(MAX_PULL, dy * 0.5);
      pullRef.current = next;
      setPull(next);
      if (e.cancelable) e.preventDefault();
    };
    const onEnd = () => {
      if (startY !== null && pullRef.current >= THRESHOLD) {
        navigator.vibrate?.(10);
        startTransition(() => router.refresh());
      }
      startY = null;
      pullRef.current = 0;
      setPull(0);
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  const visible = pull > 0 || refreshing;
  const ready = pull >= THRESHOLD;
  return (
    <div
      aria-live="polite"
      className={cn(
        "pointer-events-none fixed inset-x-0 top-[var(--safe-top)] z-40 flex justify-center",
        !visible && "sr-only",
      )}
      style={{ transform: `translateY(${refreshing ? 16 : pull / 2}px)` }}
    >
      {visible ? (
        <span className="flex size-10 items-center justify-center rounded-full border bg-surface text-primary shadow-sm">
          {refreshing ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <ArrowDown
              className={cn("size-5 transition-transform", ready && "rotate-180")}
              style={{ opacity: Math.min(1, pull / THRESHOLD) }}
              aria-hidden
            />
          )}
          <span className="sr-only">
            {refreshing ? t("refreshing") : ready ? t("releaseToRefresh") : t("pullToRefresh")}
          </span>
        </span>
      ) : null}
    </div>
  );
}
