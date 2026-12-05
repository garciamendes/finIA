"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { UnlockPanel } from "@/features/auth/components/unlock-panel";
import { useRouter } from "@/i18n/navigation";
import { HEARTBEAT_SECONDS } from "@/lib/auth/app-lock-config";

/** Shorter trips away (camera, a quick look at a message) never lock, even with "right away". */
const MIN_AWAY_MS = 10_000;

/**
 * Client half of the app lock (ADR-050), rendered only when this device has it on.
 *
 * - While the app is visible, refreshes the server-side unlock every 30 s, so
 *   the unlock expires on its own once the app is closed for longer than the timeout.
 * - In the background, covers the screen so the app switcher snapshot shows no numbers.
 * - Back from the background after the timeout, locks in place: the overlay
 *   keeps the page (and any half-filled form) underneath until Face ID passes.
 */
export function AppLockGuard({ timeoutMinutes }: { timeoutMinutes: number }) {
  const router = useRouter();
  const [locked, setLocked] = useState(false);
  const [covered, setCovered] = useState(false);
  const lockedRef = useRef(false);
  const hiddenAt = useRef<number | null>(null);

  const lock = useCallback(() => {
    lockedRef.current = true;
    setLocked(true);
  }, []);

  useEffect(() => {
    async function beat() {
      if (lockedRef.current || document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/app-lock/heartbeat", { method: "POST", cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { locked?: boolean };
        if (data.locked) lock();
      } catch {
        // Offline: the next beat tries again.
      }
    }

    function onHide() {
      hiddenAt.current ??= Date.now();
      setCovered(true);
    }

    function onShow() {
      setCovered(false);
      const away = hiddenAt.current === null ? 0 : Date.now() - hiddenAt.current;
      hiddenAt.current = null;
      if (lockedRef.current) return;
      if (away >= Math.max(timeoutMinutes * 60_000, MIN_AWAY_MS)) {
        // Client-side only: the server's unlock runs out on its own, since no
        // heartbeat refreshed it while the app was away.
        lock();
      } else {
        void beat();
      }
    }

    function onVisibility() {
      if (document.visibilityState === "hidden") onHide();
      else onShow();
    }

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    const timer = setInterval(() => void beat(), HEARTBEAT_SECONDS * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      clearInterval(timer);
    };
  }, [lock, timeoutMinutes]);

  const onUnlocked = useCallback(() => {
    lockedRef.current = false;
    setLocked(false);
    router.refresh();
  }, [router]);

  if (locked) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-background pt-safe px-safe pb-safe"
      >
        <UnlockPanel onUnlocked={onUnlocked} />
      </div>
    );
  }
  if (covered) return <div aria-hidden className="fixed inset-0 z-[100] bg-background" data-app-lock-cover />;
  return null;
}
