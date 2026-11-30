"use client";

import { Fingerprint, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, type buttonVariants } from "@/components/ui/button";
import type { CredentialCreationOptionsJSON, PasskeyChallenge } from "@/lib/auth/passkeys";
import type { VariantProps } from "class-variance-authority";
import { completePasskeyRegistration, getPasskeyRegistrationOptions } from "../actions";
import { useActionErrorMessage } from "../use-action-error";
import { isUserCancellation, passkeySupport, rememberPasskeyOnDevice, runRegistration } from "../webauthn-client";

type Challenge = PasskeyChallenge<CredentialCreationOptionsJSON>;

/**
 * Registers a passkey for the signed-in user. The registration challenge is
 * prefetched on mount so `navigator.credentials.create()` runs synchronously
 * inside the tap (iOS Safari user-gesture requirement).
 */
export function PasskeyEnrollButton({
  label,
  onSuccess,
  onError,
  variant,
  size = "lg",
  className,
}: {
  label: string;
  onSuccess: () => void;
  onError: (message: string) => void;
} & VariantProps<typeof buttonVariants> & { className?: string }) {
  const t = useTranslations("passkeyPrompt");
  const errorMessage = useActionErrorMessage();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const challenge = useRef<Challenge | null>(null);

  const prefetch = useCallback(async () => {
    const result = await getPasskeyRegistrationOptions();
    challenge.current = result.ok ? result.data : null;
  }, []);

  useEffect(() => {
    void (async () => {
      const s = await passkeySupport();
      setSupported(s.webauthn);
      if (s.webauthn) await prefetch();
    })();
    const timer = setInterval(() => void prefetch(), 4 * 60 * 1000);
    return () => clearInterval(timer);
  }, [prefetch]);

  async function onClick() {
    setPending(true);
    try {
      const fresh = challenge.current && challenge.current.expiresAt - Date.now() / 1000 > 20;
      if (!fresh) await prefetch();
      const current = challenge.current;
      if (!current) {
        onError(errorMessage("passkey_failed"));
        return;
      }
      challenge.current = null;
      const credential = await runRegistration(current.options);
      const result = await completePasskeyRegistration({ challengeId: current.challengeId, credential });
      if (!result.ok) {
        onError(errorMessage(result.error, result.retryAfterSeconds));
        return;
      }
      rememberPasskeyOnDevice();
      onSuccess();
    } catch (e) {
      if (!isUserCancellation(e)) onError(errorMessage("passkey_failed"));
    } finally {
      setPending(false);
      void prefetch();
    }
  }

  if (supported === false) {
    return <p className="text-sm text-muted-foreground">{t("unsupported")}</p>;
  }

  return (
    <Button
      type="button"
      onClick={onClick}
      disabled={pending || supported === null}
      variant={variant}
      size={size}
      className={className}
      data-testid="passkey-enroll"
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Fingerprint aria-hidden />}
      {pending ? t("enabling") : label}
    </Button>
  );
}
