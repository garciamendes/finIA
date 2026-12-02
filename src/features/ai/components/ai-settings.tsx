"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { setAiEnabled } from "../actions";

/** The user's global AI switch. */
export function AiSwitch({ enabled, configured }: { enabled: boolean; configured: boolean }) {
  const t = useTranslations("ai.settings");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const id = useId();
  const [on, setOn] = useState(enabled);
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col">
        <Label htmlFor={`${id}-ai`}>{t("switch")}</Label>
        <span id={`${id}-hint`} className="text-sm text-muted-foreground">
          {configured ? t("switchHint") : t("notConfigured")}
        </span>
      </div>
      <Switch
        id={`${id}-ai`}
        checked={on}
        disabled={busy}
        aria-describedby={`${id}-hint`}
        onCheckedChange={async (value) => {
          setOn(value);
          setBusy(true);
          const result = await setAiEnabled({ enabled: value }).catch(() => null);
          setBusy(false);
          if (!result?.ok) {
            setOn(!value);
            toast.error(errorMessage(result ? result.error : "unexpected"));
            return;
          }
          toast.success(value ? t("turnedOn") : t("turnedOff"));
          router.refresh();
        }}
      />
    </div>
  );
}
