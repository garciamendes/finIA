import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { withRls } from "@/db/client";
import { dbErrorCode } from "@/db/errors";
import { settlementReceipts, settlements } from "@/db/schema";
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  safeFileName,
  sniffAttachmentType,
} from "@/features/transactions/attachment-files";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimits, RATE_LIMITS } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logEvent } from "@/lib/audit/log";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function error(code: string, status: number) {
  return NextResponse.json({ ok: false, error: code }, { status });
}

/**
 * Uploads the proof of payment for a settlement (one file). Same checks and
 * private bucket as transaction receipts; Storage RLS applies as the user.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return error("not_found", 404);
  const user = await getCurrentUser();
  if (!user) {
    await logEvent({ category: "api", action: "api.settlement_receipt.upload", outcome: "denied", targetId: id });
    return error("unauthorized", 401);
  }

  const limit = await checkRateLimits([
    { key: `attachments:upload:${user.id}`, rule: RATE_LIMITS.attachmentUploadPerUser },
  ]);
  if (!limit.allowed) return error("rate_limited", 429);

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_ATTACHMENT_BYTES + 64 * 1024) return error("file_too_large", 413);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return error("invalid_input", 400);
  if (file.size === 0 || file.size > MAX_ATTACHMENT_BYTES) return error("file_too_large", 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffAttachmentType(bytes);
  if (!mime) return error("file_type", 415);

  const [settlement] = await withRls(user.claims, (tx) =>
    tx.select({ householdId: settlements.householdId }).from(settlements).where(eq(settlements.id, id)),
  );
  if (!settlement) return error("not_found", 404);
  const [existing] = await withRls(user.claims, (tx) =>
    tx
      .select({ id: settlementReceipts.settlementId })
      .from(settlementReceipts)
      .where(eq(settlementReceipts.settlementId, id)),
  );
  if (existing) return error("too_many_files", 409);

  const path = `${settlement.householdId}/settlements/${id}/${randomUUID()}.${ATTACHMENT_TYPES[mime]}`;
  const supabase = await createSupabaseServerClient();
  const upload = await supabase.storage.from("attachments").upload(path, bytes, { contentType: mime, upsert: false });
  if (upload.error) {
    const status = /row-level security|unauthorized|403/i.test(upload.error.message) ? 403 : 502;
    if (status === 502) console.error("[settlement receipt] upload failed", upload.error);
    return error(status === 403 ? "forbidden" : "unexpected", status);
  }

  try {
    await withRls(user.claims, (tx) =>
      tx.insert(settlementReceipts).values({
        settlementId: id,
        householdId: settlement.householdId,
        storagePath: path,
        fileName: safeFileName(file.name, mime),
        mimeType: mime,
        sizeBytes: bytes.length,
      }),
    );
    await logEvent({
      category: "api",
      action: "api.settlement_receipt.upload",
      actorId: user.id,
      householdId: settlement.householdId,
      targetTable: "settlement_receipts",
      targetId: id,
      details: { mimeType: mime, sizeBytes: bytes.length },
    });
    return NextResponse.json({ ok: true, data: { settlementId: id } });
  } catch (cause) {
    await supabase.storage.from("attachments").remove([path]);
    const code = dbErrorCode(cause);
    if (code === "unexpected") console.error("[settlement receipt] insert failed", cause);
    return error(code, code === "forbidden" ? 403 : 400);
  }
}

/** Shows the proof of payment to household members (RLS on the row and the object). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse(null, { status: 404 });
  const user = await getCurrentUser();
  if (!user) {
    await logEvent({ category: "api", action: "api.settlement_receipt.view", outcome: "denied", targetId: id });
    return new NextResponse(null, { status: 401 });
  }

  const [row] = await withRls(user.claims, (tx) =>
    tx
      .select({
        path: settlementReceipts.storagePath,
        mime: settlementReceipts.mimeType,
        name: settlementReceipts.fileName,
      })
      .from(settlementReceipts)
      .where(eq(settlementReceipts.settlementId, id)),
  );
  if (!row) return new NextResponse(null, { status: 404 });

  const supabase = await createSupabaseServerClient();
  const { data, error: downloadError } = await supabase.storage.from("attachments").download(row.path);
  if (downloadError || !data) return new NextResponse(null, { status: 404 });

  const download = request.nextUrl.searchParams.get("download") === "1";
  await logEvent({
    category: "api",
    action: download ? "api.settlement_receipt.download" : "api.settlement_receipt.view",
    actorId: user.id,
    targetTable: "settlement_receipts",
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
