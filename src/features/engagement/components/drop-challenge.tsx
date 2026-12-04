"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { dropChallenge } from "../actions";

/** Gives up on a running challenge, with an undo-free confirm via a second tap. */
export function DropChallenge({ id, title }: { id: string; title: string }) {
  const t = useTranslations("engagement");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t("drop", { title })}
      disabled={pending}
      onClick={() =>
        toast(t("dropConfirm", { title }), {
          action: {
            label: t("dropAction"),
            onClick: () =>
              start(async () => {
                const result = await dropChallenge({ id });
                if (!result.ok) toast.error(errorMessage(result.error));
                else router.refresh();
              }),
          },
        })
      }
    >
      <X aria-hidden />
    </Button>
  );
}
