"use client";

import { Download, FileJson } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { addMonths } from "@/lib/dates";

type Period = "all" | "year" | "12m" | "custom";

/** Download links: CSV of entries for a period, and the full JSON backup for owners. */
export function ExportPanel({ today, canBackup }: { today: string; canBackup: boolean }) {
  const t = useTranslations("export");
  const locale = useLocale();
  const ids = useId();
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState(addMonths(today, -1));
  const [to, setTo] = useState(today);

  const range =
    period === "year"
      ? { from: `${today.slice(0, 4)}-01-01`, to: today }
      : period === "12m"
        ? { from: addMonths(today, -12), to: today }
        : period === "custom"
          ? { from, to }
          : { from: "", to: "" };
  const params = new URLSearchParams({ locale });
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  const invalid = period === "custom" && (!from || !to || from > to);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby={`${ids}-csv`}>
        <div className="flex flex-col gap-1">
          <h2 id={`${ids}-csv`} className="font-medium">
            {t("csvTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("csvDescription")}</p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-period`}>{t("period")}</Label>
          <NativeSelect id={`${ids}-period`} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            <option value="all">{t("periods.all")}</option>
            <option value="year">{t("periods.year")}</option>
            <option value="12m">{t("periods.12m")}</option>
            <option value="custom">{t("periods.custom")}</option>
          </NativeSelect>
        </div>
        {period === "custom" ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${ids}-from`}>{t("from")}</Label>
              <Input id={`${ids}-from`} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${ids}-to`}>{t("to")}</Label>
              <Input id={`${ids}-to`} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
        ) : null}
        {invalid ? (
          <Button className="self-start" disabled>
            <Download aria-hidden />
            {t("downloadCsv")}
          </Button>
        ) : (
          <Button asChild className="self-start">
            <a href={`/api/export/transactions?${params.toString()}`} download data-testid="export-csv">
              <Download aria-hidden />
              {t("downloadCsv")}
            </a>
          </Button>
        )}
      </section>
      <section className="flex flex-col gap-3 border-t pt-6" aria-labelledby={`${ids}-backup`}>
        <div className="flex flex-col gap-1">
          <h2 id={`${ids}-backup`} className="font-medium">
            {t("backupTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">{canBackup ? t("backupDescription") : t("backupOwnersOnly")}</p>
        </div>
        {canBackup ? (
          <Button asChild variant="outline" className="self-start">
            <a href="/api/export/backup" download data-testid="export-backup">
              <FileJson aria-hidden />
              {t("downloadBackup")}
            </a>
          </Button>
        ) : null}
      </section>
    </div>
  );
}
