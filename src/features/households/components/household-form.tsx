"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useRouter } from "@/i18n/navigation";
import { createHousehold, updateHousehold } from "../actions";
import { CURRENCIES, householdFieldsSchema } from "../schemas";
import { useRunAction } from "../use-run-action";

type Values = z.infer<typeof householdFieldsSchema>;

const noopSubscribe = () => () => {};
const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || null;

/**
 * Creates a household, or edits one when `householdId` is set. `timeZones`
 * comes from the server so the option list renders identically on both sides.
 */
export function HouseholdForm({
  householdId,
  defaults,
  timeZones,
  readOnly = false,
}: {
  householdId?: string;
  defaults: Values;
  timeZones: string[];
  readOnly?: boolean;
}) {
  const t = useTranslations("household");
  const tAll = useTranslations();
  const tc = useTranslations("common");
  const router = useRouter();
  const { pending, run } = useRunAction();
  const detected = useSyncExternalStore(noopSubscribe, deviceTimeZone, () => null);
  const zones = useMemo(
    () => (detected && !timeZones.includes(detected) ? [...timeZones, detected].sort() : timeZones),
    [detected, timeZones],
  );
  const form = useForm<Values>({ resolver: zodResolver(householdFieldsSchema), defaultValues: defaults });
  const isCreate = !householdId;

  // New households default to the device's time zone.
  useEffect(() => {
    if (isCreate && detected) form.setValue("timezone", detected);
  }, [isCreate, detected, form]);

  const nameError = form.formState.errors.name?.message;
  const currencies = CURRENCIES.includes(defaults.currency as (typeof CURRENCIES)[number])
    ? CURRENCIES
    : [defaults.currency, ...CURRENCIES];

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={form.handleSubmit((values) =>
        run(
          () => (householdId ? updateHousehold({ householdId, ...values }) : createHousehold(values)),
          () => {
            toast.success(isCreate ? t("created") : t("saved"));
            if (isCreate) router.push("/household");
            else {
              form.reset(values);
              router.refresh();
            }
          },
        ),
      )}
    >
      <fieldset className="flex flex-col gap-4" disabled={readOnly || pending}>
        <div className="flex flex-col gap-2">
          <Label htmlFor="household-name">{t("name")}</Label>
          <Input
            id="household-name"
            placeholder={t("namePlaceholder")}
            maxLength={60}
            aria-invalid={!!nameError}
            aria-describedby={nameError ? "household-name-error" : undefined}
            {...form.register("name")}
          />
          {nameError ? (
            <p id="household-name-error" className="text-sm text-destructive">
              {tAll(nameError as "validation.nameRequired")}
            </p>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="household-currency">{t("currency")}</Label>
            <NativeSelect id="household-currency" {...form.register("currency")}>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="household-timezone">{t("timezone")}</Label>
            <NativeSelect id="household-timezone" {...form.register("timezone")}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replaceAll("_", " ")}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
      </fieldset>
      {readOnly ? null : (
        <Button type="submit" className="self-start" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {isCreate ? (pending ? t("creating") : t("create")) : pending ? tc("saving") : tc("save")}
        </Button>
      )}
    </form>
  );
}
