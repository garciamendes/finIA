"use client";

import { Check, Copy, Link2, Loader2, Share2, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useRouter } from "@/i18n/navigation";
import { APP_NAME } from "@/lib/config";
import { INVITABLE_ROLES, type InvitableRole } from "@/lib/permissions/capabilities";
import { createInvite, revokeInvite } from "../actions";
import { DEFAULT_INVITE_TTL_DAYS, INVITE_TTL_DAYS, type InviteState } from "../invite-token";
import { useRunAction } from "../use-run-action";

export type InviteView = {
  id: string;
  role: InvitableRole;
  label: string | null;
  createdAt: string;
  expiresAt: string;
  state: InviteState;
  usedByName: string | null;
  usedAt: string | null;
};

const STATE_BADGE = { active: "income", used: "default", revoked: "outline", expired: "warning" } as const;

export function InviteSection({ householdId, invites }: { householdId: string; invites: InviteView[] }) {
  const t = useTranslations("household");
  return (
    <div className="flex flex-col gap-6">
      <CreateInviteForm householdId={householdId} />
      {invites.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noInvites")}</p>
      ) : (
        <ul className="flex flex-col divide-y" aria-label={t("invites")}>
          {invites.map((invite) => (
            <InviteRow key={invite.id} invite={invite} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateInviteForm({ householdId }: { householdId: string }) {
  const t = useTranslations("household");
  const tr = useTranslations("roles");
  const router = useRouter();
  const { pending, run } = useRunAction();
  const [role, setRole] = useState<InvitableRole>("member");
  const [label, setLabel] = useState("");
  const [ttlDays, setTtlDays] = useState<number>(DEFAULT_INVITE_TTL_DAYS);
  const [created, setCreated] = useState<{ url: string; expiresAt: string } | null>(null);

  if (created) {
    return <InviteReady {...created} onDone={() => setCreated(null)} />;
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => createInvite({ householdId, role, label, ttlDays }),
          (data) => {
            setCreated(data);
            setLabel("");
            router.refresh();
          },
        );
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="invite-role">{t("inviteRole")}</Label>
          <NativeSelect
            id="invite-role"
            value={role}
            onChange={(e) => setRole(e.target.value as InvitableRole)}
            aria-describedby="invite-role-help"
          >
            {INVITABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {tr(r)}
              </option>
            ))}
          </NativeSelect>
          <p id="invite-role-help" className="text-sm text-muted-foreground">
            {tr(`${role}Description`)}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="invite-ttl">{t("inviteExpiry")}</Label>
          <NativeSelect id="invite-ttl" value={ttlDays} onChange={(e) => setTtlDays(Number(e.target.value))}>
            {INVITE_TTL_DAYS.map((d) => (
              <option key={d} value={d}>
                {t("inviteDays", { count: d })}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="invite-label">{t("inviteLabel")}</Label>
        <Input
          id="invite-label"
          value={label}
          maxLength={60}
          placeholder={t("inviteLabelPlaceholder")}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Link2 aria-hidden />}
        {pending ? t("creatingInvite") : t("createInvite")}
      </Button>
    </form>
  );
}

function InviteReady({ url, expiresAt, onDone }: { url: string; expiresAt: string; onDone: () => void }) {
  const t = useTranslations("household");
  const tc = useTranslations("common");
  const format = useFormatter();
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success(t("copied"));
    } catch {
      // Clipboard can be blocked (e.g. insecure context): select the text instead.
      document.getElementById("invite-url")?.focus();
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-card border border-primary/40 bg-primary/5 p-4" role="status">
      <p className="font-medium">{t("inviteReady")}</p>
      <p className="text-sm text-muted-foreground">
        {t("inviteReadyDescription", {
          date: format.dateTime(new Date(expiresAt), { dateStyle: "medium", timeStyle: "short" }),
        })}
      </p>
      <Input
        id="invite-url"
        readOnly
        value={url}
        aria-label={t("inviteFallbackLabel")}
        data-testid="invite-url"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={copy}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {t("copy")}
        </Button>
        {canShare ? (
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              navigator.share({ title: APP_NAME, text: t("shareText", { app: APP_NAME }), url }).catch(() => {})
            }
          >
            <Share2 aria-hidden />
            {t("share")}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={onDone}>
          {tc("close")}
        </Button>
      </div>
    </div>
  );
}

function InviteRow({ invite }: { invite: InviteView }) {
  const t = useTranslations("household");
  const tr = useTranslations("roles");
  const format = useFormatter();
  const router = useRouter();
  const { pending, run } = useRunAction();
  const label = invite.label ?? t("inviteFallbackLabel");
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: "medium" });

  return (
    <li className="flex items-center gap-3 py-3 first:pt-0 last:pb-0" data-testid="invite-row">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{label}</span>
          <Badge variant={STATE_BADGE[invite.state]}>{t(`inviteStates.${invite.state}`)}</Badge>
        </div>
        <span className="text-sm text-muted-foreground">
          {t("inviteMeta", { role: tr(invite.role), created: date(invite.createdAt) })}
          {" · "}
          {invite.state === "used" && invite.usedAt
            ? t("inviteUsedBy", { name: invite.usedByName ?? "?", date: date(invite.usedAt) })
            : t("inviteExpires", { date: date(invite.expiresAt) })}
        </span>
      </div>
      {invite.state === "active" ? (
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0 text-destructive"
          disabled={pending}
          aria-label={t("revokeLabel", { label })}
          onClick={() => {
            if (!window.confirm(t("revokeConfirm"))) return;
            run(
              () => revokeInvite({ inviteId: invite.id }),
              () => {
                toast.success(t("revoked"));
                router.refresh();
              },
            );
          }}
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </li>
  );
}
