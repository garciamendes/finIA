"use client";

import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { signOut } from "../actions";

export function SignOutButton() {
  const t = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      className="self-start text-destructive"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await signOut();
          router.replace("/login");
          router.refresh();
        })
      }
    >
      <LogOut aria-hidden />
      {t("signOut")}
    </Button>
  );
}
