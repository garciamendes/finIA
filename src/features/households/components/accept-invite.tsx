"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { acceptInvite } from "../actions";
import { useRunAction } from "../use-run-action";

export function AcceptInvite({ token, householdName }: { token: string; householdName: string }) {
  const t = useTranslations("invite");
  const router = useRouter();
  const { pending, run } = useRunAction();

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        disabled={pending}
        onClick={() =>
          run(
            () => acceptInvite({ token }),
            ({ status }) => {
              if (status === "joined" || status === "already_member") {
                toast.success(t("joined", { name: householdName }));
                router.replace("/household");
              }
              // Any other status means the invite changed meanwhile: re-render the page state.
              router.refresh();
            },
          )
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? t("accepting") : t("accept")}
      </Button>
      <Button asChild variant="ghost">
        <Link href="/">{t("decline")}</Link>
      </Button>
    </div>
  );
}
