"use client";

import { Loader2, Send, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { sendNotice } from "../actions";
import { initial } from "../format";
import { customDefaults } from "../remind-time";
import { DEFAULT_REMIND, NOTICE_MAX_LENGTH, REMIND_OPTIONS, TOMORROW_MORNING, type RemindOption } from "../schemas";

export type NoticeMember = { id: string; name: string };

const SUGGESTIONS = ["suggestionBill", "suggestionLog", "suggestionTalk"] as const;

/** Writes a notice to one member or to everyone else in the household (ADR-060). */
export function NoticeComposer({
  householdId,
  members,
  initialTo,
  timeZone,
}: {
  householdId: string;
  /** The other members (not the reader). */
  members: NoticeMember[];
  /** A member id to start with (e.g. "Reply"), or "all". */
  initialTo?: string;
  /** The household time zone: times of day are read on its clock. */
  timeZone: string;
}) {
  const t = useTranslations("notices");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const startTo =
    initialTo && (initialTo === "all" || members.some((m) => m.id === initialTo))
      ? initialTo
      : members.length === 1
        ? members[0]!.id
        : "all";
  const [to, setTo] = useState(startTo);
  const [body, setBody] = useState("");
  const [batchId, setBatchId] = useState(() => crypto.randomUUID());
  const [remind, setRemind] = useState(false);
  const [remindIn, setRemindIn] = useState<RemindOption>(DEFAULT_REMIND);
  const [remindAt, setRemindAt] = useState("");
  const [limits, setLimits] = useState<{ min: string; suggested: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [touched, setTouched] = useState(false);
  const text = body.trim();
  const invalid = text.length === 0;
  const options = [
    ...(members.length > 1 ? [{ id: "all", name: t("everyone"), icon: true }] : []),
    ...members.map((m) => ({ ...m, icon: false })),
  ];
  const target = to === "all" ? t("everyone") : (members.find((m) => m.id === to)?.name ?? "");

  return (
    <form
      id="compose"
      className="flex flex-col gap-4 rounded-card border bg-surface p-4 shadow-xs"
      data-testid="notice-composer"
      onSubmit={async (e) => {
        e.preventDefault();
        setTouched(true);
        if (invalid || sending) return;
        if (remind && remindIn === "custom" && (!remindAt || (limits && remindAt < limits.min))) {
          toast.error(t("remindTooSoon"));
          return;
        }
        setSending(true);
        const result = await sendNotice({
          batchId,
          householdId,
          to,
          body: text,
          remind,
          remindIn,
          remindAt: remind && remindIn === "custom" ? remindAt : undefined,
        }).catch(() => null);
        setSending(false);
        if (!result?.ok) {
          toast.error(
            errorMessage(
              result ? result.error : "unexpected",
              result?.ok === false ? result.retryAfterSeconds : undefined,
            ),
          );
          return;
        }
        toast.success(to === "all" ? t("sentAll", { count: result.data.recipients }) : t("sentTo", { name: target }), {
          description: result.data.pushed === 0 ? t("noPushHint") : undefined,
        });
        setBody("");
        setRemind(false);
        setRemindIn(DEFAULT_REMIND);
        setTouched(false);
        setBatchId(crypto.randomUUID());
        router.refresh();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t("to")}</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("to")}>
          {options.map((o) => {
            const active = to === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`notice-to-${o.id === "all" ? "all" : "member"}`}
                onClick={() => setTo(o.id)}
                className={cn(
                  "inline-flex min-h-10 max-w-full items-center gap-2 rounded-pill border px-3 text-sm font-medium transition-base",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-surface text-foreground hover:bg-surface-muted",
                )}
              >
                {o.icon ? (
                  <Users className="size-4 shrink-0" aria-hidden />
                ) : (
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-pill text-xs font-semibold",
                      active ? "bg-primary-foreground/20" : "bg-primary/10 text-primary",
                    )}
                  >
                    {initial(o.name)}
                  </span>
                )}
                <span className="truncate">{o.name}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="notice-body">{t("message")}</Label>
        <textarea
          id="notice-body"
          value={body}
          maxLength={NOTICE_MAX_LENGTH}
          rows={3}
          placeholder={t("placeholder")}
          aria-invalid={touched && invalid ? true : undefined}
          onChange={(e) => setBody(e.target.value)}
          className={cn(
            "flex min-h-24 w-full min-w-0 resize-y rounded-md border bg-surface px-3 py-2 text-base transition-[color,box-shadow] transition-base outline-none placeholder:text-muted-foreground",
            "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
            "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
          )}
        />
        <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
          <span>{touched && invalid ? <span className="text-destructive">{t("emptyError")}</span> : null}</span>
          <span className="tabular-nums" aria-hidden>
            {body.length}/{NOTICE_MAX_LENGTH}
          </span>
        </div>
        {body.length === 0 ? (
          <div className="flex flex-wrap gap-2" aria-label={t("suggestions")}>
            {SUGGESTIONS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setBody(t(key))}
                className="rounded-pill border border-dashed px-3 py-1.5 text-xs text-muted-foreground transition-base hover:bg-surface-muted hover:text-foreground"
              >
                {t(key)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <Label htmlFor="notice-remind">{t("remind")}</Label>
          <span id="notice-remind-hint" className="text-xs text-muted-foreground">
            {t("remindHint")}
          </span>
        </div>
        <Switch id="notice-remind" checked={remind} onCheckedChange={setRemind} aria-describedby="notice-remind-hint" />
      </div>
      {remind ? (
        <fieldset className="-mt-1 flex flex-col gap-2" data-testid="notice-remind-options">
          <legend className="mb-2 text-sm font-medium">{t("remindWhen")}</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("remindWhen")}>
            {REMIND_OPTIONS.map((option) => {
              const active = remindIn === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setRemindIn(option);
                    if (option === "custom") {
                      const next = customDefaults(new Date(), timeZone);
                      setLimits(next);
                      if (!remindAt || remindAt < next.min) setRemindAt(next.suggested);
                    }
                  }}
                  className={cn(
                    "inline-flex min-h-10 items-center rounded-pill border px-3 text-sm font-medium transition-base",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-surface text-foreground hover:bg-surface-muted",
                  )}
                >
                  {t(`remindOptions.${option}`, { time: TOMORROW_MORNING })}
                </button>
              );
            })}
          </div>
          {remindIn === "custom" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notice-remind-at">{t("remindAt")}</Label>
              <Input
                id="notice-remind-at"
                type="datetime-local"
                step={900}
                min={limits?.min}
                value={remindAt}
                onChange={(e) => setRemindAt(e.target.value)}
              />
            </div>
          ) : null}
          <span className="text-xs text-muted-foreground">{t("remindSchedule")}</span>
        </fieldset>
      ) : null}
      <Button type="submit" disabled={sending} className="self-stretch sm:self-end" data-testid="notice-send">
        {sending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
        {to === "all" ? t("sendAll") : t("sendTo", { name: target })}
      </Button>
    </form>
  );
}
