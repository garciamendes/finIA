import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withRls } from "@/db/client";
import { dbErrorCode } from "@/db/errors";
import { BACKUP_FORMAT, BACKUP_VERSION, backupTables } from "@/features/export/queries";
import { getCurrentHousehold, listMembers } from "@/features/households/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";
import { logEvent } from "@/lib/audit/log";

export const dynamic = "force-dynamic";

/**
 * Full JSON backup of the current household, for owners (`data.export`).
 * Contains what the owner can see under RLS: other members' private entries
 * stay out. Receipt files are listed (metadata) but not included.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    await logEvent({ category: "api", action: "api.export.backup", outcome: "denied" });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { current } = await getCurrentHousehold(user);
  if (!current) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!can(current.role, "data.export")) {
    await logEvent({
      category: "api",
      action: "api.export.backup",
      outcome: "denied",
      actorId: user.id,
      householdId: current.id,
    });
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  try {
    const [tables, members] = await Promise.all([
      withRls(user.claims, async (tx) => {
        await tx.execute(sql`select public.log_export(${current.id}, 'backup')`);
        return backupTables(tx, current.id);
      }),
      listMembers(user.claims, current.id),
    ]);
    const backup = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      exportedBy: user.id,
      household: { id: current.id, name: current.name, currency: current.currency, timezone: current.timezone },
      members: members.map((m) => ({
        userId: m.userId,
        name: m.displayName,
        email: m.email,
        role: m.role,
        joinedAt: m.joinedAt,
      })),
      tables,
    };
    await logEvent({ category: "api", action: "api.export.backup", actorId: user.id, householdId: current.id });
    const name = `byemoney-backup-${new Date().toISOString().slice(0, 10)}.json`;
    return new NextResponse(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const code = dbErrorCode(error);
    if (code === "unexpected") console.error("[export] backup failed", error);
    return NextResponse.json({ error: code }, { status: code === "forbidden" ? 403 : 400 });
  }
}
