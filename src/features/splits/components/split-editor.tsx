"use client";

import { useLocale, useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { SplitInput } from "@/features/transactions/schemas";
import { formatMoney, minorToInput, parseAmount } from "@/lib/money";
import { equalShares, sharesToBasisPoints, type Share, type SplitMode } from "../shares";

export type SplitState = {
  mode: SplitMode | "";
  included: string[];
  /** Percent ("33,5") or amount text per member, depending on the mode. */
  values: Record<string, string>;
};

export function initialSplitState(
  mode: SplitMode | null,
  shares: Share[],
  amountMinor: number,
  currency: string,
  locale: string,
): SplitState {
  if (!mode) return { mode: "", included: [], values: {} };
  const included = shares.map((s) => s.userId);
  if (mode === "percentage") {
    const bps = sharesToBasisPoints(amountMinor, shares);
    return {
      mode,
      included,
      values: Object.fromEntries(
        bps.map((b) => [b.userId, String(b.basisPoints / 100).replace(".", locale === "en" ? "." : ",")]),
      ),
    };
  }
  return {
    mode,
    included,
    values: Object.fromEntries(shares.map((s) => [s.userId, minorToInput(s.shareMinor, currency, locale)])),
  };
}

function percentToBps(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) : null;
}

/** The split to send, or an error key when the inputs do not add up. */
export function splitFromState(
  state: SplitState,
  amountMinor: number,
  currency: string,
): { split: SplitInput | null; error: "members" | "percent" | "total" | null } {
  if (!state.mode) return { split: null, error: null };
  if (state.included.length < 2) return { split: null, error: "members" };
  if (state.mode === "equal") {
    return { split: { mode: "equal", members: state.included.map((userId) => ({ userId, value: 0 })) }, error: null };
  }
  if (state.mode === "percentage") {
    const members = state.included.map((userId) => ({ userId, value: percentToBps(state.values[userId] ?? "") ?? -1 }));
    const total = members.reduce((a, m) => a + m.value, 0);
    if (members.some((m) => m.value < 0) || total !== 10_000) return { split: null, error: "percent" };
    return { split: { mode: "percentage", members }, error: null };
  }
  const members = state.included.map((userId) => ({
    userId,
    value: parseAmount(state.values[userId] ?? "", currency) ?? -1,
  }));
  if (members.some((m) => m.value < 0) || members.reduce((a, m) => a + m.value, 0) !== amountMinor)
    return { split: null, error: "total" };
  return { split: { mode: "fixed", members }, error: null };
}

export function SplitEditor({
  state,
  onChange,
  members,
  amountMinor,
  currency,
  disabled,
}: {
  state: SplitState;
  onChange: (state: SplitState) => void;
  members: Array<{ id: string; name: string }>;
  amountMinor: number;
  currency: string;
  disabled?: boolean;
}) {
  const t = useTranslations("splits");
  const locale = useLocale();
  const { error } = splitFromState(state, amountMinor, currency);
  const preview = state.mode === "equal" ? equalShares(amountMinor, state.included) : [];

  function setMode(mode: SplitState["mode"]) {
    const included = state.included.length >= 2 ? state.included : members.map((m) => m.id);
    let values = state.values;
    if (mode === "percentage") {
      const even = equalShares(10_000, included);
      values = Object.fromEntries(
        even.map((s) => [s.userId, String(s.shareMinor / 100).replace(".", locale === "en" ? "." : ",")]),
      );
    } else if (mode === "fixed") {
      values = Object.fromEntries(
        equalShares(amountMinor, included).map((s) => [s.userId, minorToInput(s.shareMinor, currency, locale)]),
      );
    }
    onChange({ mode, included, values });
  }

  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tx-split-mode">{t("label")}</Label>
        <NativeSelect
          id="tx-split-mode"
          value={state.mode}
          onChange={(e) => setMode(e.target.value as SplitState["mode"])}
        >
          <option value="">{t("none")}</option>
          <option value="equal">{t("equal")}</option>
          <option value="percentage">{t("percentage")}</option>
          <option value="fixed">{t("fixed")}</option>
        </NativeSelect>
      </div>
      {state.mode ? (
        <ul className="flex flex-col gap-2" aria-label={t("shares")}>
          {members.map((m) => {
            const included = state.included.includes(m.id);
            const inputId = `split-${m.id}`;
            return (
              <li key={m.id} className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 accent-[var(--primary)]"
                  checked={included}
                  aria-label={t("include", { name: m.name })}
                  onChange={(e) =>
                    onChange({
                      ...state,
                      included: e.target.checked
                        ? [...state.included, m.id]
                        : state.included.filter((id) => id !== m.id),
                    })
                  }
                />
                <label htmlFor={inputId} className="min-w-0 flex-1 truncate text-sm">
                  {m.name}
                </label>
                {state.mode === "equal" ? (
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {included
                      ? formatMoney(preview.find((p) => p.userId === m.id)?.shareMinor ?? 0, currency, locale)
                      : "—"}
                  </span>
                ) : (
                  <div className="flex items-center gap-1">
                    <Input
                      id={inputId}
                      inputMode="decimal"
                      className="w-24 text-right tabular-nums"
                      disabled={!included}
                      value={state.values[m.id] ?? ""}
                      onChange={(e) => onChange({ ...state, values: { ...state.values, [m.id]: e.target.value } })}
                    />
                    {state.mode === "percentage" ? <span className="text-sm text-muted-foreground">%</span> : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}`, { amount: formatMoney(amountMinor, currency, locale) })}
        </p>
      ) : null}
    </fieldset>
  );
}
