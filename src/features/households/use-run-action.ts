"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import type { ActionResult } from "@/lib/action-result";

/**
 * Runs a Server Action in a transition, toasting translated errors.
 * `onSuccess` receives the action's data.
 */
export function useRunAction() {
  const [pending, startTransition] = useTransition();
  const errorMessage = useActionErrorMessage();

  function run<T>(action: () => Promise<ActionResult<T>>, onSuccess: (data: T) => void) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(errorMessage(result.error, result.retryAfterSeconds));
        return;
      }
      onSuccess(result.data);
    });
  }

  return { pending, run };
}
