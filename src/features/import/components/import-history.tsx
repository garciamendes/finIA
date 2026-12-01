"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { undoImport } from "../actions";
import type { ImportBatchSummary } from "../queries";

/** Latest imports with an undo button for the ones the user may undo. */
export function ImportHistory({
  batches,
  canUndo,
}: {
  batches: (ImportBatchSummary & { mine: boolean })[];
  canUndo: boolean;
}) {
  const t = useTranslations("import");
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState<string | null>(null);

  if (batches.length === 0) return <p className="text-sm text-muted-foreground">{t("noHistory")}</p>;
  return (
    <ul className="flex flex-col divide-y">
      {batches.map((b) => (
        <li key={b.id} className="flex items-center gap-3 py-3" data-testid="import-batch">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{b.fileName}</span>
            <span className="text-xs text-muted-foreground">
              {t("historyLine", {
                account: b.accountName,
                count: b.importedCount,
                date: format.dateTime(new Date(b.createdAt), { dateStyle: "medium" }),
                who: b.createdByName ?? "",
              })}
            </span>
          </div>
          {b.undone ? (
            <Badge variant="outline">{t("undoneBadge")}</Badge>
          ) : canUndo || b.mine ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={async () => {
                setBusy(b.id);
                const result = await undoImport({ id: b.id });
                setBusy(null);
                if (!result.ok) toast.error(errorMessage(result.error));
                else {
                  toast.success(t("undone", { count: result.data.removed }));
                  router.refresh();
                }
              }}
            >
              {t("undo")}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
