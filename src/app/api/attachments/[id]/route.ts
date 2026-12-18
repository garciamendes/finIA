import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { withRls } from "@/db/client";
import { attachments } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logEvent } from "@/lib/audit/log";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Streams a receipt to household members (RLS on both the row and the object). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse(null, { status: 404 });
  const user = await getCurrentUser();
  if (!user) {
    await logEvent({ category: "api", action: "api.attachment.view", outcome: "denied", targetId: id });
    return new NextResponse(null, { status: 401 });
  }

  const [row] = await withRls(user.claims, (tx) =>
    tx
      .select({ path: attachments.storagePath, mime: attachments.mimeType, name: attachments.fileName })
      .from(attachments)
      .where(eq(attachments.id, id)),
  );
  if (!row) {
    await logEvent({
      category: "api",
      action: "api.attachment.view",
      outcome: "denied",
      actorId: user.id,
      targetId: id,
    });
    return new NextResponse(null, { status: 404 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.storage.from("attachments").download(row.path);
  if (error || !data) return new NextResponse(null, { status: 404 });

  const download = request.nextUrl.searchParams.get("download") === "1";
  await logEvent({
    category: "api",
    action: download ? "api.attachment.download" : "api.attachment.view",
    actorId: user.id,
    targetTable: "attachments",
    targetId: id,
  });
  return new NextResponse(data.stream(), {
    headers: {
      "Content-Type": row.mime,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
