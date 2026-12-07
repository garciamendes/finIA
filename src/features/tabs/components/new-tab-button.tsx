"use client";

import { Loader2, Plus, RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { monthEnd } from "@/lib/dates";
import { parseAmount } from "@/lib/money";
import { createTab } from "../actions";

type Option = { id: string; name: string };
type CategoryOption = Option & { parentId: string | null };

export type TabPrefill = { name: string; accountId: string; categoryId: string | null; dueOn: string };

/** "New tab" (or "Start next month's" when `prefill` comes from a paid tab). */
export function NewTabButton({
  householdId,
  accounts,
  categories,
  currency,
  today,
  prefill,
  variant = "default",
}: {
  householdId: string;
  accounts: Option[];
  /** Expense categories that are not archived. */
  categories: CategoryOption[];
  currency: string;
  today: string;
  prefill?: TabPrefill;
  variant?: "default" | "outline";
}) {
  const t = useTranslations("tabs");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  return (
    <>
      <Button
        variant={variant}
        size={prefill ? "sm" : "default"}
        onClick={() => {
          setSession((s) => s + 1);
          setOpen(true);
        }}
      >
        {prefill ? <RotateCw aria-hidden /> : <Plus aria-hidden />}
        {prefill ? t("startNext") : t("new")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")} aria-describedby={undefined}>
          <SheetTitle>{prefill ? t("startNextTitle", { name: prefill.name }) : t("newTitle")}</SheetTitle>
          <p className="-mt-2 text-sm text-muted-foreground">{t("newHint")}</p>
          <NewTabForm
            key={session}
            householdId={householdId}
            accounts={accounts}
            categories={categories}
            currency={currency}
            today={today}
            prefill={prefill}
            onDone={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function NewTabForm({
  householdId,
  accounts,
  categories,
  currency,
  today,
  prefill,
  onDone,
}: {
  householdId: string;
  accounts: Option[];
  categories: CategoryOption[];
  currency: string;
  today: string;
  prefill?: TabPrefill;
  onDone: () => void;
}) {
  const t = useTranslations("tabs");
  const tv = useTranslations("validation");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(prefill?.name ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [accountId, setAccountId] = useState(
    prefill && accounts.some((a) => a.id === prefill.accountId) ? prefill.accountId : (accounts[0]?.id ?? ""),
  );
  const [categoryId, setCategoryId] = useState(prefill?.categoryId ?? "");
  const [dueOn, setDueOn] = useState(prefill?.dueOn ?? monthEnd(today));
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const amountMinor = parseAmount(amount, currency);
  const amountInvalid = amountMinor === null || amountMinor <= 0;
  const nameInvalid = name.trim() === "";
  const parents = categories.filter((c) => !c.parentId);

  return (
    <form
      className="flex flex-col gap-4"
      data-testid="tab-new-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setTouched(true);
        if (amountInvalid || nameInvalid || !accountId || saving) return;
        setSaving(true);
        const result = await createTab({
          id,
          householdId,
          name,
          accountId,
          categoryId: categoryId || null,
          dueOn: dueOn || monthEnd(today),
          first: { amountMinor, occurredOn: today, note },
        }).catch(() => null);
        setSaving(false);
        if (!result?.ok) {
          toast.error(errorMessage(result ? result.error : "unexpected"));
          return;
        }
        toast.success(t("created", { name: name.trim() }));
        router.refresh();
        onDone();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tab-name">{t("name")}</Label>
        <Input
          id="tab-name"
          maxLength={120}
          placeholder={t("namePlaceholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={touched && nameInvalid}
        />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tab-first-amount">{t("firstAmount")}</Label>
          <Input
            id="tab-first-amount"
            inputMode="decimal"
            placeholder="0,00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={touched && amountInvalid}
            className="tabular-nums"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tab-first-note">{t("note")}</Label>
          <Input
            id="tab-first-note"
            maxLength={120}
            placeholder={t("notePlaceholder")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {touched && amountInvalid ? <p className="text-sm text-destructive">{tv("amountInvalid")}</p> : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tab-due">{t("due")}</Label>
        <Input id="tab-due" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
        <p className="text-xs text-muted-foreground">{t("dueHint")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tab-account">{t("account")}</Label>
          <NativeSelect id="tab-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tab-category">{t("category")}</Label>
          <NativeSelect id="tab-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{t("noCategory")}</option>
            {parents.map((p) => {
              const children = categories.filter((c) => c.parentId === p.id);
              return children.length ? (
                <optgroup key={p.id} label={p.name}>
                  <option value={p.id}>{p.name}</option>
                  {children.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              );
            })}
          </NativeSelect>
        </div>
      </div>
      <Button type="submit" disabled={saving}>
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
        {t("createSubmit")}
      </Button>
    </form>
  );
}
