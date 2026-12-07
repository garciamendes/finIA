"use client";

import { Check, Copy, KeyRound, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { createVoiceToken, revokeVoiceToken, setAssistantName } from "../actions";
import { MAX_ASSISTANT_NAME } from "../wake";

/** The assistant's name: what the user says in the app and what the Siri shortcut is called. */
export function AssistantNameForm({ name }: { name: string }) {
  const t = useTranslations("voice");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const result = await setAssistantName({ name: value }).catch(() => null);
        setBusy(false);
        if (!result?.ok) {
          toast.error(errorMessage(result ? result.error : "unexpected"));
          return;
        }
        toast.success(t("saved"));
        router.refresh();
      }}
    >
      <Label htmlFor={`${id}-name`}>{t("nameLabel")}</Label>
      <div className="flex gap-2">
        <Input
          id={`${id}-name`}
          value={value}
          maxLength={MAX_ASSISTANT_NAME}
          autoComplete="off"
          aria-describedby={`${id}-hint`}
          onChange={(e) => setValue(e.target.value)}
          data-testid="assistant-name"
        />
        <Button type="submit" disabled={busy || value.trim() === name}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {t("save")}
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {t("nameHint", { name: value.trim() || name })}
      </p>
    </form>
  );
}

function CopyField({ label, value, testId }: { label: string; value: string; testId: string }) {
  const t = useTranslations("voice");
  const id = useId();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} value={value} readOnly className="font-mono text-xs" data-testid={testId} />
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            await navigator.clipboard?.writeText(value).catch(() => undefined);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? t("copied") : t("copy")}
        </Button>
      </div>
    </div>
  );
}

/** URL and personal key for the Siri shortcut, with create/replace/turn off. */
export function VoiceKeyPanel({
  url,
  createdAt,
  lastUsedAt,
}: {
  url: string;
  createdAt: string | null;
  lastUsedAt: string | null;
}) {
  const t = useTranslations("voice");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<"create" | "revoke" | null>(null);
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="flex flex-col gap-4" data-testid="voice-key">
      <CopyField label={t("urlLabel")} value={url} testId="voice-url" />
      {token ? (
        <div className="flex flex-col gap-2 rounded-card border border-warning/40 bg-warning/10 p-3">
          <CopyField label={t("keyTitle")} value={token} testId="voice-token" />
          <p className="text-xs">{t("keyShown")}</p>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm">
          <KeyRound className="size-4 text-muted-foreground" aria-hidden />
          <span>
            {createdAt ? t("keyActive", { date: when(createdAt) }) : t("keyNone")}
            {createdAt && lastUsedAt ? ` ${t("keyLastUsed", { date: when(lastUsedAt) })}` : null}
          </span>
        </p>
      )}
      <p className="text-xs text-muted-foreground">{t("keyWarning")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy !== null}
          data-testid="voice-key-create"
          onClick={async () => {
            setBusy("create");
            const result = await createVoiceToken().catch(() => null);
            setBusy(null);
            if (!result?.ok) {
              toast.error(errorMessage(result ? result.error : "unexpected"));
              return;
            }
            setToken(result.data.token);
            router.refresh();
          }}
        >
          {busy === "create" ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
          {createdAt || token ? t("keyReplace") : t("keyCreate")}
        </Button>
        {createdAt || token ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={async () => {
              setBusy("revoke");
              const result = await revokeVoiceToken().catch(() => null);
              setBusy(null);
              if (!result?.ok) {
                toast.error(errorMessage(result ? result.error : "unexpected"));
                return;
              }
              setToken(null);
              toast.success(t("keyRevoked"));
              router.refresh();
            }}
          >
            {t("keyRevoke")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
