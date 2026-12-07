"use client";

import { BellOff, BellRing, Loader2, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { Link } from "@/i18n/navigation";
import { base64UrlToBytes, type NotificationKind, type Preferences } from "@/lib/push/message";
import { deletePushSubscription, savePushSubscription, sendTestPush, updateNotificationPreferences } from "../actions";

type Support = "checking" | "unsupported" | "needs-install" | "supported";

const KINDS: NotificationKind[] = [
  "notices",
  "weekly",
  "bills",
  "incomes",
  "payments",
  "subscriptions",
  "budgets",
  "goals",
  "invites",
];

function detectSupport(): Support {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    // iOS only exposes Web Push to apps added to the Home Screen.
    const ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return ios ? "needs-install" : "unsupported";
  }
  return "supported";
}

const noopSubscribe = () => () => {};

export function NotificationSettings({
  publicKey,
  initialPreferences,
}: {
  publicKey: string | null;
  initialPreferences: Preferences;
}) {
  const t = useTranslations("notifications");
  const errorMessage = useActionErrorMessage();
  const ids = useId();
  const support = useSyncExternalStore(noopSubscribe, detectSupport, () => "checking" as Support);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState(initialPreferences);

  useEffect(() => {
    if (support !== "supported") return;
    void navigator.serviceWorker.getRegistration().then(async (reg) => {
      const sub = await reg?.pushManager.getSubscription();
      setPermission(Notification.permission);
      setEndpoint(sub?.endpoint ?? null);
    });
  }, [support]);

  async function enable() {
    if (!publicKey) return;
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== "granted") {
        toast.error(t("denied"));
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) }));
      const saved = await savePushSubscription(sub.toJSON());
      if (!saved.ok) {
        toast.error(errorMessage(saved.error));
        return;
      }
      setEndpoint(sub.endpoint);
      toast.success(t("enabled"));
    } catch {
      toast.error(t("enableFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await deletePushSubscription({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setEndpoint(null);
      toast.success(t("disabled"));
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    const result = await sendTestPush();
    setBusy(false);
    if (!result.ok) toast.error(errorMessage(result.error));
    else toast.success(t("testSent"));
  }

  async function toggle(kind: NotificationKind, value: boolean) {
    const next = { ...prefs, [kind]: value };
    setPrefs(next);
    const result = await updateNotificationPreferences(next);
    if (!result.ok) {
      setPrefs(prefs);
      toast.error(errorMessage(result.error));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby={`${ids}-device`}>
        <h2 id={`${ids}-device`} className="font-medium">
          {t("deviceTitle")}
        </h2>
        {!publicKey ? (
          <p className="text-sm text-muted-foreground" data-testid="push-status">
            {t("notConfigured")}
          </p>
        ) : support === "checking" ? (
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label={t("checking")} />
        ) : support === "needs-install" ? (
          <p className="text-sm" data-testid="push-status">
            {t("needsInstall")}{" "}
            <Link href="/install" className="font-medium text-primary underline-offset-4 hover:underline">
              {t("howToInstall")}
            </Link>
          </p>
        ) : support === "unsupported" ? (
          <p className="text-sm text-muted-foreground" data-testid="push-status">
            {t("unsupported")}
          </p>
        ) : permission === "denied" ? (
          <p className="text-sm" data-testid="push-status">
            {t("blocked")}
          </p>
        ) : endpoint ? (
          <div className="flex flex-col gap-3">
            <p className="flex items-center gap-2 text-sm" data-testid="push-status">
              <BellRing className="size-4 text-primary" aria-hidden />
              {t("onThisDevice")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={busy} onClick={test}>
                <Send aria-hidden />
                {t("sendTest")}
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={disable}>
                <BellOff aria-hidden />
                {t("turnOff")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground" data-testid="push-status">
              {t("offThisDevice")}
            </p>
            <Button className="self-start" disabled={busy} onClick={enable}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <BellRing aria-hidden />}
              {t("turnOn")}
            </Button>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-1" aria-labelledby={`${ids}-kinds`}>
        <h2 id={`${ids}-kinds`} className="font-medium">
          {t("kindsTitle")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("kindsDescription")}</p>
        <ul className="mt-2 flex flex-col divide-y">
          {KINDS.map((kind) => (
            <li key={kind} className="flex items-center justify-between gap-4 py-3">
              <span className="flex flex-col">
                <Label htmlFor={`${ids}-${kind}`}>{t(`kinds.${kind}`)}</Label>
                <span id={`${ids}-${kind}-hint`} className="text-xs text-muted-foreground">
                  {t(`kindHints.${kind}`)}
                </span>
              </span>
              <Switch
                id={`${ids}-${kind}`}
                aria-describedby={`${ids}-${kind}-hint`}
                checked={prefs[kind]}
                onCheckedChange={(v) => void toggle(kind, v)}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
