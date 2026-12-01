"use client";

import { Pause, Play, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { deleteRule, setRulePaused } from "../actions";

/** Pause/resume and delete (with an inline confirmation step). */
export function RuleActions({ ruleId, paused }: { ruleId: string; paused: boolean }) {
  const t = useTranslations("recurring");
  const tc = useTranslations("common");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch {
      toast.error(errorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const result = await setRulePaused({ id: ruleId, paused: !paused });
            if (!result.ok) return void toast.error(errorMessage(result.error));
            toast.success(
              paused
                ? result.data.posted
                  ? t("resumedPosted", { count: result.data.posted })
                  : t("resumed")
                : t("paused"),
            );
            router.refresh();
          })
        }
      >
        {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
        {paused ? t("resume") : t("pause")}
      </Button>
      {confirming ? (
        <>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await deleteRule({ id: ruleId });
                if (!result.ok) return void toast.error(errorMessage(result.error));
                toast.success(t("deleted"));
                router.push("/recurring");
              })
            }
          >
            <Trash2 aria-hidden />
            {t("confirmDelete")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
            {tc("cancel")}
          </Button>
        </>
      ) : (
        <Button variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          {t("delete")}
        </Button>
      )}
    </div>
  );
}
