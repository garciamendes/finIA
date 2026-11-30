"use client";

import { Check, KeyRound, Mail, Pencil, Trash2, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import type { PasskeySummary } from "@/lib/auth/passkeys";
import { deleteMyPasskey, renameMyPasskey } from "../actions";
import { useActionErrorMessage } from "../use-action-error";
import { PasskeyEnrollButton } from "./passkey-enroll-button";

export function PasskeyList({ passkeys }: { passkeys: PasskeySummary[] }) {
  const t = useTranslations("security");
  const router = useRouter();

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y rounded-card border bg-surface" aria-label={t("passkeys")}>
        <li className="flex items-start gap-3 p-4">
          <Mail className="mt-0.5 size-5 text-muted-foreground" aria-hidden />
          <div className="flex flex-col">
            <span className="font-medium">{t("emailCode")}</span>
            <span className="text-sm text-muted-foreground">{t("emailAlwaysAvailable")}</span>
          </div>
        </li>
        {passkeys.length === 0 ? (
          <li className="p-4 text-sm text-muted-foreground">{t("noPasskeys")}</li>
        ) : (
          passkeys.map((p) => <PasskeyRow key={p.id} passkey={p} />)
        )}
      </ul>
      <PasskeyEnrollButton
        label={t("addPasskey")}
        variant="outline"
        size="default"
        onError={(message) => toast.error(message)}
        onSuccess={() => {
          toast.success(t("added"));
          router.refresh();
        }}
      />
    </div>
  );
}

function PasskeyRow({ passkey }: { passkey: PasskeySummary }) {
  const t = useTranslations("security");
  const tc = useTranslations("common");
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(passkey.name ?? "");
  const [pending, startTransition] = useTransition();
  const displayName = passkey.name ?? t("unnamed");
  const dateOpts = { dateStyle: "medium" } as const;

  function save() {
    startTransition(async () => {
      const result = await renameMyPasskey({ passkeyId: passkey.id, name });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      toast.success(t("renamed"));
      setEditing(false);
      router.refresh();
    });
  }

  function remove() {
    if (!window.confirm(t("deleteConfirm", { name: displayName }))) return;
    startTransition(async () => {
      const result = await deleteMyPasskey({ passkeyId: passkey.id });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      toast.success(t("deleted"));
      router.refresh();
    });
  }

  return (
    <li className="flex items-start gap-3 p-4">
      <KeyRound className="mt-3 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {editing ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <Input
              aria-label={t("nameLabel")}
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <Button
              type="submit"
              size="icon"
              variant="ghost"
              disabled={pending || !name.trim()}
              aria-label={tc("save")}
            >
              <Check aria-hidden />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => setEditing(false)}
              aria-label={tc("cancel")}
            >
              <X aria-hidden />
            </Button>
          </form>
        ) : (
          <span className="truncate pt-2.5 font-medium">{displayName}</span>
        )}
        <span className="text-sm text-muted-foreground">
          {t("created", { date: format.dateTime(new Date(passkey.createdAt), dateOpts) })}
          {" · "}
          {passkey.lastUsedAt
            ? t("lastUsed", { date: format.dateTime(new Date(passkey.lastUsedAt), dateOpts) })
            : t("neverUsed")}
        </span>
      </div>
      {!editing ? (
        <div className="flex shrink-0">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setEditing(true)}
            aria-label={`${tc("rename")}: ${displayName}`}
          >
            <Pencil aria-hidden />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="text-destructive"
            onClick={remove}
            disabled={pending}
            aria-label={`${tc("delete")}: ${displayName}`}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      ) : null}
    </li>
  );
}
