"use client";

import { Archive, ArchiveRestore, Pause, Play, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { deleteContribution, setGoalArchived, setGoalPaused } from "../actions";

export function GoalActions({ goalId, paused, archived }: { goalId: string; paused: boolean; archived: boolean }) {
  const t = useTranslations("goals");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<{ ok: boolean; error?: Parameters<typeof errorMessage>[0] }>, done: string) {
    setBusy(true);
    try {
      const result = await fn();
      if (!result.ok) toast.error(errorMessage(result.error ?? "unexpected"));
      else {
        toast.success(done);
        router.refresh();
      }
    } catch {
      toast.error(errorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {archived ? null : (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(() => setGoalPaused({ id: goalId, value: !paused }), paused ? t("resumed") : t("pausedToast"))
          }
        >
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          {paused ? t("resume") : t("pause")}
        </Button>
      )}
      <Button
        variant="ghost"
        disabled={busy}
        onClick={() =>
          run(() => setGoalArchived({ id: goalId, value: !archived }), archived ? t("restored") : t("archivedToast"))
        }
      >
        {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
        {archived ? t("restore") : t("archive")}
      </Button>
    </div>
  );
}

export function DeleteContribution({ id, label }: { id: string; label: string }) {
  const t = useTranslations("goals");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={label}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const result = await deleteContribution({ id });
          if (!result.ok) toast.error(errorMessage(result.error));
          else {
            toast.success(t("contributionDeleted"));
            router.refresh();
          }
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Trash2 aria-hidden />
    </Button>
  );
}
