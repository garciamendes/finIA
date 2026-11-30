import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { CategoryManager } from "@/features/categories/components/category-manager";
import { listCategories } from "@/features/categories/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "categories" });
  return { title: t("title") };
}

export default async function CategoriesPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("categories");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const categories = await listCategories(user.claims, current.id);
  const canEdit = can(current.role, "categories.edit");

  return (
    <>
      <PageHeader title={t("title")} description={canEdit ? t("description") : t("readOnly")} />
      <CategoryManager
        householdId={current.id}
        canEdit={canEdit}
        categories={categories.map(({ id, parentId, kind, name, icon, color, archived }) => ({
          id,
          parentId,
          kind,
          name,
          icon,
          color,
          archived,
        }))}
      />
    </>
  );
}
