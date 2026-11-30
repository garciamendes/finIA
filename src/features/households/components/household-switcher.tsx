"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { NativeSelect } from "@/components/ui/native-select";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { switchHousehold } from "../actions";
import { useRunAction } from "../use-run-action";

export function HouseholdSwitcher({
  current,
  households,
  className,
}: {
  current: string;
  households: Array<{ id: string; name: string }>;
  className?: string;
}) {
  const t = useTranslations("household");
  const router = useRouter();
  const { pending, run } = useRunAction();

  if (households.length < 2) return null;

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor="household-switcher" className="sr-only">
        {t("switcherLabel")}
      </label>
      <NativeSelect
        id="household-switcher"
        value={current}
        disabled={pending}
        onChange={(e) => {
          const target = households.find((h) => h.id === e.target.value);
          if (!target) return;
          run(
            () => switchHousehold({ householdId: target.id }),
            () => {
              toast.success(t("switched", { name: target.name }));
              router.refresh();
            },
          );
        }}
      >
        {households.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
