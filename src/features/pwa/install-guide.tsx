"use client";

import { CheckCircle2, Download, Laptop, Share, Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { detectPlatform, isStandalone, type Platform } from "./platform";

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export function InstallGuide() {
  const t = useTranslations("install");
  const [platform, setPlatform] = useState<Platform>("other");
  const [installed, setInstalled] = useState(false);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    // Platform detection needs `navigator`, which only exists after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlatform(detectPlatform(navigator.userAgent, navigator.maxTouchPoints));
    setInstalled(isStandalone());
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) {
    return (
      <Alert>
        <CheckCircle2 className="text-income" aria-hidden />
        <AlertDescription className="text-foreground">{t("alreadyInstalled")}</AlertDescription>
      </Alert>
    );
  }

  const sections = [
    {
      key: "ios" as const,
      title: t("iosTitle"),
      icon: Smartphone,
      steps: [t("iosStep1"), t("iosStep2"), t("iosStep3")],
      extra: (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Share className="size-4" aria-hidden />
          Safari
        </p>
      ),
    },
    {
      key: "android" as const,
      title: t("androidTitle"),
      icon: Smartphone,
      steps: [t("androidStep1"), t("androidStep2")],
      extra: null,
    },
    { key: "other" as const, title: t("desktopTitle"), icon: Laptop, steps: [t("desktopStep1")], extra: null },
  ];
  // Show the current platform first.
  sections.sort((a, b) => (a.key === platform ? -1 : b.key === platform ? 1 : 0));

  return (
    <div className="flex flex-col gap-4">
      {promptEvent ? (
        <Button
          size="lg"
          onClick={async () => {
            await promptEvent.prompt();
            setPromptEvent(null);
          }}
        >
          <Download aria-hidden />
          {t("installButton")}
        </Button>
      ) : null}
      {sections.map(({ key, title, icon: Icon, steps, extra }) => (
        <Card key={key} data-current={key === platform}>
          <CardHeader className="flex-row items-center gap-2">
            <Icon className="size-5 text-primary" aria-hidden />
            <CardTitle>{title}</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="flex list-decimal flex-col gap-2 pl-5">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {extra}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
