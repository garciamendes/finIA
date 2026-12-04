"use client";

import { KeyRound, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { signOut } from "../actions";
import { redeemLoginRecoveryCode, verifyLoginTotp } from "../mfa-actions";
import { useActionErrorMessage } from "../use-action-error";
import { TotpCodeInput } from "./totp-code-input";

export function SecondStepForm({ next }: { next: string }) {
  const t = useTranslations("mfa");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const [mode, setMode] = useState<"app" | "recovery">("app");
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function done() {
    router.replace(next);
    router.refresh();
  }

  function submitApp(value: string) {
    if (!/^\d{6}$/.test(value)) return;
    setError(null);
    startTransition(async () => {
      const result = await verifyLoginTotp({ code: value });
      if (!result.ok) {
        setError(errorMessage(result.error, result.retryAfterSeconds));
        setCode("");
        return;
      }
      done();
    });
  }

  function submitRecovery() {
    setError(null);
    startTransition(async () => {
      const result = await redeemLoginRecoveryCode({ code: recovery });
      if (!result.ok) {
        setError(errorMessage(result.error, result.retryAfterSeconds));
        return;
      }
      toast.success(t("recoveryUsed"), { duration: 10_000 });
      router.replace("/settings/security");
      router.refresh();
    });
  }

  function onSignOut() {
    startTransition(async () => {
      await signOut();
      router.replace("/login");
      router.refresh();
    });
  }

  const errorBox = error ? (
    <Alert variant="destructive" aria-live="assertive">
      <AlertDescription className="col-span-2 col-start-1 text-foreground">{error}</AlertDescription>
    </Alert>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      {mode === "app" ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submitApp(code);
          }}
        >
          <Label htmlFor="totp" className="sr-only">
            {t("codeLabel")}
          </Label>
          <TotpCodeInput
            id="totp"
            value={code}
            onChange={setCode}
            onComplete={submitApp}
            disabled={pending}
            invalid={!!error}
            autoFocus
          />
          {errorBox}
          <Button type="submit" size="lg" disabled={pending || code.length !== 6}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {t("verify")}
          </Button>
        </form>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submitRecovery();
          }}
        >
          <Label htmlFor="recovery-code">{t("recoveryLabel")}</Label>
          <Input
            id="recovery-code"
            value={recovery}
            onChange={(e) => setRecovery(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="xxxxx-xxxxx"
            className="font-mono"
            aria-describedby="recovery-hint"
            aria-invalid={!!error || undefined}
            autoFocus
          />
          <p id="recovery-hint" className="text-sm text-muted-foreground">
            {t("recoveryHint")}
          </p>
          {errorBox}
          <Button type="submit" size="lg" disabled={pending || recovery.trim().length < 10}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
            {t("useRecovery")}
          </Button>
        </form>
      )}
      <div className="flex flex-col items-center gap-1">
        <Button
          variant="link"
          onClick={() => {
            setError(null);
            setMode(mode === "app" ? "recovery" : "app");
          }}
        >
          {mode === "app" ? t("switchToRecovery") : t("switchToApp")}
        </Button>
        <Button variant="ghost" onClick={onSignOut} disabled={pending}>
          {t("signOut")}
        </Button>
      </div>
    </div>
  );
}
