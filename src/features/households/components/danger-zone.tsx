"use client";

import { LogOut, Trash2, UserRoundCog } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useRouter } from "@/i18n/navigation";
import { can, type Role } from "@/lib/permissions/capabilities";
import { deleteHousehold, leaveHousehold, transferOwnership } from "../actions";
import { useRunAction } from "../use-run-action";

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">{title}</h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

export function DangerZone({
  household,
  myRole,
  otherMembers,
  ownerCount,
}: {
  household: { id: string; name: string };
  myRole: Role;
  otherMembers: Array<{ userId: string; name: string }>;
  ownerCount: number;
}) {
  const t = useTranslations("household");
  const router = useRouter();
  const { pending, run } = useRunAction();
  const [newOwner, setNewOwner] = useState(otherMembers[0]?.userId ?? "");
  const [confirmName, setConfirmName] = useState("");
  const soleOwner = myRole === "owner" && ownerCount <= 1;

  function goHome(message: string) {
    toast.success(message);
    router.push("/");
    router.refresh();
  }

  return (
    <div className="flex flex-col divide-y">
      {can(myRole, "household.transfer_ownership") ? (
        <Section title={t("transfer")} description={t("transferDescription")}>
          {otherMembers.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("transferNoCandidates")}</p>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const target = otherMembers.find((m) => m.userId === newOwner);
                if (!target || !window.confirm(t("transferConfirm", { name: target.name }))) return;
                run(
                  () => transferOwnership({ householdId: household.id, userId: target.userId }),
                  () => {
                    toast.success(t("transferred"));
                    router.refresh();
                  },
                );
              }}
            >
              <div className="flex min-w-48 flex-1 flex-col gap-2">
                <Label htmlFor="transfer-to">{t("transferTo")}</Label>
                <NativeSelect id="transfer-to" value={newOwner} onChange={(e) => setNewOwner(e.target.value)}>
                  {otherMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button type="submit" variant="outline" disabled={pending}>
                <UserRoundCog aria-hidden />
                {t("transferButton")}
              </Button>
            </form>
          )}
        </Section>
      ) : null}

      <Section title={t("leave")} description={soleOwner ? t("leaveLastOwner") : t("leaveDescription")}>
        <Button
          variant="outline"
          className="self-start"
          disabled={pending || soleOwner}
          onClick={() => {
            if (!window.confirm(t("leaveConfirm", { name: household.name }))) return;
            run(
              () => leaveHousehold({ householdId: household.id }),
              () => goHome(t("left")),
            );
          }}
        >
          <LogOut aria-hidden />
          {t("leave")}
        </Button>
      </Section>

      {can(myRole, "household.delete") ? (
        <Section title={t("delete")} description={t("deleteDescription")}>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => deleteHousehold({ householdId: household.id, confirmName }),
                () => goHome(t("deleted")),
              );
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="delete-confirm">{t("deleteConfirmLabel", { name: household.name })}</Label>
              <Input
                id="delete-confirm"
                value={confirmName}
                autoComplete="off"
                onChange={(e) => setConfirmName(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              variant="destructive"
              className="self-start"
              disabled={pending || confirmName.trim() !== household.name.trim()}
            >
              <Trash2 aria-hidden />
              {t("deleteButton")}
            </Button>
          </form>
        </Section>
      ) : null}
    </div>
  );
}
