"use client";

import { ScanFace } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { dismissPasskeyPrompt } from "@/features/profile/actions";
import { PasskeyEnrollButton } from "./passkey-enroll-button";

export function PasskeyPrompt({ next }: { next: string }) {
  const t = useTranslations("passkeyPrompt");
  const tc = useTranslations("common");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function done() {
    router.replace(next);
    router.refresh();
  }

  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <div className="flex size-20 items-center justify-center rounded-pill bg-primary/10 text-primary">
        <ScanFace className="size-10" aria-hidden />
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </div>
      {error ? (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription className="col-span-2 col-start-1 text-foreground">{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex w-full flex-col gap-2">
        <PasskeyEnrollButton
          label={t("enable")}
          className="w-full"
          onError={setError}
          onSuccess={() => {
            toast.success(t("success"));
            done();
          }}
        />
        <Button
          variant="ghost"
          size="lg"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await dismissPasskeyPrompt();
              done();
            })
          }
        >
          {tc("notNow")}
        </Button>
      </div>
    </div>
  );
}
