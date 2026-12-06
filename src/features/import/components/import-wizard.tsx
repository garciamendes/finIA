"use client";

import { AlertTriangle, FileUp, Landmark, Loader2, Sparkles } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { suggestCategoriesWithAi } from "@/features/ai/actions";
import { fetchBankRows } from "@/features/bank/actions";
import { MAX_CATEGORIZE_LINES } from "@/features/ai/schemas";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { Link, useRouter } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { commitImport, prepareImport, undoImport, type ImportResult } from "../actions";
import { parseCsv } from "../csv";
import type { DateFormat } from "../dates";
import { decodeStatement } from "../decode";
import type { DuplicateStatus } from "../duplicates";
import { applyMapping, guessMapping, type CsvMapping } from "../mapping";
import { parseOfx } from "../ofx";
import type { SuggestionSource } from "../suggest";
import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, type ImportRow } from "../types";

export type ImportAccount = {
  id: string;
  name: string;
  isCard: boolean;
  /** Linked to a bank account through Open Finance (ADR-056). */
  bankLinked?: boolean;
};
export type ImportCategory = { id: string; label: string; kind: "expense" | "income" };

type Line = ImportRow & {
  status: DuplicateStatus;
  suggestion: { categoryId: string; source: SuggestionSource | "ai" } | null;
  selected: boolean;
  categoryId: string | null;
};

type Step =
  | { name: "file" }
  | { name: "map"; cells: string[][]; mapping: CsvMapping }
  | { name: "review"; lines: Line[]; invalid: number };

const PAGE = 100;

export function ImportWizard({
  householdId,
  currency,
  digits,
  accounts,
  categories,
  ai = false,
}: {
  householdId: string;
  currency: string;
  digits: number;
  accounts: ImportAccount[];
  categories: ImportCategory[];
  /** AI is ready for this user: uncategorized lines can be suggested by the model. */
  ai?: boolean;
}) {
  const t = useTranslations("import");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const ids = useId();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [file, setFile] = useState<{ name: string; source: "csv" | "ofx" | "bank" } | null>(null);
  const [step, setStep] = useState<Step>({ name: "file" });
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [warning, setWarning] = useState<string | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const account = accounts.find((a) => a.id === accountId);
  const fmt = (minor: number) => formatMoney(minor, currency, locale);

  async function review(rows: ImportRow[], invalid: number) {
    if (rows.length === 0) {
      toast.error(t("noRows"));
      return;
    }
    if (rows.length > MAX_IMPORT_ROWS) {
      toast.error(t("tooManyRows", { max: MAX_IMPORT_ROWS }));
      return;
    }
    setBusy(true);
    try {
      const result = await prepareImport({ householdId, accountId, rows });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      const lines = rows.map((r, i): Line => {
        const status = result.data.statuses[i]!;
        const suggestion = result.data.suggestions[i] ?? null;
        return {
          ...r,
          status,
          suggestion,
          selected: status.kind === "new",
          categoryId: suggestion?.categoryId ?? null,
        };
      });
      setShown(PAGE);
      setStep({ name: "review", lines, invalid });
    } finally {
      setBusy(false);
    }
  }

  async function onFile(f: File | undefined) {
    setWarning(null);
    if (!f) return;
    if (f.size > MAX_IMPORT_BYTES) {
      toast.error(t("fileTooBig"));
      return;
    }
    const text = decodeStatement(await f.arrayBuffer());
    const isOfx = /\.(ofx|qfx)$/i.test(f.name) || /<OFX>/i.test(text.slice(0, 4000));
    setFile({ name: f.name.slice(0, 200), source: isOfx ? "ofx" : "csv" });
    if (isOfx) {
      try {
        const st = parseOfx(text, digits);
        if (st.currency && st.currency !== currency)
          setWarning(t("currencyMismatch", { file: st.currency, household: currency }));
        await review(st.rows, st.invalid);
      } catch {
        toast.error(t("unreadable"));
      }
      return;
    }
    const cells = parseCsv(text);
    const mapping = guessMapping(cells);
    if (!mapping) {
      toast.error(t("unreadable"));
      return;
    }
    // Card statements usually list purchases as positive amounts.
    if (account?.isCard) {
      const { rows } = applyMapping(cells, mapping, digits);
      const positive = rows.filter((r) => r.amountMinor > 0).length;
      if (positive > rows.length / 2) mapping.invert = true;
    }
    setStep({ name: "map", cells, mapping });
  }

  async function fromBank() {
    setWarning(null);
    setBusy(true);
    let result: Awaited<ReturnType<typeof fetchBankRows>>;
    try {
      result = await fetchBankRows({ householdId, accountId });
    } finally {
      setBusy(false);
    }
    if (!result.ok) {
      toast.error(errorMessage(result.error, result.retryAfterSeconds));
      return;
    }
    if (result.data.rows.length === 0) {
      toast.info(t("bankNothingNew"));
      return;
    }
    setFile({ name: `Open Finance · ${result.data.label}`.slice(0, 200), source: "bank" });
    await review(result.data.rows, result.data.invalid);
  }

  async function submit(lines: Line[]) {
    const chosen = lines.filter((l) => l.selected && l.status.kind !== "exact");
    if (chosen.length === 0 || !file) return;
    setBusy(true);
    try {
      const result = await commitImport({
        id: crypto.randomUUID(),
        householdId,
        accountId,
        source: file.source,
        fileName: file.name,
        rows: chosen.map(({ date, amountMinor, description, externalId, categoryId }) => ({
          date,
          amountMinor,
          description,
          externalId,
          categoryId,
        })),
      });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      toast.success(t("imported", { count: result.data.imported }));
      setDone(result.data);
      setStep({ name: "file" });
      setFile(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function undo(batchId: string) {
    setBusy(true);
    try {
      const result = await undoImport({ id: batchId });
      if (!result.ok) toast.error(errorMessage(result.error));
      else {
        toast.success(t("undone", { count: result.data.removed }));
        setDone(null);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  if (accounts.length === 0) return <p className="text-sm text-muted-foreground">{t("noAccounts")}</p>;

  return (
    <div className="flex flex-col gap-4">
      {done ? (
        <div className="flex flex-col gap-3 rounded-card border bg-surface p-4" role="status" data-testid="import-done">
          <p className="font-medium">{t("doneTitle", { count: done.imported })}</p>
          {done.skipped > 0 ? (
            <p className="text-sm text-muted-foreground">{t("doneSkipped", { count: done.skipped })}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/transactions">{t("seeEntries")}</Link>
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => undo(done.batchId)}>
              {t("undo")}
            </Button>
          </div>
        </div>
      ) : null}

      {step.name === "file" ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${ids}-account`}>{t("account")}</Label>
            <NativeSelect id={`${ids}-account`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          {account?.bankLinked ? (
            <div className="flex flex-col gap-2 rounded-card border bg-surface p-4">
              <p className="text-sm text-muted-foreground">{t("bankHint")}</p>
              <Button
                type="button"
                className="self-start"
                disabled={busy}
                onClick={() => void fromBank()}
                data-testid="import-from-bank"
              >
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Landmark aria-hidden />}
                {t("fromBank")}
              </Button>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${ids}-file`}>{t("file")}</Label>
            <label
              className={cn(
                "flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-card border border-dashed bg-surface p-4 text-center text-sm hover:bg-surface-muted",
                busy && "pointer-events-none opacity-60",
              )}
            >
              {busy ? (
                <Loader2 className="size-5 animate-spin" aria-hidden />
              ) : (
                <FileUp className="size-5" aria-hidden />
              )}
              <span className="font-medium">{t("chooseFile")}</span>
              <span className="text-muted-foreground">{t("fileHint")}</span>
              <input
                id={`${ids}-file`}
                type="file"
                accept=".csv,.txt,.ofx,.qfx,text/csv,application/x-ofx"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  void onFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </div>
      ) : null}

      {step.name === "map" ? (
        <MappingStep
          cells={step.cells}
          mapping={step.mapping}
          digits={digits}
          busy={busy}
          fmt={fmt}
          onChange={(mapping) => setStep({ ...step, mapping })}
          onBack={() => setStep({ name: "file" })}
          onContinue={(rows, invalid) => review(rows, invalid)}
        />
      ) : null}

      {step.name === "review" ? (
        <ReviewStep
          lines={step.lines}
          invalid={step.invalid}
          warning={warning}
          categories={categories}
          ai={ai}
          shown={shown}
          busy={busy}
          fmt={fmt}
          onShowMore={() => setShown((s) => s + PAGE)}
          onChange={(lines) => setStep({ ...step, lines })}
          onBack={() => setStep({ name: "file" })}
          onSubmit={() => submit(step.lines)}
        />
      ) : null}
    </div>
  );
}

/** A statement day (YYYY-MM-DD) in the user's language, e.g. "1 de nov. de 2026". */
function useDay() {
  const format = useFormatter();
  return (day: string) => format.dateTime(dayToDate(day), { dateStyle: "medium", timeZone: "UTC" });
}

function MappingStep({
  cells,
  mapping,
  digits,
  busy,
  fmt,
  onChange,
  onBack,
  onContinue,
}: {
  cells: string[][];
  mapping: CsvMapping;
  digits: number;
  busy: boolean;
  fmt: (minor: number) => string;
  onChange: (mapping: CsvMapping) => void;
  onBack: () => void;
  onContinue: (rows: ImportRow[], invalid: number) => void;
}) {
  const t = useTranslations("import");
  const day = useDay();
  const ids = useId();
  const width = Math.max(...cells.slice(0, 20).map((r) => r.length));
  const header = mapping.hasHeader ? cells[0]! : null;
  const columns = [...Array(width).keys()].map((i) => ({
    value: i,
    label: header?.[i] ? `${i + 1}. ${header[i]}` : t("column", { n: i + 1 }),
  }));
  const result = useMemo(() => applyMapping(cells, mapping, digits), [cells, mapping, digits]);
  const preview = result.rows.slice(0, 3);
  const set = (patch: Partial<CsvMapping>) => onChange({ ...mapping, ...patch });

  const columnSelect = (id: string, label: string, value: number, onSelect: (v: number) => void, optional = false) => (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} value={value} onChange={(e) => onSelect(Number(e.target.value))}>
        {optional ? <option value={-1}>{t("none")}</option> : null}
        {columns.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );

  return (
    <div className="flex flex-col gap-4" data-testid="import-mapping">
      <div className="flex flex-col gap-1">
        <h2 className="font-medium">{t("mappingTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("mappingDescription")}</p>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-left text-xs">
          <tbody>
            {cells.slice(0, 4).map((row, r) => (
              <tr key={r} className={cn("border-b last:border-0", r === 0 && mapping.hasHeader && "font-medium")}>
                {[...Array(width).keys()].map((i) => (
                  <td key={i} className="max-w-40 truncate px-2 py-1.5">
                    {row[i] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`${ids}-header`}>{t("hasHeader")}</Label>
        <Switch id={`${ids}-header`} checked={mapping.hasHeader} onCheckedChange={(v) => set({ hasHeader: v })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {columnSelect(`${ids}-date`, t("dateColumn"), mapping.date, (v) => set({ date: v }))}
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-format`}>{t("dateFormat")}</Label>
          <NativeSelect
            id={`${ids}-format`}
            value={mapping.dateFormat}
            onChange={(e) => set({ dateFormat: e.target.value as DateFormat })}
          >
            <option value="dmy">{t("formats.dmy")}</option>
            <option value="mdy">{t("formats.mdy")}</option>
            <option value="ymd">{t("formats.ymd")}</option>
          </NativeSelect>
        </div>
        {columnSelect(`${ids}-desc`, t("descriptionColumn"), mapping.description, (v) => set({ description: v }), true)}
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-mode`}>{t("amountMode")}</Label>
          <NativeSelect
            id={`${ids}-mode`}
            value={mapping.amount.kind}
            onChange={(e) =>
              set({
                amount:
                  e.target.value === "single"
                    ? {
                        kind: "single",
                        column: mapping.amount.kind === "single" ? mapping.amount.column : mapping.amount.debit,
                      }
                    : {
                        kind: "split",
                        debit: mapping.amount.kind === "single" ? mapping.amount.column : mapping.amount.debit,
                        credit:
                          mapping.amount.kind === "split"
                            ? mapping.amount.credit
                            : Math.min(width - 1, (mapping.amount.kind === "single" ? mapping.amount.column : 0) + 1),
                      },
              })
            }
          >
            <option value="single">{t("amountSingle")}</option>
            <option value="split">{t("amountSplit")}</option>
          </NativeSelect>
        </div>
        {mapping.amount.kind === "single" ? (
          columnSelect(`${ids}-amount`, t("amountColumn"), mapping.amount.column, (v) =>
            set({ amount: { kind: "single", column: v } }),
          )
        ) : (
          <>
            {columnSelect(`${ids}-debit`, t("debitColumn"), mapping.amount.debit, (v) =>
              set({
                amount: {
                  kind: "split",
                  debit: v,
                  credit: mapping.amount.kind === "split" ? mapping.amount.credit : 0,
                },
              }),
            )}
            {columnSelect(`${ids}-credit`, t("creditColumn"), mapping.amount.credit, (v) =>
              set({
                amount: { kind: "split", debit: mapping.amount.kind === "split" ? mapping.amount.debit : 0, credit: v },
              }),
            )}
          </>
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="flex flex-col">
          <Label htmlFor={`${ids}-invert`}>{t("invert")}</Label>
          <span id={`${ids}-invert-hint`} className="text-xs text-muted-foreground">
            {t("invertHint")}
          </span>
        </span>
        <Switch
          id={`${ids}-invert`}
          aria-describedby={`${ids}-invert-hint`}
          checked={mapping.invert}
          onCheckedChange={(v) => set({ invert: v })}
        />
      </div>
      <div className="flex flex-col gap-1 rounded-md bg-surface-muted p-3 text-sm" aria-live="polite">
        <p>{t("readLines", { count: result.rows.length })}</p>
        {result.invalidLines.length ? (
          <p className="text-muted-foreground">
            {t("skippedLines", {
              count: result.invalidLines.length,
              lines: result.invalidLines.slice(0, 5).join(", "),
            })}
          </p>
        ) : null}
        {preview.map((r) => (
          <p key={r.externalId} className="flex justify-between gap-3 text-xs">
            <span className="truncate">
              {day(r.date)} · {r.description}
            </span>
            <span className={cn("shrink-0 tabular-nums", r.amountMinor < 0 ? "text-expense" : "text-income")}>
              {fmt(r.amountMinor)}
            </span>
          </p>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || result.rows.length === 0}
          onClick={() => onContinue(result.rows, result.invalidLines.length)}
        >
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {t("continue")}
        </Button>
        <Button variant="ghost" onClick={onBack}>
          {t("back")}
        </Button>
      </div>
    </div>
  );
}

function ReviewStep({
  lines,
  invalid,
  warning,
  categories,
  ai,
  shown,
  busy,
  fmt,
  onShowMore,
  onChange,
  onBack,
  onSubmit,
}: {
  lines: Line[];
  invalid: number;
  warning: string | null;
  categories: ImportCategory[];
  ai: boolean;
  shown: number;
  busy: boolean;
  fmt: (minor: number) => string;
  onShowMore: () => void;
  onChange: (lines: Line[]) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  const t = useTranslations("import");
  const day = useDay();
  const ids = useId();
  const errorMessage = useActionErrorMessage();
  const [suggesting, setSuggesting] = useState(false);
  const missing = lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.status.kind !== "exact" && !l.categoryId && l.description.trim());

  async function suggestWithAi() {
    const batch = missing.slice(0, MAX_CATEGORIZE_LINES);
    if (batch.length === 0) return;
    setSuggesting(true);
    try {
      const result = await suggestCategoriesWithAi({
        lines: batch.map(({ l }) => ({
          description: l.description.trim().slice(0, 200),
          kind: l.amountMinor < 0 ? "expense" : "income",
        })),
      });
      if (!result.ok) {
        toast.error(errorMessage(result.error, result.retryAfterSeconds));
        return;
      }
      const picks = new Map<number, string>();
      batch.forEach(({ i }, j) => {
        const id = result.data[j];
        if (id) picks.set(i, id);
      });
      onChange(
        lines.map((l, i) => {
          const id = picks.get(i);
          // Lines the user categorized meanwhile are left alone.
          return id && !l.categoryId ? { ...l, categoryId: id, suggestion: { categoryId: id, source: "ai" } } : l;
        }),
      );
      toast.success(t("aiSuggested", { count: picks.size }));
    } catch {
      toast.error(errorMessage("ai_unavailable"));
    } finally {
      setSuggesting(false);
    }
  }
  const counts = {
    new: lines.filter((l) => l.status.kind === "new").length,
    possible: lines.filter((l) => l.status.kind === "possible").length,
    exact: lines.filter((l) => l.status.kind === "exact").length,
  };
  const selected = lines.filter((l) => l.selected && l.status.kind !== "exact").length;
  const update = (i: number, patch: Partial<Line>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const selectable = lines.filter((l) => l.status.kind !== "exact");
  const allSelected = selectable.length > 0 && selectable.every((l) => l.selected);

  return (
    <div className="flex flex-col gap-4" data-testid="import-review">
      <div className="flex flex-col gap-1">
        <h2 className="font-medium">{t("reviewTitle")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("reviewSummary", { new: counts.new, possible: counts.possible, exact: counts.exact })}
        </p>
        {invalid > 0 ? <p className="text-sm text-muted-foreground">{t("invalidCount", { count: invalid })}</p> : null}
      </div>
      {warning ? (
        <p className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          {warning}
        </p>
      ) : null}
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={allSelected}
          onChange={(e) =>
            onChange(lines.map((l) => (l.status.kind === "exact" ? l : { ...l, selected: e.target.checked })))
          }
        />
        {t("selectAll")}
      </label>
      {ai && missing.length > 0 ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={suggesting || busy}
          onClick={() => void suggestWithAi()}
          data-testid="import-ai-suggest"
        >
          {suggesting ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          {t("aiSuggest", { count: Math.min(missing.length, MAX_CATEGORIZE_LINES) })}
        </Button>
      ) : null}
      <ul className="flex flex-col divide-y rounded-card border bg-surface">
        {lines.slice(0, shown).map((line, i) => {
          const kind = line.amountMinor < 0 ? "expense" : "income";
          const exact = line.status.kind === "exact";
          return (
            <li
              key={line.externalId}
              className={cn("flex flex-col gap-2 p-3", exact && "opacity-60")}
              data-testid="import-line"
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id={`${ids}-l${i}`}
                  className="mt-1 size-5 shrink-0 accent-primary"
                  checked={line.selected && !exact}
                  disabled={exact}
                  onChange={(e) => update(i, { selected: e.target.checked })}
                />
                <label htmlFor={`${ids}-l${i}`} className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{line.description || t("noDescription")}</span>
                  <span className="text-xs text-muted-foreground">{day(line.date)}</span>
                </label>
                <span
                  className={cn(
                    "shrink-0 text-sm font-medium tabular-nums",
                    kind === "expense" ? "text-expense" : "text-income",
                  )}
                >
                  {fmt(line.amountMinor)}
                </span>
              </div>
              {exact ? (
                <Badge variant="outline" className="self-start">
                  {t("alreadyImported")}
                </Badge>
              ) : (
                <div className="flex flex-wrap items-center gap-2 ps-8">
                  {line.status.kind === "possible" ? <Badge variant="warning">{t("possibleDuplicate")}</Badge> : null}
                  <NativeSelect
                    aria-label={t("categoryFor", { description: line.description || day(line.date) })}
                    className="min-w-0 flex-1"
                    value={line.categoryId ?? ""}
                    onChange={(e) => update(i, { categoryId: e.target.value || null })}
                  >
                    <option value="">{t("noCategory")}</option>
                    {categories
                      .filter((c) => c.kind === kind)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                  </NativeSelect>
                  {line.suggestion && line.categoryId === line.suggestion.categoryId ? (
                    <span className="text-xs text-muted-foreground">{t(`source.${line.suggestion.source}`)}</span>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {lines.length > shown ? (
        <Button variant="outline" onClick={onShowMore}>
          {t("showMore", { count: lines.length - shown })}
        </Button>
      ) : null}
      <div className="sticky bottom-20 flex flex-wrap gap-2 rounded-card border bg-surface p-3 shadow-sm md:bottom-4">
        <Button disabled={busy || selected === 0} onClick={onSubmit} data-testid="import-submit">
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {t("importCount", { count: selected })}
        </Button>
        <Button variant="ghost" onClick={onBack}>
          {t("back")}
        </Button>
      </div>
    </div>
  );
}
