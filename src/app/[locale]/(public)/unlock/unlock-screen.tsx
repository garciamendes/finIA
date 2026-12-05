"use client";

import { useCallback } from "react";
import { UnlockPanel } from "@/features/auth/components/unlock-panel";
import { useRouter } from "@/i18n/navigation";

export function UnlockScreen({ next }: { next: string }) {
  const router = useRouter();
  const onUnlocked = useCallback(() => {
    router.replace(next);
    router.refresh();
  }, [next, router]);
  return <UnlockPanel onUnlocked={onUnlocked} />;
}
