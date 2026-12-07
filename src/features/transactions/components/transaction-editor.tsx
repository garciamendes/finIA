"use client";

import { Loader2, RotateCcw, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { minorToInput, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { deleteTransaction, restoreTransaction, updateTransaction } from "../actions";
import type { TransactionDetail } from "../queries";
import { Switch } from "@/components/ui/switch";
import { initialSplitState, SplitEditor, splitFromState } from "@/features/splits/components/split-editor";
import { useBudgetAlertToast } from "./budget-alert";
import { useQuickEntry } from "./quick-entry/quick-entry-provider";

type Option = { id: string; name: string };
type CategoryOption = Option & { parentId: string | null; kind: "expense" | "income"; archived: boolean };

export function TransactionEditor({
  transaction,
  accounts,
  categories,
  tagSuggestions,
  currency,
  canEdit,
  isTab = false,
  members,
  userId,
}: {
  transaction: TransactionDetail;
  accounts: Option[];
  categories: CategoryOption[];
  tagSuggestions: string[];
  currency: string;
  canEdit: boolean;
  /** A running tab (ADR-057): the amount is the sum of its purchases and it stays an unsplit expense. */
  isTab?: boolean;
  members: Option[];
  userId: string;
}) {
  const t = useTranslations("transactions");
  const tq = useTranslations("quickEntry");
  const tc = useTranslations("common");
  const tv = useTranslations("validation");
  const tErrors = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const quickEntry = useQuickEntry();
  const errorMessage = useActionErrorMessage();
  const [saving, setSaving] = useState(false);
  const [type, setType] = useState(transaction.type);
  const [amount, setAmount] = useState(minorToInput(transaction.amountMinor, currency, locale));
  const [accountId, setAccountId] = useState(transaction.accountId);
  const [toAccountId, setToAccountId] = useState(transaction.toAccountId ?? "");
  const [categoryId, setCategoryId] = useState(transaction.categoryId ?? "");
  const [occurredOn, setOccurredOn] = useState(transaction.occurredOn);
  const [description, setDescription] = useState(transaction.description ?? "");
  const [notes, setNotes] = useState(transaction.notes ?? "");
  const [tagsText, setTagsText] = useState(transaction.tags.join(", "));
  const [isPrivate, setIsPrivate] = useState(transaction.isPrivate);
  const [paidBy, setPaidBy] = useState(transaction.paidBy ?? transaction.createdBy ?? "");
  const [splitState, setSplitState] = useState(() =>
    initialSplitState(transaction.splitMode, transaction.splits, transaction.amountMinor, currency, locale),
  );
  const showBudgetAlert = useBudgetAlertToast();
  const amountMinor = parseAmount(amount, currency);
  const isAuthor = transaction.createdBy === userId;
  const canSplit = type === "expense" && !isPrivate && members.length > 1 && !isTab;
  const split = canSplit ? splitFromState(splitState, amountMinor ?? 0, currency) : { split: null, error: null };
  const deleted = transaction.deletedAt !== null;
  const kindCategories = type === "transfer" ? [] : categories.filter((c) => c.kind === type);
  const parents = kindCategories.filter((c) => !c.parentId);

  async function run<T>(
    action: () => Promise<{ ok: true; data: T } | { ok: false; error: Parameters<typeof errorMessage>[0] }>,
    onOk: (data: T) => void,
  ) {
    setSaving(true);
    try {
      const result = await action();
      if (!result.ok) toast.error(errorMessage(result.error));
      else onOk(result.data);
    } catch {
      toast.error(tErrors("offline"));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    void run(
      () => deleteTransaction({ id: transaction.id }),
      () => {
        quickEntry?.notifyDeleted(transaction.id);
        router.push("/transactions");
      },
    );
  }

  if (deleted) {
    return (
      <Alert variant="warning">
        <Trash2 aria-hidden />
        <AlertTitle>{t("deletedBanner")}</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          {canEdit ? (
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() =>
                run(
                  () => restoreTransaction({ id: transaction.id }),
                  () => router.refresh(),
                )
              }
            >
              <RotateCcw aria-hidden />
              {t("restore")}
            </Button>
          ) : null}
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (amountMinor === null || amountMinor <= 0 || split.error) return;
        void run(
          () =>
            updateTransaction({
              id: transaction.id,
              type,
              amountMinor,
              accountId,
              toAccountId: type === "transfer" ? toAccountId || null : null,
              categoryId: type === "transfer" ? null : categoryId || null,
              occurredOn,
              description,
              notes,
              tags: tagsText
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              isPrivate: type !== "transfer" && isPrivate,
              paidBy: paidBy || null,
              split: split.split,
            }),
          (data) => {
            showBudgetAlert(data?.budgetAlert);
            toast.success(t("saved"));
            router.refresh();
          },
        );
      }}
    >
      <fieldset disabled={!canEdit || saving} className="flex flex-col gap-4">
        <div
          className="grid auto-cols-fr grid-flow-col gap-1 rounded-pill bg-surface-muted p-1"
          role="radiogroup"
          aria-label={tq("type")}
        >
          {(isTab ? (["expense"] as const) : (["expense", "income", "transfer"] as const)).map((option) => (
            <label
              key={option}
              className={cn(
                "flex min-h-10 cursor-pointer items-center justify-center rounded-pill px-3 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                type === option ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name="type"
                checked={type === option}
                onChange={() => {
                  setType(option);
                  setCategoryId("");
                }}
              />
              {tq(`types.${option}`)}
            </label>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tx-amount">{tq("amount")}</Label>
            <Input
              id="tx-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              readOnly={isTab}
              aria-invalid={amountMinor === null || amountMinor <= 0}
              aria-describedby={
                amountMinor === null || amountMinor <= 0 ? "tx-amount-error" : isTab ? "tx-amount-tab" : undefined
              }
              className={cn("tabular-nums", isTab && "bg-surface-muted")}
            />
            {isTab ? (
              <p id="tx-amount-tab" className="text-xs text-muted-foreground">
                {t("tabAmountHint")}
              </p>
            ) : null}
            {amountMinor === null || amountMinor <= 0 ? (
              <p id="tx-amount-error" className="text-sm text-destructive">
                {tv("amountInvalid")}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tx-date">{tq("date")}</Label>
            <Input
              id="tx-date"
              type="date"
              required
              value={occurredOn}
              onChange={(e) => setOccurredOn(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tx-account">{type === "transfer" ? tq("fromAccount") : tq("account")}</Label>
            <NativeSelect id="tx-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          {type === "transfer" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tx-to">{tq("toAccount")}</Label>
              <NativeSelect id="tx-to" value={toAccountId} required onChange={(e) => setToAccountId(e.target.value)}>
                <option value="" disabled>
                  {tq("pickDestination")}
                </option>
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
              <Label htmlFor="tx-category">{t("category")}</Label>
              <NativeSelect id="tx-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">{t("uncategorized")}</option>
                {parents.flatMap((p) =>
                  [p, ...kindCategories.filter((c) => c.parentId === p.id)]
                    .filter((c) => !c.archived || c.id === categoryId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.parentId ? `— ${c.name}` : c.name}
                      </option>
                    )),
                )}
              </NativeSelect>
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tx-description">{tq("description")}</Label>
          <Input
            id="tx-description"
            value={description}
            maxLength={120}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tx-tags">{tq("tags")}</Label>
          <Input
            id="tx-tags"
            value={tagsText}
            list="tx-tag-suggestions"
            placeholder={tq("tagsPlaceholder")}
            onChange={(e) => setTagsText(e.target.value)}
          />
          <datalist id="tx-tag-suggestions">
            {tagSuggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tx-notes">{tq("notes")}</Label>
          <textarea
            id="tx-notes"
            value={notes}
            maxLength={2000}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-11 w-full rounded-md border bg-surface px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
          />
        </div>
        {type !== "transfer" ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col">
              <Label htmlFor="tx-private">{tq("private")}</Label>
              <span id="tx-private-hint" className="text-xs text-muted-foreground">
                {isAuthor ? tq("privateHint") : t("privateAuthorOnly")}
              </span>
            </div>
            <Switch
              id="tx-private"
              checked={isPrivate}
              onCheckedChange={setIsPrivate}
              disabled={!isAuthor}
              aria-describedby="tx-private-hint"
            />
          </div>
        ) : null}
        {members.length > 1 && type === "expense" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tx-paid-by">{t("paidBy")}</Label>
            <NativeSelect id="tx-paid-by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        {canSplit ? (
          <SplitEditor
            state={splitState}
            onChange={setSplitState}
            members={members}
            amountMinor={amountMinor ?? 0}
            currency={currency}
          />
        ) : null}
      </fieldset>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving || amountMinor === null || amountMinor <= 0 || split.error !== null}>
            {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {saving ? tc("saving") : tc("save")}
          </Button>
          <Button type="button" variant="ghost" className="text-destructive" onClick={remove} disabled={saving}>
            <Trash2 aria-hidden />
            {tc("delete")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("readOnly")}</p>
      )}
    </form>
  );
}
