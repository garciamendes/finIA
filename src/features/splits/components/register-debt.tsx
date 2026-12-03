"use client";

import { Loader2, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { formatMoney, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { recordSettlement } from "../actions";

type Member = { id: string; name: string };
type Direction = "owesMe" | "iOwe";

/**
 * "Register a debt" in one screen: who owes whom (relative to the person
 * registering), how much, and an optional note. No account, category or split.
 */
export function RegisterDebt({
  householdId,
  userId,
  members,
  currency,
  today,
}: {
  householdId: string;
  userId: string;
  members: Member[];
  currency: string;
  today: string;
}) {
  const t = useTranslations("splits");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const others = members.filter((m) => m.id !== userId);
  if (others.length === 0) return null;
  return (
    <>
      <Button
        onClick={() => {
          setSession((s) => s + 1);
          setOpen(true);
        }}
      >
        <Plus aria-hidden />
        {t("registerDebt")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")} aria-describedby={undefined}>
          <SheetTitle>{t("registerDebt")}</SheetTitle>
          <DebtForm
            key={session}
            householdId={householdId}
            userId={userId}
            others={others}
            currency={currency}
            today={today}
            onDone={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function DebtForm({
  householdId,
  userId,
  others,
  currency,
  today,
  onDone,
}: {
  householdId: string;
  userId: string;
  others: Member[];
  currency: string;
  today: string;
  onDone: () => void;
}) {
  const t = useTranslations("splits");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [direction, setDirection] = useState<Direction>("owesMe");
  const [personId, setPersonId] = useState(others.length === 1 ? others[0]!.id : "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const amountMinor = parseAmount(amount, currency);
  const person = others.find((m) => m.id === personId);
  const valid = person !== undefined && amountMinor !== null && amountMinor > 0 && date !== "";
  const preview =
    valid && person
      ? t(direction === "owesMe" ? "debtPreviewOwesYou" : "debtPreviewYouOwe", {
          name: person.name,
          amount: formatMoney(amountMinor, currency, locale),
        })
      : null;

  const pill =
    "flex min-h-11 cursor-pointer items-center justify-center rounded-pill px-4 text-sm font-medium transition-colors transition-base has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring";

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || !person) return;
        setSaving(true);
        try {
          const result = await recordSettlement({
            id: crypto.randomUUID(),
            householdId,
            kind: "debt",
            fromUserId: direction === "owesMe" ? person.id : userId,
            toUserId: direction === "owesMe" ? userId : person.id,
            amountMinor,
            settledOn: date,
            note,
          });
          if (!result.ok) toast.error(errorMessage(result.error));
          else {
            toast.success(t("debtSaved"));
            onDone();
            router.refresh();
          }
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setSaving(false);
        }
      }}
    >
      <fieldset className="grid grid-cols-2 gap-1 rounded-pill bg-surface-muted p-1">
        <legend className="sr-only">{t("debtDirection")}</legend>
        {(["owesMe", "iOwe"] as const).map((option) => (
          <label
            key={option}
            className={cn(
              pill,
              "min-h-10",
              direction === option ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            <input
              type="radio"
              name="debt-direction"
              className="sr-only"
              checked={direction === option}
              onChange={() => setDirection(option)}
            />
            {t(option === "owesMe" ? "debtOwesMe" : "debtIOwe")}
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t(direction === "owesMe" ? "debtWhoOwes" : "debtToWhom")}</legend>
        <div className="flex flex-wrap gap-2">
          {others.map((m) => (
            <label
              key={m.id}
              className={cn(
                pill,
                "border",
                personId === m.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-surface text-foreground hover:bg-surface-muted",
              )}
            >
              <input
                type="radio"
                name="debt-person"
                className="sr-only"
                checked={personId === m.id}
                onChange={() => setPersonId(m.id)}
              />
              {m.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="debt-amount">{t("debtAmount")}</Label>
        <Input
          id="debt-amount"
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          placeholder={formatMoney(0, currency, locale)}
          className="h-14 text-2xl font-semibold tabular-nums"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="debt-note">{t("debtNote")}</Label>
          <Input
            id="debt-note"
            maxLength={120}
            placeholder={t("debtNotePlaceholder")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="debt-date">{t("debtDate")}</Label>
          <Input
            id="debt-date"
            type="date"
            required
            className="w-40"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
      </div>

      <p aria-live="polite" className="min-h-5 text-center text-sm font-medium">
        {preview}
      </p>

      <Button type="submit" size="lg" disabled={saving || !valid}>
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t("saveDebt")}
      </Button>
    </form>
  );
}
