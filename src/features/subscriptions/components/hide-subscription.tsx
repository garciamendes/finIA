"use client";

import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { setSubscriptionHidden } from "../actions";

/** "Not a subscription" / "Show again", with undo on the toast. */
export function HideSubscription({
  householdId,
  subscriptionKey,
  name,
  hidden,
}: {
  householdId: string;
  subscriptionKey: string;
  name: string;
  hidden: boolean;
}) {
  const t = useTranslations("subscriptions");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const [pending, start] = useTransition();

  function run(nextHidden: boolean, undo: boolean) {
    start(async () => {
      const result = await setSubscriptionHidden({ householdId, key: subscriptionKey, hidden: nextHidden });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      router.refresh();
      if (undo && nextHidden) {
        toast(t("hiddenToast", { name }), {
          action: { label: t("undo"), onClick: () => run(false, false) },
        });
      }
    });
  }

  return (
    <Button
      variant={hidden ? "outline" : "ghost"}
      size="sm"
      disabled={pending}
      onClick={() => run(!hidden, true)}
      data-testid={hidden ? "subscription-show" : "subscription-hide"}
    >
      {hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
      {hidden ? t("show") : t("hide")}
    </Button>
  );
}
