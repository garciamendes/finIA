import { randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { withRls } from "@/db/client";
import { dbErrorCode } from "@/db/errors";
import { attachments, transactions } from "@/db/schema";
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_TRANSACTION,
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
 * Uploads a receipt for a transaction. The file goes to the private
 * `attachments` bucket as the signed-in user, so Storage RLS applies too.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return error("not_found", 404);
  const user = await getCurrentUser();
  if (!user) {
    await logEvent({ category: "api", action: "api.attachment.upload", outcome: "denied", targetId: id });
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

  const [transaction] = await withRls(user.claims, (tx) =>
    tx.select({ householdId: transactions.householdId }).from(transactions).where(eq(transactions.id, id)),
  );
  if (!transaction) return error("not_found", 404);

  const [{ value: existing } = { value: 0 }] = await withRls(user.claims, (tx) =>
    tx.select({ value: count() }).from(attachments).where(eq(attachments.transactionId, id)),
  );
  if (existing >= MAX_ATTACHMENTS_PER_TRANSACTION) return error("too_many_files", 409);

  const path = `${transaction.householdId}/${id}/${randomUUID()}.${ATTACHMENT_TYPES[mime]}`;
  const supabase = await createSupabaseServerClient();
  const upload = await supabase.storage.from("attachments").upload(path, bytes, { contentType: mime, upsert: false });
  if (upload.error) {
    // Storage RLS denies uploads to transactions the user cannot edit.
    const status = /row-level security|unauthorized|403/i.test(upload.error.message) ? 403 : 502;
    if (status === 502) console.error("[attachments] upload failed", upload.error);
    return error(status === 403 ? "forbidden" : "unexpected", status);
  }

  try {
    const [row] = await withRls(user.claims, (tx) =>
      tx
        .insert(attachments)
        .values({
          householdId: transaction.householdId,
          transactionId: id,
          storagePath: path,
          fileName: safeFileName(file.name, mime),
          mimeType: mime,
          sizeBytes: bytes.length,
        })
        .returning({ id: attachments.id, fileName: attachments.fileName }),
    );
    await logEvent({
      category: "api",
      action: "api.attachment.upload",
      actorId: user.id,
      householdId: transaction.householdId,
      targetTable: "attachments",
      targetId: row?.id ?? null,
      details: { transactionId: id, mimeType: mime, sizeBytes: bytes.length },
    });
    return NextResponse.json({ ok: true, data: { ...row, mimeType: mime, sizeBytes: bytes.length } });
  } catch (cause) {
    await supabase.storage.from("attachments").remove([path]);
    const code = dbErrorCode(cause);
    if (code === "unexpected") console.error("[attachments] insert failed", cause);
    return error(code, code === "forbidden" ? 403 : 400);
  }
}
