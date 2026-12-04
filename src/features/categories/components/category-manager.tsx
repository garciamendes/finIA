"use client";

import { Archive, ArchiveRestore, Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { COLOR_KEYS } from "@/db/schema";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { createCategory, setCategoryArchived, updateCategory } from "../actions";
import { CATEGORY_ICON_KEYS, CATEGORY_ICONS, categoryIcon } from "../icons";

export type CategoryView = {
  id: string;
  parentId: string | null;
  kind: "expense" | "income";
  name: string;
  icon: string;
  color: (typeof COLOR_KEYS)[number];
  archived: boolean;
};

type Editing = { mode: "create"; kind: "expense" | "income" } | { mode: "edit"; category: CategoryView } | null;

export function CategoryManager({
  householdId,
  categories,
  canEdit,
}: {
  householdId: string;
  categories: CategoryView[];
  canEdit: boolean;
}) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [editing, setEditing] = useState<Editing>(null);
  const ofKind = categories.filter((c) => c.kind === kind);
  const parents = ofKind.filter((c) => !c.parentId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <div
          role="tablist"
          aria-label={t("kind")}
          className="grid flex-1 grid-cols-2 gap-1 rounded-pill bg-surface-muted p-1"
        >
          {(["expense", "income"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`category-tab-${k}`}
              aria-controls="category-panel"
              aria-selected={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "min-h-10 rounded-pill text-sm font-medium",
                kind === k ? "bg-surface shadow-sm" : "text-muted-foreground",
              )}
            >
              {t(`kinds.${k}`)}
            </button>
          ))}
        </div>
        {canEdit ? (
          <Button size="sm" onClick={() => setEditing({ mode: "create", kind })}>
            <Plus aria-hidden />
            {t("new")}
          </Button>
        ) : null}
      </div>

      <div role="tabpanel" id="category-panel" aria-labelledby={`category-tab-${kind}`}>
        <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
          {parents.flatMap((p) =>
            [p, ...ofKind.filter((c) => c.parentId === p.id)].map((c) => (
              <li key={c.id} className={cn(c.parentId && "pl-8", c.archived && "opacity-60")}>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => setEditing({ mode: "edit", category: c })}
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left enabled:hover:bg-surface-muted"
                  data-testid="category-row"
                >
                  <ColorIcon color={c.color} icon={categoryIcon(c.icon)} size="sm" />
                  <span className="flex-1 font-medium">{c.name}</span>
                  {c.archived ? <span className="text-xs text-muted-foreground">{t("archivedLabel")}</span> : null}
                </button>
              </li>
            )),
          )}
        </ul>
      </div>

      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent closeLabel={tc("close")} aria-describedby={undefined}>
          {editing ? (
            <CategoryForm
              key={editing.mode === "edit" ? editing.category.id : `new-${editing.kind}`}
              householdId={householdId}
              editing={editing}
              parents={categories.filter(
                (c) =>
                  !c.parentId &&
                  !c.archived &&
                  c.kind === (editing.mode === "edit" ? editing.category.kind : editing.kind) &&
                  (editing.mode !== "edit" || c.id !== editing.category.id),
              )}
              hasChildren={editing.mode === "edit" && categories.some((c) => c.parentId === editing.category.id)}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function CategoryForm({
  householdId,
  editing,
  parents,
  hasChildren,
  onDone,
}: {
  householdId: string;
  editing: NonNullable<Editing>;
  parents: CategoryView[];
  hasChildren: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const tColors = useTranslations("colors");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const existing = editing.mode === "edit" ? editing.category : null;
  const [name, setName] = useState(existing?.name ?? "");
  const [icon, setIcon] = useState(existing?.icon ?? "tag");
  const [color, setColor] = useState<(typeof COLOR_KEYS)[number]>(existing?.color ?? "slate");
  const [parentId, setParentId] = useState(existing?.parentId ?? "");
  const [pending, setPending] = useState(false);

  async function run(
    action: () => Promise<{ ok: boolean; error?: Parameters<typeof errorMessage>[0] }>,
    message: string,
  ) {
    setPending(true);
    const result = await action().catch(() => ({ ok: false, error: "unexpected" as const }));
    setPending(false);
    if (!result.ok) {
      toast.error(errorMessage(result.error ?? "unexpected"));
      return;
    }
    toast.success(message);
    onDone();
    router.refresh();
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = { name, icon, color, parentId: parentId || null };
        void run(
          () =>
            existing
              ? updateCategory({ categoryId: existing.id, ...fields })
              : createCategory({ householdId, kind: editing.mode === "create" ? editing.kind : "expense", ...fields }),
          existing ? t("saved") : t("created"),
        );
      }}
    >
      <SheetTitle>{existing ? t("editTitle") : t("newTitle")}</SheetTitle>
      <fieldset className="flex flex-col gap-4" disabled={pending}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="category-name">{t("name")}</Label>
          <Input id="category-name" value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} />
        </div>
        {!hasChildren ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-parent">{t("parent")}</Label>
            <NativeSelect id="category-parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">{t("noParent")}</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t("icon")}</legend>
          <div className="grid max-h-44 grid-cols-7 gap-1 overflow-y-auto">
            {CATEGORY_ICON_KEYS.map((key) => {
              const Icon = CATEGORY_ICONS[key];
              return (
                <label
                  key={key}
                  className={cn(
                    "flex size-11 cursor-pointer items-center justify-center rounded-card has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                    icon === key ? "bg-primary/15 text-primary" : "hover:bg-surface-muted",
                  )}
                >
                  <input
                    type="radio"
                    name="category-icon"
                    className="sr-only"
                    checked={icon === key}
                    onChange={() => setIcon(key)}
                    aria-label={key.replaceAll("-", " ")}
                  />
                  <Icon className="size-5" aria-hidden />
                </label>
              );
            })}
          </div>
        </fieldset>
        <ColorPicker
          legend={t("color")}
          name="category-color"
          value={color}
          onChange={setColor}
          labels={(k) => tColors(k)}
        />
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || !name.trim()}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {existing ? tc("save") : t("create")}
        </Button>
        {existing ? (
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              run(
                () => setCategoryArchived({ categoryId: existing.id, archived: !existing.archived }),
                existing.archived ? t("unarchived") : t("archived"),
              )
            }
          >
            {existing.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {existing.archived ? t("unarchive") : t("archive")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
