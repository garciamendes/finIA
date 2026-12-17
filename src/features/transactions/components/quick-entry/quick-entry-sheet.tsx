"use client";

import { ArrowLeft, ArrowRightLeft, CalendarDays, ChevronDown, Loader2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { EntryAssist, type AssistResult } from "@/features/ai/components/entry-assist";
import { EditProposalCard, ProposalCard, proposalValues } from "@/features/ai/components/proposal-card";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { categoryIcon } from "@/features/categories/icons";
import { pickCheer } from "@/features/home/delight";
import { useRouter } from "@/i18n/navigation";
import { celebrate } from "@/lib/celebrate";
import { dayToDate, monthEnd, todayIn } from "@/lib/dates";
import { formatMoney, keypadToMinor, pressKeypad } from "@/lib/money";
import { cn } from "@/lib/utils";
import { MAX_INSTALLMENTS } from "@/features/cards/installments";
import { createTransaction, undoQuickEntry } from "../../actions";
import { useBudgetAlertToast } from "../budget-alert";
import { enqueue, isNetworkError, removePending, type PendingTransaction } from "../../offline-queue";
import type { TransactionInput } from "../../schemas";
import { Keypad } from "./keypad";
import { applyEntryEdit } from "@/features/voice/actions";
import type { QuickEntryCategory, QuickEntryData, QuickEntryLaunch } from "./types";

type Ready = Extract<QuickEntryData, { state: "ready" }>;
type EntryType = "expense" | "income" | "transfer";
/** "monthEnd" is a monthly rule dated on the last day of the month (28 to 31). */
type Repeat = "weekly" | "monthly" | "monthEnd" | "yearly";
/**
 * How the entry is paid (ADR-062): once, in installments, as a monthly
 * subscription or as another repeating bill. Income and transfers are once or
 * repeating.
 */
type EntryKind = "single" | "installments" | "subscription" | "recurring";
const EXPENSE_KINDS: EntryKind[] = ["single", "installments", "subscription", "recurring"];
const OTHER_KINDS: EntryKind[] = ["single", "recurring"];
const MIN_INSTALLMENTS = 2;

export function QuickEntrySheet({
  open,
  onOpenChange,
  data,
  launch,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: Ready;
  launch: QuickEntryLaunch;
}) {
  const t = useTranslations("quickEntry");
  const tc = useTranslations("common");
  // A new session (fresh state) each time the sheet opens.
  const [session, setSession] = useState(0);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setSession((s) => s + 1);
        onOpenChange(next);
      }}
    >
      <SheetContent
        closeLabel={tc("close")}
        aria-describedby={undefined}
        data-testid="quick-entry"
        onOpenAutoFocus={(e) => {
          // Start on the type switch, not the AI text box: on phones that would open the keyboard over the keypad.
          e.preventDefault();
          (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>('input[name="entry-type"]:checked')?.focus();
        }}
      >
        <QuickEntryForm
          key={session}
          data={data}
          launch={launch}
          onDone={() => onOpenChange(false)}
          title={t("title")}
        />
      </SheetContent>
    </Sheet>
  );
}

function sortForGrid(categories: QuickEntryCategory[], kind: "expense" | "income") {
  return categories
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => c.kind === kind)
    .sort((a, b) => b.c.recentUses - a.c.recentUses || a.index - b.index)
    .map(({ c }) => c);
}

function QuickEntryForm({
  data,
  launch,
  onDone,
  title,
}: {
  data: Ready;
  launch: QuickEntryLaunch;
  onDone: () => void;
  title: string;
}) {
  const format = useFormatter();
  const t = useTranslations("quickEntry");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const t2 = useTranslations("ai.entry");

  const defaultAccount = data.accounts.find((a) => a.id === data.lastAccountId)?.id ?? data.accounts[0]?.id ?? "";
  const [type, setType] = useState<EntryType>("expense");
  const [digits, setDigits] = useState("");
  const [accountId, setAccountId] = useState(defaultAccount);
  const [occurredOn, setOccurredOn] = useState(() => todayIn(data.timezone));
  const [showMore, setShowMore] = useState(false);
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [kind, setKind] = useState<EntryKind>("single");
  const [recurringRepeat, setRecurringRepeat] = useState<Repeat>("monthly");
  const [installments, setInstallments] = useState(MIN_INSTALLMENTS);
  const [splitEqually, setSplitEqually] = useState(false);
  const showBudgetAlert = useBudgetAlertToast();
  const [step, setStep] = useState<"amount" | "pick">("amount");
  const [saving, setSaving] = useState(false);
  // AI: the pending proposal, the category it suggested (highlighted in the grid) and the receipt photo to attach.
  const [assist, setAssist] = useState<AssistResult | null>(null);
  const [suggestedCategoryId, setSuggestedCategoryId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Blob | null>(null);

  const amountMinor = keypadToMinor(digits);
  const amountLabel = formatMoney(amountMinor, data.currency, locale);
  const canTransfer = data.accounts.length >= 2;
  const grid = useMemo(() => {
    if (type === "transfer") return [];
    const sorted = sortForGrid(data.categories, type);
    const suggested = sorted.find((c) => c.id === suggestedCategoryId);
    return suggested ? [suggested, ...sorted.filter((c) => c !== suggested)] : sorted;
  }, [data.categories, type, suggestedCategoryId]);
  const account = data.accounts.find((a) => a.id === accountId);
  const onCard = account?.type === "credit_card";
  // Options that do not apply to the current choices are hidden and ignored.
  const kindOptions = type === "expense" ? EXPENSE_KINDS : OTHER_KINDS;
  const entryKind = kindOptions.includes(kind) ? kind : "single";
  const repeat: Repeat | "" =
    entryKind === "subscription" ? "monthly" : entryKind === "recurring" ? recurringRepeat : "";
  const canPrivate = type !== "transfer";
  const canSplit = type === "expense" && data.members.length > 1 && !isPrivate && entryKind === "single";
  const effectiveInstallments = entryKind === "installments" ? installments : 1;
  const today = todayIn(data.timezone);
  // Typed in for a later day off a card: waits for "Did you pay/receive it?" (ADR-061).
  const scheduled =
    entryKind === "single" && type !== "transfer" && occurredOn > today && !(type === "expense" && onCard);

  if (data.accounts.length === 0) {
    return (
      <>
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{t("noAccounts")}</SheetDescription>
        <Button
          onClick={() => {
            onDone();
            router.push("/accounts/new");
          }}
        >
          {t("createAccount")}
        </Button>
      </>
    );
  }

  async function save(
    target: { categoryId: string | null; toAccountId: string | null },
    picked: { name: string | null; icon: string | null; color: string | null },
    form = { type, amountMinor, accountId, occurredOn, description, attachment: receipt },
  ) {
    if (saving) return;
    setSaving(true);
    const account = data.accounts.find((a) => a.id === form.accountId);
    const amountLabel = formatMoney(form.amountMinor, data.currency, locale);
    const entry: TransactionInput = {
      id: crypto.randomUUID(),
      householdId: data.householdId,
      type: form.type,
      amountMinor: form.amountMinor,
      accountId: form.accountId,
      toAccountId: target.toAccountId,
      categoryId: target.categoryId,
      occurredOn: form.occurredOn,
      description: form.description.trim() || null,
      notes: notes.trim() || null,
      tags: tagsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10),
      isPrivate: canPrivate && isPrivate,
      repeat: repeat === "monthEnd" ? "monthly" : repeat || null,
      subscription: entryKind === "subscription",
      installments: effectiveInstallments,
      split:
        canSplit && splitEqually
          ? { mode: "equal", members: data.members.map((m) => ({ userId: m.id, value: 0 })) }
          : null,
    };
    const pending: Omit<PendingTransaction, "queuedAt"> = {
      ...entry,
      display: {
        categoryName: picked.name,
        categoryIcon: picked.icon,
        categoryColor: picked.color,
        accountName: account?.name ?? "",
      },
    };
    onDone();

    const saveOffline = async () => {
      await enqueue(pending);
      toast(t("savedOffline", { amount: amountLabel }), {
        action: { label: t("undo"), onClick: () => void removePending(entry.id) },
      });
    };

    if (!navigator.onLine) return saveOffline();

    // Optimistic: confirm right away, report a failure if the server disagrees.
    const request = createTransaction(entry);
    const savedLabel =
      entryKind === "subscription"
        ? t("savedSubscription", { amount: amountLabel })
        : repeat
          ? t("savedRepeating", { amount: amountLabel })
          : effectiveInstallments > 1
            ? t("savedInstallments", { count: effectiveInstallments, amount: amountLabel })
            : t("saved", { amount: amountLabel });
    const toastId = toast.success(savedLabel, {
      description: t(`cheers.${pickCheer(form.type)}`),
      action: {
        label: t("undo"),
        onClick: async () => {
          const created = await request.catch(() => null);
          if (!created?.ok) return;
          const undone = await undoQuickEntry({ id: entry.id, kind: created.data.kind });
          if (undone.ok) {
            toast(t("undone"));
            router.refresh();
          } else toast.error(errorMessage(undone.error));
        },
      },
    });
    try {
      const result = await request;
      if (!result.ok) {
        toast.dismiss(toastId);
        toast.error(errorMessage(result.error, result.retryAfterSeconds));
        return;
      }
      // Money coming in deserves a little party.
      if (form.type === "income") celebrate({ pieces: 28 });
      showBudgetAlert(result.data.budgetAlert);
      if (form.attachment && result.data.kind === "single") await attachReceipt(entry.id, form.attachment);
      router.refresh();
    } catch (error) {
      toast.dismiss(toastId);
      if (isNetworkError(error)) return saveOffline();
      toast.error(errorMessage("unexpected"));
    }
  }

  async function attachReceipt(transactionId: string, file: Blob) {
    const body = new FormData();
    body.set("file", file, file.type === "application/pdf" ? "receipt.pdf" : "receipt.jpg");
    const response = await fetch(`/api/transactions/${transactionId}/attachments`, { method: "POST", body }).catch(
      () => null,
    );
    if (!response?.ok) toast.error(t("receiptNotAttached"));
  }

  if (assist?.kind === "text" && assist.proposal.edit) {
    const edit = assist.proposal.edit;
    return (
      <EditProposalCard
        edit={edit}
        currency={data.currency}
        saving={saving}
        onCancel={() => setAssist(null)}
        onAsNew={() => setAssist({ kind: "text", proposal: { ...assist.proposal, action: "add", edit: null } })}
        onDecline={() => {
          toast.info(t2("convertDeclined", { description: edit.description }));
          onDone();
        }}
        onConfirm={async () => {
          setSaving(true);
          const result = await applyEntryEdit({
            transactionId: edit.transactionId,
            fromMinor: edit.fromMinor,
            toMinor: edit.toMinor,
            purchaseOn: edit.tab?.purchaseOn ?? null,
            convert: edit.tab?.convert ?? false,
          }).catch(() => null);
          setSaving(false);
          if (!result?.ok) {
            toast.error(errorMessage(result ? result.error : "unexpected"));
            return;
          }
          onDone();
          const money = (minor: number) => formatMoney(minor, data.currency, locale);
          toast.success(
            edit.tab
              ? t2("tabAdded", {
                  description: edit.description,
                  amount: money(edit.toMinor - edit.fromMinor),
                  total: money(edit.toMinor),
                })
              : t2("edited", { description: edit.description, amount: money(edit.toMinor) }),
          );
          router.refresh();
        }}
      />
    );
  }

  if (assist) {
    const values = proposalValues(assist, accountId);
    const category = data.categories.find((c) => c.id === values.categoryId);
    return (
      <ProposalCard
        result={assist}
        values={values}
        categories={data.categories}
        accounts={data.accounts}
        currency={data.currency}
        saving={saving}
        onCancel={() => setAssist(null)}
        onConfirm={() =>
          void save(
            { categoryId: category?.id ?? null, toAccountId: null },
            { name: category?.name ?? null, icon: category?.icon ?? null, color: category?.color ?? null },
            { ...values, attachment: assist.kind === "receipt" ? assist.file : null },
          )
        }
        onAdjust={() => {
          // Fill the form with the proposal and continue the normal flow.
          setType(values.type);
          setDigits(String(values.amountMinor));
          setOccurredOn(values.occurredOn);
          setAccountId(values.accountId);
          setDescription(values.description);
          if (values.description) setShowMore(true);
          setSuggestedCategoryId(values.categoryId);
          setReceipt(assist.kind === "receipt" ? assist.file : null);
          setAssist(null);
        }}
      />
    );
  }

  function kindHint(): string {
    const when = (day: string) => format.dateTime(dayToDate(day), { day: "numeric", month: "long", timeZone: "UTC" });
    switch (entryKind) {
      case "installments":
        return [
          t("installmentsOption", {
            count: installments,
            amount: formatMoney(Math.floor(amountMinor / installments), data.currency, locale),
          }),
          onCard ? t("kindHint.installmentsCard") : t("kindHint.installments"),
        ].join(". ");
      case "subscription":
        return t("kindHint.subscription", { day: Number(occurredOn.slice(8, 10)) });
      case "recurring":
        if (recurringRepeat === "monthEnd") return t("repeatMonthEndHint", { date: when(occurredOn) });
        if (type === "transfer" || (type === "expense" && onCard)) return t("kindHint.recurringPlain");
        return type === "income" ? t("kindHint.recurringIncome") : t("kindHint.recurringExpense");
      default:
        return type === "income" ? t("kindHint.scheduledIncome") : t("kindHint.scheduledExpense");
    }
  }

  const typeOptions: EntryType[] = canTransfer ? ["expense", "income", "transfer"] : ["expense", "income"];

  if (step === "pick") {
    return (
      <>
        <div className="flex items-center gap-2 pr-10">
          <Button size="icon" variant="ghost" onClick={() => setStep("amount")} aria-label={tc("back")}>
            <ArrowLeft aria-hidden />
          </Button>
          <div className="flex flex-col">
            <SheetTitle className="pr-0">{type === "transfer" ? t("pickDestination") : t("pickCategory")}</SheetTitle>
            <span
              data-discreet-ignore
              className={cn(
                "text-sm font-medium tabular-nums",
                type === "income" ? "text-income" : type === "expense" ? "text-expense" : "text-muted-foreground",
              )}
            >
              {amountLabel}
            </span>
          </div>
          {saving ? <Loader2 className="ml-auto animate-spin" aria-hidden /> : null}
        </div>
        {type === "transfer" ? (
          <ul className="flex flex-col divide-y rounded-card border">
            {data.accounts
              .filter((a) => a.id !== accountId)
              .map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-surface-muted"
                    onClick={() =>
                      save({ categoryId: null, toAccountId: a.id }, { name: null, icon: null, color: null })
                    }
                  >
                    <ColorIcon color={a.color} icon={ArrowRightLeft} size="sm" />
                    <span className="font-medium">{a.name}</span>
                  </button>
                </li>
              ))}
          </ul>
        ) : (
          <ul className="grid grid-cols-4 gap-1" aria-label={t("pickCategory")}>
            {grid.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={cn(
                    "flex min-h-20 w-full flex-col items-center gap-1 rounded-card px-1 py-2 text-center hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring",
                    c.id === suggestedCategoryId && "bg-surface-muted ring-2 ring-primary",
                  )}
                  aria-description={c.id === suggestedCategoryId ? t("suggested") : undefined}
                  onClick={() =>
                    save({ categoryId: c.id, toAccountId: null }, { name: c.name, icon: c.icon, color: c.color })
                  }
                >
                  <ColorIcon color={c.color} icon={categoryIcon(c.icon)} />
                  <span className="line-clamp-2 text-xs leading-tight">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (amountMinor > 0) setStep("pick");
      }}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA") return;
        if (/^\d$/.test(e.key)) setDigits((d) => pressKeypad(d, e.key));
        else if (e.key === "Backspace") setDigits((d) => pressKeypad(d, "backspace"));
        else return;
        e.preventDefault();
      }}
    >
      <SheetTitle className="sr-only">{title}</SheetTitle>
      <EntryAssist
        onResult={setAssist}
        assistantName={data.assistantName}
        initialText={launch.text}
        autoListen={launch.listen}
        receipts={data.ai}
      />
      <fieldset className="grid auto-cols-fr grid-flow-col gap-1 rounded-pill bg-surface-muted p-1">
        <legend className="sr-only">{t("type")}</legend>
        {typeOptions.map((option) => (
          <label
            key={option}
            className={cn(
              "flex min-h-10 cursor-pointer items-center justify-center rounded-pill px-3 text-sm font-medium transition-colors transition-base has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
              type === option ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            <input
              type="radio"
              name="entry-type"
              className="sr-only"
              checked={type === option}
              onChange={() => setType(option)}
            />
            {t(`types.${option}`)}
          </label>
        ))}
      </fieldset>

      <output
        aria-live="polite"
        aria-label={t("amount")}
        data-testid="quick-entry-amount"
        // The amount being typed stays visible in discreet mode (ADR-054).
        data-discreet-ignore
        className={cn(
          "py-2 text-center text-[40px] leading-none font-semibold tracking-tight tabular-nums",
          amountMinor === 0 && "text-muted-foreground",
          amountMinor > 0 && type === "expense" && "text-expense",
          amountMinor > 0 && type === "income" && "text-income",
        )}
      >
        {type === "expense" && amountMinor > 0 ? "−" : type === "income" && amountMinor > 0 ? "+" : ""}
        {amountLabel}
      </output>

      <div className="flex flex-wrap justify-center gap-2">
        <label className="relative flex min-h-11 items-center gap-2 rounded-pill border px-4 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
          <span className="sr-only">{type === "transfer" ? t("fromAccount") : t("account")}</span>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="max-w-40 appearance-none truncate bg-transparent pr-5 outline-none"
          >
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 size-4 text-muted-foreground" aria-hidden />
        </label>
        {entryKind === "single" ? (
          <label className="flex min-h-11 items-center gap-2 rounded-pill border px-4 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">{t("date")}</span>
            <input
              type="date"
              required
              value={occurredOn}
              aria-describedby={scheduled ? "qe-kind-hint" : undefined}
              onChange={(e) => setOccurredOn(e.target.value || today)}
              className="bg-transparent outline-none"
            />
          </label>
        ) : null}
      </div>

      <fieldset className="flex flex-col gap-3" data-testid="quick-entry-kind">
        <legend className="sr-only">{t("kind.label")}</legend>
        <div
          className={cn(
            "grid gap-1 rounded-card bg-surface-muted p-1",
            kindOptions.length === 4 ? "grid-cols-4" : "grid-cols-2",
          )}
        >
          {kindOptions.map((option) => (
            <label
              key={option}
              className={cn(
                "flex min-h-10 cursor-pointer items-center justify-center rounded-md px-1 text-center text-[13px] leading-tight font-medium transition-colors transition-base has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                entryKind === option ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              <input
                type="radio"
                name="entry-kind"
                className="sr-only"
                checked={entryKind === option}
                onChange={() => {
                  setKind(option);
                  if (option === "recurring" && recurringRepeat === "monthEnd") setOccurredOn(monthEnd(occurredOn));
                }}
              />
              {t(`kind.${option === "single" && type !== "expense" ? "once" : option}`)}
            </label>
          ))}
        </div>
        {entryKind === "installments" ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qe-installments">{t("installmentsCount")}</Label>
              <NativeSelect
                id="qe-installments"
                value={String(installments)}
                onChange={(e) => setInstallments(Number(e.target.value))}
              >
                {Array.from({ length: MAX_INSTALLMENTS - 1 }, (_, i) => i + MIN_INSTALLMENTS).map((n) => (
                  <option key={n} value={n}>
                    {t("installmentsShort", { count: n })}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <DueDateField
              label={t("firstInstallmentOn")}
              value={occurredOn}
              onChange={(day) => setOccurredOn(day || today)}
            />
          </div>
        ) : entryKind === "subscription" ? (
          <DueDateField label={t("chargeOn")} value={occurredOn} onChange={(day) => setOccurredOn(day || today)} />
        ) : entryKind === "recurring" ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qe-repeat">{t("repeat")}</Label>
              <NativeSelect
                id="qe-repeat"
                value={recurringRepeat}
                onChange={(e) => {
                  const next = e.target.value as Repeat;
                  setRecurringRepeat(next);
                  // End of month: the entry and every repeat fall on the month's
                  // last day (28, 29, 30 or 31).
                  if (next === "monthEnd") setOccurredOn(monthEnd(occurredOn));
                }}
              >
                <option value="weekly">{t("repeatWeekly")}</option>
                <option value="monthly">{t("repeatMonthly")}</option>
                <option value="monthEnd">{t("repeatMonthEnd")}</option>
                <option value="yearly">{t("repeatYearly")}</option>
              </NativeSelect>
            </div>
            <DueDateField
              label={t(type === "income" ? "firstIncomeOn" : type === "expense" ? "firstDueOn" : "firstOn")}
              value={occurredOn}
              onChange={(day) => {
                const next = day || today;
                setOccurredOn(recurringRepeat === "monthEnd" ? monthEnd(next) : next);
              }}
            />
          </div>
        ) : null}
        {entryKind !== "single" || scheduled ? (
          <p id="qe-kind-hint" className="text-xs text-muted-foreground" data-testid="quick-entry-kind-hint">
            {kindHint()}
          </p>
        ) : null}
      </fieldset>

      <button
        type="button"
        className="flex min-h-11 items-center justify-center gap-1 text-sm font-medium text-primary"
        aria-expanded={showMore}
        aria-controls="quick-entry-more"
        onClick={() => setShowMore((v) => !v)}
      >
        {t("moreDetails")}
        <ChevronDown
          className={cn("size-4 transition-transform transition-base", showMore && "rotate-180")}
          aria-hidden
        />
      </button>
      {showMore ? (
        <div id="quick-entry-more" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="qe-description">{t("description")}</Label>
            <Input
              id="qe-description"
              value={description}
              maxLength={120}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="qe-tags">{t("tags")}</Label>
            <Input
              id="qe-tags"
              value={tagsText}
              placeholder={t("tagsPlaceholder")}
              onChange={(e) => setTagsText(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="qe-notes">{t("notes")}</Label>
            <textarea
              id="qe-notes"
              value={notes}
              maxLength={2000}
              rows={2}
              onChange={(e) => setNotes(e.target.value)}
              className="min-h-11 w-full rounded-md border bg-surface px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
          {canPrivate ? (
            <SwitchRow
              id="qe-private"
              label={t("private")}
              hint={t("privateHint")}
              checked={isPrivate}
              onChange={setIsPrivate}
            />
          ) : null}
          {canSplit ? (
            <SwitchRow
              id="qe-split"
              label={t("splitEqually")}
              hint={t("splitEquallyHint", { count: data.members.length })}
              checked={splitEqually}
              onChange={setSplitEqually}
            />
          ) : null}
          <p className="text-xs text-muted-foreground">{t("attachmentsHint")}</p>
        </div>
      ) : null}

      <Keypad onKey={(key) => setDigits((d) => pressKeypad(d, key))} backspaceLabel={t("backspace")} />
      <Button type="submit" size="lg" disabled={amountMinor === 0}>
        {type === "transfer" ? t("nextDestination") : t("nextCategory")}
      </Button>
    </form>
  );
}

function DueDateField({ label, value, onChange }: { label: string; value: string; onChange: (day: string) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor="qe-due-on">{label}</Label>
      <Input
        id="qe-due-on"
        type="date"
        required
        className="block"
        value={value}
        aria-describedby="qe-kind-hint"
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function SwitchRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex flex-col">
        <Label htmlFor={id}>{label}</Label>
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} aria-describedby={`${id}-hint`} />
    </div>
  );
}
