"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useTransition } from "react";
import { toast } from "sonner";
import { usePathname, useRouter } from "@/i18n/navigation";
import { locales, type Locale } from "@/i18n/routing";
import { cn } from "@/lib/utils";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import type { THEMES } from "@/db/schema";
import { updateProfile } from "../actions";

type Theme = (typeof THEMES)[number];

const THEME_ICONS = { light: Sun, dark: Moon, system: Monitor } as const;

/** Segmented radio group: accessible via arrow keys (native radios). */
function Segmented<T extends string>({
  name,
  legend,
  value,
  options,
  onChange,
  disabled,
}: {
  name: string;
  legend: string;
  value: T;
  options: Array<{ value: T; label: string; icon?: React.ComponentType<{ className?: string }> }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-pill bg-surface-muted p-1">
        {options.map((option) => {
          const Icon = option.icon;
          const checked = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-pill px-3 text-sm font-medium transition-colors transition-base",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                checked ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
              />
              {Icon ? <Icon className="size-4 shrink-0" aria-hidden /> : null}
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function PreferencesForm({ theme: savedTheme }: { theme: Theme }) {
  const t = useTranslations("settings");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const { theme = savedTheme, setTheme } = useTheme();
  const errorMessage = useActionErrorMessage();
  const [pending, startTransition] = useTransition();

  function changeLocale(next: Locale) {
    startTransition(async () => {
      const result = await updateProfile({ locale: next });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      router.replace(pathname, { locale: next });
    });
  }

  function changeTheme(next: Theme) {
    setTheme(next); // instant feedback; persisted below
    startTransition(async () => {
      const result = await updateProfile({ theme: next });
      if (!result.ok) toast.error(errorMessage(result.error));
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Segmented
        name="locale"
        legend={t("language")}
        value={locale}
        disabled={pending}
        options={locales.map((l) => ({ value: l, label: t(`languages.${l}`) }))}
        onChange={changeLocale}
      />
      <Segmented
        name="theme"
        legend={t("theme")}
        value={theme as Theme}
        options={(["light", "dark", "system"] as const).map((v) => ({
          value: v,
          label: t(`themes.${v}`),
          icon: THEME_ICONS[v],
        }))}
        onChange={changeTheme}
      />
    </div>
  );
}
