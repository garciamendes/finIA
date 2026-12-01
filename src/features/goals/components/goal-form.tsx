"use client";

import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { COLOR_KEYS } from "@/db/schema";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { categoryIcon } from "@/features/categories/icons";
import { useRouter } from "@/i18n/navigation";
import { minorToInput, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createGoal, updateGoal } from "../actions";

export const GOAL_ICONS = [
  "piggy-bank",
  "plane",
  "house",
  "car",
  "graduation-cap",
  "shield-plus",
  "gift",
  "baby",
  "laptop",
  "party-popper",
] as const;

type Color = (typeof COLOR_KEYS)[number];

export type GoalFormValues = {
  id: string;
  name: string;
  icon: string;
  color: Color;
  targetMinor: number;
  targetDate: string | null;
  accountId: string | null;
};

export function GoalForm({
  householdId,
  goal,
  accounts,
  currency,
  today,
}: {
  householdId: string;
  goal?: GoalFormValues;
  accounts: Array<{ id: string; name: string }>;
  currency: string;
  today: string;
}) {
  const t = useTranslations("goals");
  const tc = useTranslations("common");
  const tColors = useTranslations("colors");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [name, setName] = useState(goal?.name ?? "");
  const [icon, setIcon] = useState(goal?.icon ?? "piggy-bank");
  const [color, setColor] = useState<Color>(goal?.color ?? "indigo");
  const [target, setTarget] = useState(goal ? minorToInput(goal.targetMinor, currency, locale) : "");
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [accountId, setAccountId] = useState(goal?.accountId ?? "");
  const [saving, setSaving] = useState(false);
  const targetMinor = parseAmount(target, currency);
  const valid = name.trim() !== "" && targetMinor !== null && targetMinor > 0;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || targetMinor === null) return;
        setSaving(true);
        const values = {
          name,
          icon,
          color,
          targetMinor,
          targetDate: targetDate || null,
          accountId: accountId || null,
        };
        try {
          if (goal) {
            const result = await updateGoal({ id: goal.id, ...values });
            if (!result.ok) toast.error(errorMessage(result.error));
            else {
              toast.success(t("saved"));
              router.refresh();
            }
          } else {
            const id = crypto.randomUUID();
            const result = await createGoal({ id, householdId, ...values });
            if (!result.ok) toast.error(errorMessage(result.error));
            else {
              toast.success(t("created"));
              router.push(`/goals/${id}`);
            }
          }
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="goal-name">{t("name")}</Label>
          <Input
            id="goal-name"
            required
            maxLength={60}
            value={name}
            placeholder={t("namePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="goal-target">{t("target")}</Label>
          <Input
            id="goal-target"
            inputMode="decimal"
            required
            value={target}
            aria-invalid={target !== "" && (targetMinor === null || targetMinor <= 0)}
            onChange={(e) => setTarget(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="goal-date">{t("targetDate")}</Label>
          <Input
            id="goal-date"
            type="date"
            min={today}
            value={targetDate}
            aria-describedby="goal-date-hint"
            onChange={(e) => setTargetDate(e.target.value)}
          />
          <span id="goal-date-hint" className="text-xs text-muted-foreground">
            {t("targetDateHint")}
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="goal-account">{t("account")}</Label>
          <NativeSelect id="goal-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">{t("noAccount")}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t("icon")}</legend>
        <div className="flex flex-wrap gap-2">
          {GOAL_ICONS.map((key) => {
            const Icon = categoryIcon(key);
            return (
              <label
                key={key}
                className={cn(
                  "flex size-11 cursor-pointer items-center justify-center rounded-card border has-focus-visible:outline-2 has-focus-visible:outline-ring",
                  icon === key ? "border-primary bg-primary/10 text-primary" : "hover:bg-surface-muted",
                )}
              >
                <input
                  type="radio"
                  name="goal-icon"
                  className="sr-only"
                  checked={icon === key}
                  onChange={() => setIcon(key)}
                  aria-label={key.replaceAll("-", " ")}
                />
                <Icon className="size-5" aria-hidden />
              </label>
            );
          })}
        </div>
      </fieldset>
      <ColorPicker legend={t("color")} name="goal-color" value={color} onChange={setColor} labels={(k) => tColors(k)} />
      <Button type="submit" disabled={saving || !valid} className="self-start">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {goal ? tc("save") : t("create")}
      </Button>
    </form>
  );
}
