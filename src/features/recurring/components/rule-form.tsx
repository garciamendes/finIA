"use client";

import { Loader2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import type { RECURRING_FREQUENCIES, TRANSACTION_TYPES } from "@/db/schema";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { dayToDate, monthStart } from "@/lib/dates";
import { minorToInput, parseAmount } from "@/lib/money";
import { createRule, updateRule } from "../actions";
import { dueDayOf, firstDueOn, MAX_FIXED_DUE_DAY, repeatKey, type DueDay } from "../schedule";

type TxType = (typeof TRANSACTION_TYPES)[number];
type Frequency = (typeof RECURRING_FREQUENCIES)[number];

/** Presets that cover most bills; "custom" opens the every-N controls. */
const REPEATS = ["monthly", "weekly", "yearly", "custom"] as const;
const FIXED_DAYS = Array.from({ length: MAX_FIXED_DUE_DAY }, (_, i) => i + 1);
type Repeat = (typeof REPEATS)[number];

export type RuleFormCategory = { id: string; name: string; parentId: string | null; kind: TxType };

export type RuleFormValues = {
  id: string;
  type: TxType;
  amountMinor: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  description: string | null;
  isPrivate: boolean;
  /** Income: ask "Did you receive it?" before each occurrence counts (ADR-059). */
  confirmReceipt: boolean;
  /** Expense listed on Subscriptions from its first charge (ADR-062). */
  isSubscription: boolean;
  frequency: Frequency;
  intervalCount: number;
  startOn: string;
  endOn: string | null;
};

/**
 * Creates a rule (`rule` omitted) or edits one. Type, frequency and start date
 * are fixed once a rule exists, because posted entries depend on them.
 */
export function RuleForm({
  householdId,
  rule,
  accounts,
  categories,
  currency,
  today,
  canSetPrivate,
}: {
  householdId: string;
  rule?: RuleFormValues;
  accounts: Array<{ id: string; name: string }>;
  categories: RuleFormCategory[];
  currency: string;
  today: string;
  canSetPrivate: boolean;
}) {
  const t = useTranslations("recurring");
  const tq = useTranslations("quickEntry");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const editing = rule !== undefined;
  const [type, setType] = useState<TxType>(rule?.type ?? "expense");
  const [amount, setAmount] = useState(rule ? minorToInput(rule.amountMinor, currency, locale) : "");
  const [accountId, setAccountId] = useState(rule?.accountId ?? accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(rule?.toAccountId ?? "");
  const [categoryId, setCategoryId] = useState(rule?.categoryId ?? "");
  const [description, setDescription] = useState(rule?.description ?? "");
  const [isPrivate, setIsPrivate] = useState(rule?.isPrivate ?? false);
  const [confirmReceipt, setConfirmReceipt] = useState(rule?.confirmReceipt ?? true);
  const [isSubscription, setIsSubscription] = useState(rule?.isSubscription ?? false);
  const [repeat, setRepeat] = useState<Repeat>("monthly");
  const [frequency, setFrequency] = useState<Frequency>(rule?.frequency ?? "monthly");
  const [intervalCount, setIntervalCount] = useState(String(rule?.intervalCount ?? 1));
  const [startOn, setStartOn] = useState(rule?.startOn ?? today);
  const format = useFormatter();
  const monthly = frequency === "monthly";
  const dueDay = dueDayOf(startOn);

  function chooseRepeat(next: Repeat) {
    setRepeat(next);
    if (next === "custom") return;
    setIntervalCount("1");
    setFrequency(next);
  }

  // Monthly bills: the due day picks the first date (the next one from today).
  // Days after the 28th are "end of month": the last day of each month (28,
  // 29, 30 or 31), so the rule never skips or drifts in short months.
  function chooseDueDay(next: DueDay) {
    // Keep the month already chosen when it is not in the past.
    const from = monthStart(startOn) > today ? monthStart(startOn) : today;
    setStartOn(firstDueOn(next, from));
  }

  function chooseStart(day: string) {
    if (!monthly) return setStartOn(day);
    setStartOn(firstDueOn(dueDayOf(day), day));
  }
  const [endOn, setEndOn] = useState(rule?.endOn ?? "");
  const [saving, setSaving] = useState(false);
  const amountMinor = parseAmount(amount, currency);
  const interval = Number(intervalCount);
  const kindCategories = type === "transfer" ? [] : categories.filter((c) => c.kind === type);
  const parents = kindCategories.filter((c) => !c.parentId);
  const transferInvalid = type === "transfer" && (!toAccountId || toAccountId === accountId);
  const endInvalid = endOn !== "" && endOn < startOn;
  const canSubscribe = type === "expense" && frequency === "monthly" && interval === 1;
  const valid =
    amountMinor !== null &&
    amountMinor > 0 &&
    accountId !== "" &&
    !transferInvalid &&
    !endInvalid &&
    Number.isInteger(interval) &&
    interval >= 1 &&
    interval <= 12;

  async function submit() {
    if (!valid || amountMinor === null) return;
    setSaving(true);
    const common = {
      amountMinor,
      accountId,
      toAccountId: type === "transfer" ? toAccountId : null,
      categoryId: type === "transfer" ? null : categoryId || null,
      description,
      isPrivate: type !== "transfer" && isPrivate,
      confirmReceipt: type !== "transfer" && confirmReceipt,
      isSubscription: canSubscribe && isSubscription,
      endOn: endOn || null,
    };
    try {
      if (editing) {
        const result = await updateRule({ id: rule.id, ...common });
        if (!result.ok) toast.error(errorMessage(result.error));
        else {
          toast.success(t("saved"));
          router.refresh();
        }
      } else {
        const result = await createRule({
          id: crypto.randomUUID(),
          householdId,
          type,
          frequency,
          intervalCount: interval,
          startOn,
          ...common,
        });
        if (!result.ok) toast.error(errorMessage(result.error));
        else {
          toast.success(result.data.posted ? t("createdPosted", { count: result.data.posted }) : t("created"));
          router.push("/recurring");
        }
      }
    } catch {
      toast.error(errorMessage("unexpected"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {editing ? null : (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">{tq("type")}</legend>
          <NativeSelect
            aria-label={tq("type")}
            value={type}
            onChange={(e) => {
              setType(e.target.value as TxType);
              setCategoryId("");
            }}
          >
            {(["expense", "income", "transfer"] as const).map((k) => (
              <option key={k} value={k}>
                {tq(`types.${k}`)}
              </option>
            ))}
          </NativeSelect>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rule-amount">{tq("amount")}</Label>
          <Input
            id="rule-amount"
            inputMode="decimal"
            required
            value={amount}
            placeholder="0,00"
            aria-invalid={amount !== "" && (amountMinor === null || amountMinor <= 0)}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rule-account">{type === "transfer" ? t("fromAccount") : t("account")}</Label>
          <NativeSelect id="rule-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        {type === "transfer" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rule-to-account">{t("toAccount")}</Label>
            <NativeSelect
              id="rule-to-account"
              value={toAccountId}
              aria-invalid={toAccountId !== "" && transferInvalid}
              onChange={(e) => setToAccountId(e.target.value)}
            >
              <option value="">{t("chooseAccount")}</option>
              {accounts
                .filter((a) => a.id !== accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </NativeSelect>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rule-category">{t("category")}</Label>
            <NativeSelect id="rule-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">{t("uncategorized")}</option>
              {parents.flatMap((p) =>
                [p, ...kindCategories.filter((c) => c.parentId === p.id)].map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parentId ? `— ${c.name}` : c.name}
                  </option>
                )),
              )}
            </NativeSelect>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rule-description">{tq("description")}</Label>
          <Input
            id="rule-description"
            maxLength={120}
            value={description}
            placeholder={t("descriptionPlaceholder")}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        {editing ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t("repeat")}</span>
            <span className="text-sm text-muted-foreground" data-testid="rule-repeat-summary">
              {t(`every.${repeatKey(rule)}`, { count: rule.intervalCount, day: Number(rule.startOn.slice(8, 10)) })}
            </span>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rule-repeat">{t("repeat")}</Label>
              <NativeSelect id="rule-repeat" value={repeat} onChange={(e) => chooseRepeat(e.target.value as Repeat)}>
                {REPEATS.map((r) => (
                  <option key={r} value={r}>
                    {t(`repeats.${r}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {repeat === "custom" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rule-frequency">{t("frequency")}</Label>
                <div className="flex gap-2">
                  <Input
                    id="rule-interval"
                    aria-label={t("intervalLabel")}
                    className="w-20"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={12}
                    value={intervalCount}
                    onChange={(e) => setIntervalCount(e.target.value)}
                  />
                  <NativeSelect
                    id="rule-frequency"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as Frequency)}
                  >
                    {(["weekly", "monthly", "yearly"] as const).map((f) => (
                      <option key={f} value={f}>
                        {t(`unit.${f}`, { count: interval || 1 })}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            ) : null}
            {monthly ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rule-due-day">{t("dueDay")}</Label>
                <NativeSelect
                  id="rule-due-day"
                  value={String(dueDay)}
                  onChange={(e) => chooseDueDay(e.target.value === "end" ? "end" : Number(e.target.value))}
                >
                  {FIXED_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {t("dueDayOption", { day: d })}
                    </option>
                  ))}
                  <option value="end">{t("dueDayEnd")}</option>
                </NativeSelect>
              </div>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rule-start">{monthly ? t("firstDue") : t("startOn")}</Label>
              <Input
                id="rule-start"
                type="date"
                required
                value={startOn}
                aria-describedby={monthly && dueDay === "end" ? "rule-start-hint" : undefined}
                onChange={(e) => chooseStart(e.target.value || today)}
              />
              {monthly && dueDay === "end" ? (
                <span id="rule-start-hint" className="text-xs text-muted-foreground">
                  {t("monthEndHint", {
                    date: format.dateTime(dayToDate(startOn), { day: "numeric", month: "long", timeZone: "UTC" }),
                  })}
                </span>
              ) : null}
            </div>
          </>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rule-end">{t("endOn")}</Label>
          <Input
            id="rule-end"
            type="date"
            min={startOn}
            value={endOn}
            aria-invalid={endInvalid}
            aria-describedby="rule-end-hint"
            onChange={(e) => setEndOn(e.target.value)}
          />
          <span id="rule-end-hint" className="text-xs text-muted-foreground">
            {endInvalid ? t("endBeforeStart") : t("endHint")}
          </span>
        </div>
      </div>
      {type !== "transfer" ? (
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <Label htmlFor="rule-confirm-receipt">
              {type === "income" ? t("confirmReceipt") : t("confirmPayment")}
            </Label>
            <span id="rule-confirm-receipt-hint" className="text-xs text-muted-foreground">
              {type === "income" ? t("confirmReceiptHint") : t("confirmPaymentHint")}
            </span>
          </div>
          <Switch
            id="rule-confirm-receipt"
            checked={confirmReceipt}
            onCheckedChange={setConfirmReceipt}
            aria-describedby="rule-confirm-receipt-hint"
          />
        </div>
      ) : null}
      {canSubscribe ? (
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <Label htmlFor="rule-subscription">{t("isSubscription")}</Label>
            <span id="rule-subscription-hint" className="text-xs text-muted-foreground">
              {t("isSubscriptionHint")}
            </span>
          </div>
          <Switch
            id="rule-subscription"
            checked={isSubscription}
            onCheckedChange={setIsSubscription}
            aria-describedby="rule-subscription-hint"
          />
        </div>
      ) : null}
      {type !== "transfer" && canSetPrivate ? (
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <Label htmlFor="rule-private">{tq("private")}</Label>
            <span id="rule-private-hint" className="text-xs text-muted-foreground">
              {tq("privateHint")}
            </span>
          </div>
          <Switch
            id="rule-private"
            checked={isPrivate}
            onCheckedChange={setIsPrivate}
            aria-describedby="rule-private-hint"
          />
        </div>
      ) : null}
      {editing ? <p className="text-xs text-muted-foreground">{t("editHint")}</p> : null}
      <Button type="submit" disabled={saving || !valid} className="self-start">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {editing ? tc("save") : t("create")}
      </Button>
    </form>
  );
}
