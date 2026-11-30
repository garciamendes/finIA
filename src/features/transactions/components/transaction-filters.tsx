"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { usePathname, useRouter } from "@/i18n/navigation";
import { minorToInput, parseAmount } from "@/lib/money";
import { useLocale } from "next-intl";
import { activeFilterCount, type TransactionFilters } from "../schemas";

export type FilterOptions = {
  accounts: Array<{ id: string; name: string }>;
  categories: Array<{ id: string; name: string; parentId: string | null; kind: "expense" | "income" }>;
  members: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
};

function toQuery(filters: TransactionFilters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function TransactionFiltersBar({
  filters,
  options,
  currency,
}: {
  filters: TransactionFilters;
  options: FilterOptions;
  currency: string;
}) {
  const t = useTranslations("transactions");
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(filters.q ?? "");
  const [open, setOpen] = useState(false);
  const first = useRef(true);
  const count = activeFilterCount(filters);

  function apply(next: TransactionFilters) {
    router.replace(`${pathname}${toQuery(next)}` as "/transactions", { scroll: false });
  }

  // Debounced search as you type.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => apply({ ...filters, q: q.trim() || undefined }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("search")}
          className="pl-9"
          maxLength={100}
        />
      </div>
      <Button variant="outline" onClick={() => setOpen(true)} aria-label={t("filters")} className="relative px-4">
        <SlidersHorizontal aria-hidden />
        <span className="hidden sm:inline">{t("filters")}</span>
        {count > 0 ? (
          <span
            className="flex size-5 items-center justify-center rounded-pill bg-primary text-xs text-primary-foreground"
            aria-label={t("activeFilters", { count })}
          >
            {count}
          </span>
        ) : null}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={t("close")} aria-describedby={undefined}>
          <SheetTitle>{t("filters")}</SheetTitle>
          <FilterForm
            key={JSON.stringify(filters)}
            filters={filters}
            options={options}
            currency={currency}
            onApply={(next) => {
              setOpen(false);
              apply({ ...next, q: filters.q });
            }}
          />
        </SheetContent>
      </Sheet>
      {count > 0 ? (
        <Button variant="ghost" size="icon" aria-label={t("clearFilters")} onClick={() => apply({ q: filters.q })}>
          <X aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}

function FilterForm({
  filters,
  options,
  currency,
  onApply,
}: {
  filters: TransactionFilters;
  options: FilterOptions;
  currency: string;
  onApply: (filters: TransactionFilters) => void;
}) {
  const t = useTranslations("transactions");
  const tq = useTranslations("quickEntry");
  const locale = useLocale();
  const [draft, setDraft] = useState(filters);
  const [min, setMin] = useState(filters.min !== undefined ? minorToInput(filters.min, currency, locale) : "");
  const [max, setMax] = useState(filters.max !== undefined ? minorToInput(filters.max, currency, locale) : "");
  const set = (key: keyof TransactionFilters) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value || undefined }));
  const parents = options.categories.filter((c) => !c.parentId);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({
          ...draft,
          min: min.trim() ? (parseAmount(min, currency) ?? undefined) : undefined,
          max: max.trim() ? (parseAmount(max, currency) ?? undefined) : undefined,
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-type">{tq("type")}</Label>
          <NativeSelect id="f-type" value={draft.type ?? ""} onChange={set("type")}>
            <option value="">{t("any")}</option>
            {(["expense", "income", "transfer"] as const).map((v) => (
              <option key={v} value={v}>
                {tq(`types.${v}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-account">{tq("account")}</Label>
          <NativeSelect id="f-account" value={draft.accountId ?? ""} onChange={set("accountId")}>
            <option value="">{t("any")}</option>
            {options.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-category">{t("category")}</Label>
          <NativeSelect id="f-category" value={draft.categoryId ?? ""} onChange={set("categoryId")}>
            <option value="">{t("any")}</option>
            {(["expense", "income"] as const).map((kind) => (
              <optgroup key={kind} label={tq(`types.${kind}`)}>
                {parents
                  .filter((p) => p.kind === kind)
                  .flatMap((p) => [p, ...options.categories.filter((c) => c.parentId === p.id)])
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? `  ${c.name}` : c.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-member">{t("member")}</Label>
          <NativeSelect id="f-member" value={draft.memberId ?? ""} onChange={set("memberId")}>
            <option value="">{t("any")}</option>
            {options.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        {options.tags.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="f-tag">{t("tag")}</Label>
            <NativeSelect id="f-tag" value={draft.tagId ?? ""} onChange={set("tagId")}>
              <option value="">{t("any")}</option>
              {options.tags.map((g) => (
                <option key={g.id} value={g.id}>
                  #{g.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}
      </div>
      <fieldset className="grid grid-cols-2 gap-4">
        <legend className="mb-2 text-sm font-medium">{t("dateRange")}</legend>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-from">{t("from")}</Label>
          <Input id="f-from" type="date" value={draft.from ?? ""} onChange={set("from")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-to">{t("to")}</Label>
          <Input id="f-to" type="date" value={draft.to ?? ""} onChange={set("to")} />
        </div>
      </fieldset>
      <fieldset className="grid grid-cols-2 gap-4">
        <legend className="mb-2 text-sm font-medium">{t("amountRange")}</legend>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-min">{t("min")}</Label>
          <Input id="f-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-max">{t("max")}</Label>
          <Input id="f-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">
          {t("applyFilters")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDraft({});
            setMin("");
            setMax("");
          }}
        >
          {t("clearFilters")}
        </Button>
      </div>
    </form>
  );
}
