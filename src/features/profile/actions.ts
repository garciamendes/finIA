"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { withRls } from "@/db/client";
import { profiles } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { getCurrentUser } from "@/lib/auth/session";
import { profileUpdateSchema, type ProfileUpdateInput } from "./schemas";

export async function updateProfile(input: ProfileUpdateInput): Promise<ActionResult> {
  const parsed = profileUpdateSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");

  const values = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  if (Object.keys(values).length === 0) return ok();

  try {
    await withRls(user.claims, (tx) => tx.update(profiles).set(values).where(eq(profiles.id, user.id)));
  } catch (error) {
    console.error("[profile] update failed", error);
    return fail("unexpected");
  }

  if (parsed.data.locale) {
    // Keep the locale cookie in sync so the next visit opens in this language.
    (await cookies()).set("NEXT_LOCALE", parsed.data.locale, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
  }
  revalidatePath("/", "layout");
  return ok();
}

export async function dismissPasskeyPrompt(): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  await withRls(user.claims, (tx) =>
    tx.update(profiles).set({ passkeyPromptDismissedAt: new Date() }).where(eq(profiles.id, user.id)),
  );
  return ok();
}
