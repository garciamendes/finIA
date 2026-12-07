"use client";

import { Megaphone, UserMinus } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Link, useRouter } from "@/i18n/navigation";
import { can, ROLES, type Role } from "@/lib/permissions/capabilities";
import { changeMemberRole, removeMember } from "../actions";
import { useRunAction } from "../use-run-action";

export type MemberView = {
  userId: string;
  role: Role;
  joinedAt: string;
  displayName: string | null;
  email: string;
};

export function MemberList({
  householdId,
  members,
  myUserId,
  myRole,
}: {
  householdId: string;
  members: MemberView[];
  myUserId: string;
  myRole: Role;
}) {
  const t = useTranslations("household");
  return (
    <ul className="flex flex-col divide-y" aria-label={t("members")}>
      {members.map((m) => (
        <MemberRow
          key={m.userId}
          householdId={householdId}
          member={m}
          isMe={m.userId === myUserId}
          canManage={can(myRole, "members.change_role") && m.userId !== myUserId}
        />
      ))}
    </ul>
  );
}

function MemberRow({
  householdId,
  member,
  isMe,
  canManage,
}: {
  householdId: string;
  member: MemberView;
  isMe: boolean;
  canManage: boolean;
}) {
  const t = useTranslations("household");
  const tr = useTranslations("roles");
  const format = useFormatter();
  const router = useRouter();
  const { pending, run } = useRunAction();
  const name = member.displayName || member.email;

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0" data-testid="member-row">
      <div className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="truncate font-medium">
          {name}
          {isMe ? <span className="font-normal text-muted-foreground"> ({t("you")})</span> : null}
        </span>
        <span className="truncate text-sm text-muted-foreground">
          {member.displayName ? `${member.email} · ` : ""}
          {t("joined", { date: format.dateTime(new Date(member.joinedAt), { dateStyle: "medium" }) })}
        </span>
      </div>
      {!isMe ? (
        <Button asChild size="icon" variant="ghost" aria-label={t("noticeLabel", { name })}>
          <Link href={{ pathname: "/notices", query: { to: member.userId } }} data-testid="member-notice">
            <Megaphone aria-hidden />
          </Link>
        </Button>
      ) : null}
      {canManage ? (
        <div className="flex items-center gap-1">
          <NativeSelect
            aria-label={t("roleLabel", { name })}
            className="w-36"
            value={member.role}
            disabled={pending}
            onChange={(e) => {
              const role = e.target.value;
              run(
                () => changeMemberRole({ householdId, userId: member.userId, role }),
                () => {
                  toast.success(t("roleChanged"));
                  router.refresh();
                },
              );
            }}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {tr(r)}
              </option>
            ))}
          </NativeSelect>
          <Button
            size="icon"
            variant="ghost"
            className="text-destructive"
            disabled={pending}
            aria-label={t("removeLabel", { name })}
            onClick={() => {
              if (!window.confirm(t("removeConfirm", { name }))) return;
              run(
                () => removeMember({ householdId, userId: member.userId }),
                () => {
                  toast.success(t("removed"));
                  router.refresh();
                },
              );
            }}
          >
            <UserMinus aria-hidden />
          </Button>
        </div>
      ) : (
        <Badge variant={member.role === "owner" ? "default" : "outline"}>{tr(member.role)}</Badge>
      )}
    </li>
  );
}
