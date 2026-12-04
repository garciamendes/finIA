"use client";

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import type { ActionResult } from "@/lib/action-result";
import { useRouter } from "@/i18n/navigation";
import { deleteInvestment, deleteInvestmentEntry, setInvestmentArchived } from "../actions";

function useRun() {
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<ActionResult>, done: string, then?: () => void) {
    setBusy(true);
    try {
      const result = await fn();
      if (!result.ok) toast.error(errorMessage(result.error));
      else {
        toast.success(done);
        if (then) then();
        else router.refresh();
      }
    } catch {
      toast.error(errorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, router };
}

/** Archive or restore; delete asks for a second tap. */
export function InvestmentActions({ id, archived }: { id: string; archived: boolean }) {
  const t = useTranslations("wealth");
  const { busy, run, router } = useRun();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          run(() => setInvestmentArchived({ id, value: !archived }), archived ? t("restored") : t("archivedToast"))
        }
      >
        {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
        {archived ? t("restore") : t("archive")}
      </Button>
      <Button
        variant={confirming ? "destructive" : "ghost"}
        disabled={busy}
        onClick={() => {
          if (!confirming) {
            setConfirming(true);
            return;
          }
          void run(
            () => deleteInvestment({ id }),
            t("deleted"),
            () => {
              router.push("/wealth");
              router.refresh();
            },
          );
        }}
      >
        <Trash2 aria-hidden />
        {confirming ? t("confirmDelete") : t("delete")}
      </Button>
    </div>
  );
}

export function DeleteEntry({ id, label }: { id: string; label: string }) {
  const t = useTranslations("wealth");
  const { busy, run } = useRun();
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={label}
      disabled={busy}
      onClick={() => run(() => deleteInvestmentEntry({ id }), t("entryDeleted"))}
    >
      <Trash2 aria-hidden />
    </Button>
  );
}
