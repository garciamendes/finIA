import { AlertTriangle, ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { initLocale } from "@/i18n/server";

const TOKENS = [
  "background",
  "surface",
  "surface-muted",
  "text",
  "text-muted",
  "primary",
  "income",
  "expense",
  "warning",
  "border",
] as const;

const TYPE_SCALE = [
  ["text-xs", "12"],
  ["text-sm", "14"],
  ["text-base", "16"],
  ["text-lg", "20"],
  ["text-xl", "28"],
  ["text-2xl", "40"],
] as const;

/** Living style guide. Development only. */
export default async function StyleguidePage({ params }: { params: Promise<{ locale: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const locale = await initLocale(params);
  const t = await getTranslations("styleguide");
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: locale === "pt-BR" ? "BRL" : "USD" });

  return (
    <div className="flex flex-col gap-8 py-4">
      <div>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("colors")}</h2>
        <div className="grid grid-cols-2 gap-2">
          {TOKENS.map((token) => (
            <div key={token} className="flex items-center gap-2 rounded-md border bg-surface p-2">
              <span className="size-8 rounded-md border" style={{ background: `var(--${token})` }} />
              <code className="text-xs">--{token}</code>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("typography")}</h2>
        {TYPE_SCALE.map(([cls, px]) => (
          <p key={cls} className={cls}>
            {px}px · Geist
          </p>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("money")}</h2>
        <p className="flex items-center gap-2 money text-xl font-semibold text-income">
          <ArrowDownLeft aria-hidden /> +{money.format(1234.5)}
          <span className="sr-only">{t("income")}</span>
        </p>
        <p className="flex items-center gap-2 money text-xl font-semibold text-expense">
          <ArrowUpRight aria-hidden /> −{money.format(87.9)}
          <span className="sr-only">{t("expense")}</span>
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("buttons")}</h2>
        <div className="flex flex-wrap gap-2">
          <Button>Primary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="link">Link</Button>
          <Button disabled>Disabled</Button>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("badges")}</h2>
        <div className="flex flex-wrap gap-2">
          <Badge>Default</Badge>
          <Badge variant="income">+ {t("income")}</Badge>
          <Badge variant="expense">− {t("expense")}</Badge>
          <Badge variant="warning">! {t("warning")}</Badge>
          <Badge variant="outline">Outline</Badge>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("inputs")}</h2>
        <Label htmlFor="sg-input">Label</Label>
        <Input id="sg-input" placeholder="Placeholder" />
        <Input aria-invalid placeholder="Invalid" aria-label="Invalid example" />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("cards")}</h2>
        <Card>
          <CardHeader>
            <CardTitle>{t("sampleCardTitle")}</CardTitle>
            <CardDescription>{t("sampleCardDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </CardContent>
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("feedback")}</h2>
        <Alert variant="warning">
          <AlertTriangle aria-hidden />
          <AlertTitle>{t("warning")}</AlertTitle>
          <AlertDescription>80%</AlertDescription>
        </Alert>
      </section>
    </div>
  );
}
