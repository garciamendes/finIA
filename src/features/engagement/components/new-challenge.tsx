"use client";

import { Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { celebrate } from "@/lib/celebrate";
import { cn } from "@/lib/utils";
import { startChallenge } from "../actions";
import { CHALLENGE_EMOJI, DEFAULT_NO_SPEND_TARGET, NO_SPEND_TARGETS, type ChallengeKind } from "../challenges";

type Category = { id: string; name: string };

/**
 * "New challenge" sheet: four ready-made challenges for this month. Kinds
 * already running are not offered again; "spend less" needs last month's data.
 */
export function NewChallenge({
  householdId,
  running,
  categories,
  suggestedCategoryId,
  daysLeft,
  previousMonth,
  previousSpent,
}: {
  householdId: string;
  running: ChallengeKind[];
  categories: Category[];
  suggestedCategoryId: string | null;
  /** Days left in the month, today included. */
  daysLeft: number;
  /** Name of last month and what was spent in it ("" when nothing). */
  previousMonth: string;
  previousSpent: string | null;
}) {
  const t = useTranslations("engagement");
  const tc = useTranslations("common");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const ids = useId();
  const options = (["no_category", "no_spend_days", "spend_less", "daily_log"] as const).filter(
    (k) => !running.includes(k) && (k !== "spend_less" || previousSpent) && (k !== "no_category" || categories.length),
  );
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ChallengeKind | null>(null);
  const [categoryId, setCategoryId] = useState(suggestedCategoryId ?? categories[0]?.id ?? "");
  const [target, setTarget] = useState<number>(
    NO_SPEND_TARGETS.filter((n) => n <= daysLeft).includes(DEFAULT_NO_SPEND_TARGET as 8)
      ? DEFAULT_NO_SPEND_TARGET
      : (NO_SPEND_TARGETS.find((n) => n <= daysLeft) ?? NO_SPEND_TARGETS[0]),
  );
  const [pending, setPending] = useState(false);
  if (options.length === 0) return null;
  const selected = kind && options.includes(kind as never) ? kind : options[0]!;
  const category = categories.find((c) => c.id === categoryId);

  function hint(k: ChallengeKind) {
    switch (k) {
      case "no_category":
        return t("kinds.noCategoryHint", { days: daysLeft });
      case "spend_less":
        return t("kinds.spendLessHint", { month: previousMonth, amount: previousSpent ?? "" });
      case "no_spend_days":
        return t("kinds.noSpendDaysHint");
      case "daily_log":
        return t("kinds.dailyLogHint", { days: daysLeft });
    }
  }
  function title(k: ChallengeKind) {
    switch (k) {
      case "no_category":
        return t("kinds.noCategoryTitle", { days: daysLeft, category: category?.name ?? "…" });
      case "spend_less":
        return t("kinds.spendLessTitle", { month: previousMonth });
      case "no_spend_days":
        return t("kinds.noSpendDaysTitle", { days: target });
      case "daily_log":
        return t("kinds.dailyLogTitle");
    }
  }

  async function submit() {
    setPending(true);
    const result = await startChallenge({
      householdId,
      kind: selected,
      categoryId: selected === "no_category" ? categoryId : null,
      target: selected === "no_spend_days" ? target : null,
    });
    setPending(false);
    if (!result.ok) {
      toast.error(errorMessage(result.error));
      return;
    }
    setOpen(false);
    celebrate({ pieces: 24 });
    toast.success(t("started"), { description: title(selected) });
    router.refresh();
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        {t("newChallenge")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")}>
          <SheetTitle>{t("newChallengeTitle")}</SheetTitle>
          <SheetDescription>{t("newChallengeDescription")}</SheetDescription>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">{t("newChallengeTitle")}</legend>
            {options.map((k) => (
              <label
                key={k}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-card border p-3 transition-colors",
                  selected === k ? "border-primary bg-primary/5" : "hover:bg-surface-muted",
                )}
                data-testid={`challenge-option-${k}`}
              >
                <input
                  type="radio"
                  name={`${ids}-kind`}
                  value={k}
                  checked={selected === k}
                  onChange={() => setKind(k)}
                  className="sr-only"
                />
                <span aria-hidden className="text-2xl leading-none">
                  {CHALLENGE_EMOJI[k]}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{title(k)}</span>
                  <span className="text-sm text-muted-foreground">{hint(k)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {selected === "no_category" ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${ids}-category`}>{t("category")}</Label>
              <NativeSelect id={`${ids}-category`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          {selected === "no_spend_days" ? (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium" id={`${ids}-target`}>
                {t("howManyDays")}
              </span>
              <div role="radiogroup" aria-labelledby={`${ids}-target`} className="flex gap-2">
                {NO_SPEND_TARGETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={target === n}
                    disabled={n > daysLeft}
                    onClick={() => setTarget(n)}
                    className={cn(
                      "min-h-11 flex-1 rounded-pill border text-sm font-medium disabled:opacity-40",
                      target === n ? "border-primary bg-primary text-primary-foreground" : "hover:bg-surface-muted",
                    )}
                  >
                    {t("daysCount", { count: n })}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <Button onClick={submit} disabled={pending || (selected === "no_category" && !categoryId)}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {t("accept")}
          </Button>
        </SheetContent>
      </Sheet>
    </>
  );
}
