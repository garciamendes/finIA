import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { BankAccountLinks, BankConnectionForm } from "@/features/bank/components/bank-settings";
import { connectionApiKey } from "@/features/bank/connection";
import { bankSyncConfigured } from "@/features/bank/crypto";
import { BankError, pluggyAccounts } from "@/features/bank/pluggy";
import { getMyBankConnection } from "@/features/bank/queries";
import type { BankAccount } from "@/features/bank/rows";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import type { ActionErrorCode } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/db/client";
import { bankConnections } from "@/db/schema";
import { eq } from "drizzle-orm";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "bank" });
  return { title: t("title") };
}

/** Reads the member's bank accounts from Pluggy, live (nothing is stored but the links). */
async function loadBankAccounts(connectionId: string, itemIds: string[]) {
  const [row] = await db()
    .select({ clientId: bankConnections.clientId, clientSecretEnc: bankConnections.clientSecretEnc })
    .from(bankConnections)
    .where(eq(bankConnections.id, connectionId));
  if (!row) return { accounts: [] as BankAccount[], error: null };
  try {
    const apiKey = await connectionApiKey(row);
    const accounts = (await Promise.all(itemIds.map((id) => pluggyAccounts(apiKey, id)))).flat();
    return { accounts, error: null };
  } catch (error) {
    if (error instanceof BankError) return { accounts: [] as BankAccount[], error: error.code as ActionErrorCode };
    throw error;
  }
}

export default async function BankSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("bank");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const configured = bankSyncConfigured();
  const connection = configured ? await getMyBankConnection(user.claims, current.id) : null;
  const [accounts, bank] = await Promise.all([
    listAccounts(user.claims, current.id),
    connection ? loadBankAccounts(connection.id, connection.itemIds) : null,
  ]);

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">{tc("back")}</Link>
          </Button>
        }
      />
      {!configured ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground" data-testid="bank-not-configured">
              {t("notConfigured")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("howTitle")}</CardTitle>
              <CardDescription>{t("howDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-sm">
                {(["step1", "step2", "step3", "step4"] as const).map((step) => (
                  <li key={step}>
                    {t.rich(step, {
                      meu: (chunks) => (
                        <a className="underline" href="https://meu.pluggy.ai" target="_blank" rel="noreferrer">
                          {chunks}
                        </a>
                      ),
                      dash: (chunks) => (
                        <a className="underline" href="https://dashboard.pluggy.ai" target="_blank" rel="noreferrer">
                          {chunks}
                        </a>
                      ),
                    })}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("credentialsTitle")}</CardTitle>
              <CardDescription>{t("credentialsDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              <BankConnectionForm
                householdId={current.id}
                connection={
                  connection
                    ? {
                        clientId: connection.clientId,
                        itemIds: connection.itemIds,
                        autoImport: connection.autoImport,
                        lastSyncedAt: connection.lastSyncedAt,
                        lastError: connection.lastError,
                      }
                    : null
                }
              />
              {connection?.lastError ? <p className="mt-4 text-sm text-destructive">{t("lastError")}</p> : null}
            </CardContent>
          </Card>
          {connection && bank ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("accountsTitle")}</CardTitle>
                <CardDescription>{t("accountsDescription")}</CardDescription>
              </CardHeader>
              <CardContent>
                <BankAccountLinks
                  householdId={current.id}
                  bankAccounts={bank.accounts}
                  error={bank.error}
                  accounts={usableAccounts(accounts, user.id).map((a) => ({
                    id: a.id,
                    name: a.name,
                    isCard: a.type === "credit_card",
                  }))}
                  links={connection.links}
                  currency={current.currency}
                />
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </>
  );
}
