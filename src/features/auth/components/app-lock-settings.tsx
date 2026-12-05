"use client";

import { Loader2, ScanFace } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useRouter } from "@/i18n/navigation";
import { DEFAULT_LOCK_TIMEOUT, LOCK_TIMEOUTS, type LockTimeout } from "@/lib/auth/app-lock-config";
import { disableAppLock, enableAppLock, getAppLockSetupOptions, setAppLockTimeout } from "../app-lock-actions";
import { useActionErrorMessage } from "../use-action-error";
import { isUserCancellation, passkeySupport, runRegistration } from "../webauthn-client";

type Prefetched = { options: Record<string, unknown>; fetchedAt: number };
const OPTIONS_MAX_AGE_MS = 4 * 60 * 1000;

/**
 * Turns the app lock on or off on this device (ADR-050). Turning it on runs a
 * WebAuthn registration with the device's own biometrics (platform
 * authenticator, user verification required); the options are prefetched so
 * the call runs inside the tap, as iOS requires.
 */
export function AppLockSettings({ enabled, timeout }: { enabled: boolean; timeout: LockTimeout | null }) {
  const t = useTranslations("appLock");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [choice, setChoice] = useState<LockTimeout>(timeout ?? DEFAULT_LOCK_TIMEOUT);
  const prefetched = useRef<Prefetched | null>(null);
  const inflight = useRef<Promise<void> | null>(null);

  // One request at a time, so the options always match the server-side challenge.
  const prefetch = useCallback((): Promise<void> => {
    inflight.current ??= (async () => {
      const result = await getAppLockSetupOptions();
      prefetched.current = result.ok
        ? { options: result.data as unknown as Record<string, unknown>, fetchedAt: Date.now() }
        : null;
    })().finally(() => {
      inflight.current = null;
    });
    return inflight.current;
  }, []);

  useEffect(() => {
    if (enabled) return;
    void (async () => {
      const s = await passkeySupport();
      setSupported(s.platform);
      if (s.platform) await prefetch();
    })();
  }, [enabled, prefetch]);

  async function turnOn() {
    setBusy(true);
    try {
      if (inflight.current) await inflight.current;
      const current = prefetched.current;
      if (!current || Date.now() - current.fetchedAt > OPTIONS_MAX_AGE_MS) await prefetch();
      const use = prefetched.current;
      prefetched.current = null;
      if (!use) {
        toast.error(errorMessage("passkey_failed"));
        return;
      }
      const credential = await runRegistration(use.options);
      const result = await enableAppLock({ credential, timeout: choice });
      if (!result.ok) {
        toast.error(errorMessage(result.error, result.retryAfterSeconds));
        void prefetch();
        return;
      }
      toast.success(t("enabledToast"));
      router.refresh();
    } catch (e) {
      if (!isUserCancellation(e)) toast.error(errorMessage("passkey_failed"));
      void prefetch();
    } finally {
      setBusy(false);
    }
  }

  function turnOff() {
    startTransition(async () => {
      const result = await disableAppLock();
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      toast.success(t("disabledToast"));
      router.refresh();
    });
  }

  function changeTimeout(value: LockTimeout) {
    setChoice(value);
    if (!enabled) return;
    startTransition(async () => {
      const result = await setAppLockTimeout({ timeout: value });
      if (!result.ok) toast.error(errorMessage(result.error));
      else router.refresh();
    });
  }

  const timeoutSelect = (
    <div className="flex flex-col gap-2">
      <Label htmlFor="app-lock-timeout">{t("timeoutLabel")}</Label>
      <NativeSelect
        id="app-lock-timeout"
        value={String(choice)}
        disabled={pending || busy}
        onChange={(e) => changeTimeout(Number(e.target.value) as LockTimeout)}
      >
        {LOCK_TIMEOUTS.map((m) => (
          <option key={m} value={m}>
            {m === 0 ? t("timeoutNow") : t("timeoutMinutes", { count: m })}
          </option>
        ))}
      </NativeSelect>
    </div>
  );

  if (enabled) {
    return (
      <div className="flex flex-col gap-4">
        <p className="flex items-center gap-2 text-sm font-medium">
          <ScanFace className="size-4 text-primary" aria-hidden />
          {t("onHere")}
        </p>
        {timeoutSelect}
        <Button variant="outline" className="self-start" onClick={turnOff} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {t("turnOff")}
        </Button>
      </div>
    );
  }

  if (supported === false) return <p className="text-sm text-muted-foreground">{t("notSupported")}</p>;

  return (
    <div className="flex flex-col gap-4">
      {timeoutSelect}
      <Button className="self-start" onClick={() => void turnOn()} disabled={busy || supported === null}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ScanFace aria-hidden />}
        {t("turnOn")}
      </Button>
    </div>
  );
}
