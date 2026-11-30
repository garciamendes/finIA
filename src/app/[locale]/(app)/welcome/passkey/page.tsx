import { PasskeyPrompt } from "@/features/auth/components/passkey-prompt";
import { safeNextPath } from "@/features/auth/schemas";
import { initLocale } from "@/i18n/server";

export default async function PasskeyWelcomePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  await initLocale(params);
  const next = safeNextPath((await searchParams).next) ?? "/";
  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
      <PasskeyPrompt next={next} />
    </div>
  );
}
