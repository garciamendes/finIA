"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Fingerprint, Loader2, Mail } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { CredentialRequestOptionsJSON, PasskeyChallenge } from "@/lib/auth/passkeys";
import { completePasskeyLogin, getPasskeyLoginOptions, requestEmailCode, verifyEmailCode } from "../actions";
import { useActionErrorMessage } from "../use-action-error";
import {
  cancelCeremony,
  hasPasskeyOnDevice,
  isUserCancellation,
  passkeySupport,
  rememberPasskeyOnDevice,
  runAuthentication,
} from "../webauthn-client";

const RESEND_COOLDOWN_SECONDS = 30;
const CHALLENGE_SAFETY_MARGIN_SECONDS = 20;

const emailFormSchema = z.object({ email: z.email({ message: "validation.emailInvalid" }) });

type Step = { kind: "email" } | { kind: "code"; email: string };
type Challenge = PasskeyChallenge<CredentialRequestOptionsJSON>;

function isFresh(challenge: Challenge | null): challenge is Challenge {
  return !!challenge && challenge.expiresAt - Date.now() / 1000 > CHALLENGE_SAFETY_MARGIN_SECONDS;
}

export function LoginForm({ next }: { next: string | null }) {
  const t = useTranslations("login");
  const tv = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();

  const [step, setStep] = useState<Step>({ kind: "email" });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [passkeyPending, setPasskeyPending] = useState(false);
  const [support, setSupport] = useState<{ webauthn: boolean; platform: boolean; autofill: boolean } | null>(null);
  const [preferPasskey, setPreferPasskey] = useState(false);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const buttonChallenge = useRef<Challenge | null>(null);

  const form = useForm<z.infer<typeof emailFormSchema>>({
    resolver: zodResolver(emailFormSchema),
    defaultValues: { email: "" },
  });

  const goAfterLogin = useCallback(
    (suggestPasskey: boolean) => {
      const destination = next ?? "/";
      if (suggestPasskey) {
        router.replace(`/welcome/passkey?next=${encodeURIComponent(destination)}`);
      } else {
        router.replace(destination);
      }
      router.refresh();
    },
    [next, router],
  );

  const prefetchChallenge = useCallback(async () => {
    const result = await getPasskeyLoginOptions();
    buttonChallenge.current = result.ok ? result.data : null;
  }, []);

  const finishPasskey = useCallback(
    async (challengeId: string, credential: Record<string, unknown>) => {
      const result = await completePasskeyLogin({ challengeId, credential });
      if (!result.ok) {
        setError(errorMessage(result.error, result.retryAfterSeconds));
        return false;
      }
      rememberPasskeyOnDevice();
      goAfterLogin(false);
      return true;
    },
    [errorMessage, goAfterLogin],
  );

  // Detect capabilities, prefetch a challenge for the button and start
  // conditional UI (passkey autofill on the email field) where supported.
  useEffect(() => {
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setInterval> | undefined;

    async function startAutofill() {
      const result = await getPasskeyLoginOptions();
      if (!result.ok || cancelled) return;
      try {
        const credential = await runAuthentication(result.data.options, { autofill: true });
        if (!cancelled) await finishPasskey(result.data.challengeId, credential);
      } catch (e) {
        // Aborted when the user taps the button (new ceremony) or leaves the page.
        if (!isUserCancellation(e)) console.warn("[passkey] autofill failed", e);
      }
    }

    void (async () => {
      const s = await passkeySupport();
      if (cancelled) return;
      setSupport(s);
      setPreferPasskey(s.webauthn && hasPasskeyOnDevice());
      if (!s.webauthn) return;
      await prefetchChallenge();
      refreshTimer = setInterval(() => void prefetchChallenge(), 4 * 60 * 1000);
      if (s.autofill) void startAutofill();
    })();

    return () => {
      cancelled = true;
      if (refreshTimer) clearInterval(refreshTimer);
      cancelCeremony();
    };
  }, [finishPasskey, prefetchChallenge]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function onPasskeyClick() {
    setError(null);
    setPasskeyPending(true);
    try {
      // Normally already prefetched, so navigator.credentials.get() runs
      // directly in this tap handler (required by iOS Safari).
      if (!isFresh(buttonChallenge.current)) await prefetchChallenge();
      const challenge = buttonChallenge.current;
      if (!challenge) {
        setError(errorMessage("passkey_failed"));
        return;
      }
      buttonChallenge.current = null; // single use
      const credential = await runAuthentication(challenge.options);
      await finishPasskey(challenge.challengeId, credential);
    } catch (e) {
      if (!isUserCancellation(e)) setError(errorMessage("passkey_failed"));
    } finally {
      setPasskeyPending(false);
      void prefetchChallenge();
    }
  }

  function onSubmitEmail(values: z.infer<typeof emailFormSchema>) {
    setError(null);
    startTransition(async () => {
      const result = await requestEmailCode({ email: values.email, locale });
      if (!result.ok) {
        setError(errorMessage(result.error, result.retryAfterSeconds));
        return;
      }
      cancelCeremony(); // stop passkey autofill while entering the code
      setCode("");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStep({ kind: "code", email: values.email.trim().toLowerCase() });
    });
  }

  function onSubmitCode(value: string, email: string) {
    if (!/^\d{6}$/.test(value)) {
      setError(tv("validation.codeInvalid"));
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await verifyEmailCode({ email, token: value });
      if (!result.ok) {
        setError(errorMessage(result.error, result.retryAfterSeconds));
        setCode("");
        return;
      }
      if (result.data.secondStep) {
        const destination = next ?? "/";
        router.replace(`/login/verify?next=${encodeURIComponent(destination)}`);
        return;
      }
      const s = support ?? (await passkeySupport());
      goAfterLogin(result.data.suggestPasskey && s.platform);
    });
  }

  function onResend(email: string) {
    setError(null);
    startTransition(async () => {
      const result = await requestEmailCode({ email, locale });
      if (!result.ok) {
        setError(errorMessage(result.error, result.retryAfterSeconds));
        return;
      }
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success(t("codeResent"));
    });
  }

  const errorBox = error ? (
    <Alert variant="destructive" aria-live="assertive">
      <AlertDescription className="col-span-2 col-start-1 text-foreground">{error}</AlertDescription>
    </Alert>
  ) : null;

  if (step.kind === "code") {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{t("codeTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("codeSentTo", { email: step.email })}</p>
        </div>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitCode(code, step.email);
          }}
        >
          <Label htmlFor="otp">{t("codeLabel")}</Label>
          <InputOTP
            id="otp"
            maxLength={6}
            value={code}
            onChange={setCode}
            onComplete={(value: string) => onSubmitCode(value, step.email)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="^\d*$"
            autoFocus
            disabled={pending}
            containerClassName="justify-center"
          >
            <InputOTPGroup>
              {Array.from({ length: 6 }, (_, i) => (
                <InputOTPSlot key={i} index={i} aria-invalid={!!error} />
              ))}
            </InputOTPGroup>
          </InputOTP>
          {errorBox}
          <Button type="submit" size="lg" disabled={pending || code.length !== 6}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {pending ? t("verifying") : t("verify")}
          </Button>
        </form>
        <div className="flex flex-col items-center gap-1">
          <Button variant="ghost" disabled={pending || cooldown > 0} onClick={() => onResend(step.email)}>
            {cooldown > 0 ? t("resendIn", { seconds: cooldown }) : t("resend")}
          </Button>
          <Button
            variant="link"
            onClick={() => {
              setError(null);
              setStep({ kind: "email" });
            }}
          >
            {t("changeEmail")}
          </Button>
        </div>
      </div>
    );
  }

  // Rendered from the first (server) paint and only removed once we know the
  // browser has no WebAuthn, so the layout does not jump after hydration.
  const passkeyButton =
    support === null || support.webauthn ? (
      <Button
        type="button"
        size="lg"
        variant={preferPasskey ? "default" : "outline"}
        onClick={onPasskeyClick}
        disabled={passkeyPending || pending}
        data-testid="passkey-login"
      >
        {passkeyPending ? <Loader2 className="animate-spin" aria-hidden /> : <Fingerprint aria-hidden />}
        {passkeyPending ? t("passkeyWorking") : t("passkeyButton")}
      </Button>
    ) : null;

  const divider = passkeyButton ? (
    <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
      <span className="h-px flex-1 bg-border" />
      {t("or")}
      <span className="h-px flex-1 bg-border" />
    </div>
  ) : null;

  const emailForm = (
    <form className="flex flex-col gap-3" onSubmit={form.handleSubmit(onSubmitEmail)} noValidate>
      <Label htmlFor="email">{t("emailLabel")}</Label>
      <Input
        id="email"
        type="email"
        inputMode="email"
        // "webauthn" enables passkey autofill (conditional UI).
        autoComplete="username webauthn"
        placeholder={t("emailPlaceholder")}
        aria-invalid={!!form.formState.errors.email}
        aria-describedby={form.formState.errors.email ? "email-error" : undefined}
        {...form.register("email")}
      />
      {form.formState.errors.email?.message ? (
        <p id="email-error" className="text-sm text-destructive">
          {tv(form.formState.errors.email.message as "validation.emailInvalid")}
        </p>
      ) : null}
      <Button type="submit" size="lg" variant={preferPasskey ? "outline" : "default"} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Mail aria-hidden />}
        {pending ? t("sending") : preferPasskey ? t("useEmailCode") : t("sendCode")}
      </Button>
    </form>
  );

  return (
    <div className="flex flex-col gap-5">
      {errorBox}
      {preferPasskey ? (
        <>
          {passkeyButton}
          {divider}
          {emailForm}
        </>
      ) : (
        <>
          {emailForm}
          {divider}
          {passkeyButton}
        </>
      )}
      <p className="text-center text-xs text-muted-foreground">{t("privacyNote")}</p>
    </div>
  );
}
