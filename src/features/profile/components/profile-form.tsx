"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { updateProfile } from "../actions";

const schema = z.object({
  displayName: z.string().trim().max(80, { message: "validation.displayNameTooLong" }),
});

export function ProfileForm({ displayName, email }: { displayName: string | null; email: string }) {
  const t = useTranslations("settings");
  const tAll = useTranslations();
  const tc = useTranslations("common");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [pending, startTransition] = useTransition();
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { displayName: displayName ?? "" },
  });
  const fieldError = form.formState.errors.displayName?.message;

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={form.handleSubmit((values) =>
        startTransition(async () => {
          const result = await updateProfile({ displayName: values.displayName });
          if (!result.ok) {
            toast.error(errorMessage(result.error));
            return;
          }
          toast.success(t("saved"));
          form.reset(values);
          router.refresh();
        }),
      )}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="displayName">{t("displayName")}</Label>
        <Input
          id="displayName"
          autoComplete="name"
          placeholder={t("displayNamePlaceholder")}
          aria-invalid={!!fieldError}
          aria-describedby={fieldError ? "displayName-error" : undefined}
          {...form.register("displayName")}
        />
        {fieldError ? (
          <p id="displayName-error" className="text-sm text-destructive">
            {tAll(fieldError as "validation.displayNameTooLong")}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">{t("email")}</Label>
        <Input id="email" value={email} readOnly disabled />
      </div>
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? tc("saving") : tc("save")}
      </Button>
    </form>
  );
}
