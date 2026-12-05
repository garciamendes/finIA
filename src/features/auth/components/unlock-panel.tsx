"use client";

import { Loader2, ScanFace } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { signOut } from "../actions";
import type { ActionResult } from "@/lib/action-result";
import { useActionErrorMessage } from "../use-action-error";
import { isUserCancellation, runAuthentication } from "../webauthn-client";

async function post<T>(path: string, body?: unknown): Promise<ActionResult<T>> {
  try {
    const res = await fetch(path, {
      method: "POST",
      cache: "no-store",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return (await res.json()) as ActionResult<T>;
  } catch {
    return { ok: false, error: "unexpected" };
  }
}

type Options = { options: Record<string, unknown>; fetchedAt: number };

/** Options older than this are fetched again before use (the server keeps them 5 minutes). */
const OPTIONS_MAX_AGE_MS = 4 * 60 * 1000;

/**
 * "ByeMoney is locked" with one button: Face ID / Touch ID (ADR-050). Used by
 * the /unlock page and by the overlay the app shell shows when the app comes
 * back from the background. The challenge is prefetched so the WebAuthn call
 * runs inside the tap (iOS needs the user gesture); on open it is also tried
 * once right away, which iOS allows in installed apps. It talks to route
 * handlers, not Server Actions, so nothing re-renders the page underneath
 * before the unlock passes.
 */
export function UnlockPanel({ onUnlocked, autoStart = true }: { onUnlocked: () => void; autoStart?: boolean }) {
  const t = useTranslations("appLock");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signingOut, startSignOut] = useTransition();
  const options = useRef<Options | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);
  const tried = useRef(false);

  // One request at a time: each call replaces the server-side challenge, so two
  // in flight would leave the options and the challenge out of step.
  const prefetch = useCallback((): Promise<boolean> => {
    inflight.current ??= (async () => {
      const result = await post<Record<string, unknown>>("/api/app-lock/options");
      if (result.ok) {
        options.current = { options: result.data, fetchedAt: Date.now() };
        return true;
      }
      options.current = null;
      // "not_found": the lock is already off (e.g. turned off in another tab).
      if (result.error === "not_found") onUnlocked();
      else setError(t("unavailable"));
      return false;
    })().finally(() => {
      inflight.current = null;
    });
    return inflight.current;
  }, [onUnlocked, t]);

  const unlock = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      if (inflight.current) await inflight.current;
      const current = options.current;
      if (!current || Date.now() - current.fetchedAt > OPTIONS_MAX_AGE_MS) {
        if (!(await prefetch())) return;
      }
      const use = options.current!;
      options.current = null;
      const credential = await runAuthentication(use.options);
      const result = await post("/api/app-lock/unlock", { credential });
      if (!result.ok) {
        setError(errorMessage(result.error, result.retryAfterSeconds));
        void prefetch();
        return;
      }
      onUnlocked();
    } catch (e) {
      if (!isUserCancellation(e)) setError(t("failed"));
      void prefetch();
    } finally {
      setBusy(false);
    }
  }, [errorMessage, onUnlocked, prefetch, t]);

  useEffect(() => {
    void (async () => {
      const ready = await prefetch();
      if (ready && autoStart && !tried.current) {
        tried.current = true;
        await unlock();
      }
    })();
    // Run once per mount: retries go through the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSignOut() {
    startSignOut(async () => {
      await signOut();
      router.replace("/login");
      router.refresh();
    });
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-8">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-16 items-center justify-center rounded-card bg-primary text-primary-foreground">
          <ScanFace className="size-8" aria-hidden />
        </div>
        <h1 className="text-xl font-semibold">{t("lockedTitle")}</h1>
        <p className="text-muted-foreground">{t("lockedSubtitle")}</p>
      </div>
      <div className="flex flex-col gap-4">
        {error ? (
          <Alert variant="destructive" aria-live="assertive">
            <AlertDescription className="col-span-2 col-start-1 text-foreground">{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button size="lg" onClick={() => void unlock()} disabled={busy || signingOut}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ScanFace aria-hidden />}
          {t("unlock")}
        </Button>
        <Button variant="ghost" onClick={onSignOut} disabled={busy || signingOut}>
          {t("otherWay")}
        </Button>
        <p className="text-center text-sm text-muted-foreground">{t("otherWayHint")}</p>
      </div>
    </div>
  );
}
