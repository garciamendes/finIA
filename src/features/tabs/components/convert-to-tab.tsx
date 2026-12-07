"use client";

import { Loader2, NotebookPen } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { convertToTab } from "../actions";

/** "Note purchases on this entry": turns an expense into a running tab. */
export function ConvertToTab({ transactionId, today }: { transactionId: string; today: string }) {
  const t = useTranslations("tabs");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="tab-convert">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-primary/10 text-primary">
        <NotebookPen className="size-5" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="font-medium">{t("convertTitle")}</span>
        <span className="text-sm text-muted-foreground">{t("convertHint")}</span>
      </span>
      <Button
        variant="outline"
        className="w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const result = await convertToTab({ transactionId, occurredOn: today, note: t("convertNote") }).catch(
            () => null,
          );
          setBusy(false);
          if (!result?.ok) toast.error(errorMessage(result ? result.error : "unexpected"));
          else {
            toast.success(t("converted"));
            router.refresh();
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <NotebookPen aria-hidden />}
        {t("convert")}
      </Button>
    </div>
  );
}
