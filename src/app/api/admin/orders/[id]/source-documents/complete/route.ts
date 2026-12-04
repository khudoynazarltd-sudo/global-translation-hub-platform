import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  filenameWithExtension,
  sanitizeUploadedFile,
  UnsupportedFileError,
} from "@/lib/files/sanitize-file";
import { invalidateCertifiedBundle } from "@/lib/orders/invalidate-certified-bundle";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const BUCKET = "order-source-files";

/*
  Finalises a direct upload: downloads the pending object, checks its
  real type and size, removes all metadata, stores the cleaned file and
  creates the document record. The pending object is always deleted.
*/
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await requireAdmin();

  const { id: orderId } = await context.params;

  let body: { path?: unknown; originalFilename?: unknown };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Invalid request body." },
      { status: 400 }
    );
  }

  const pendingPath = String(body.path ?? "").trim();
  const originalFilename =
    String(body.originalFilename ?? "").trim().slice(0, 200) || "document";

  const { data: order, error: orderError } = await supabaseAdmin
    .from("orders")
    .select("id, order_reference, enquiry_id")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError || !order) {
    return NextResponse.json(
      { ok: false, message: "Order not found." },
      { status: 404 }
    );
  }

  const pendingPrefix = `${order.order_reference}/pending/`;
  const pendingPattern = /^[0-9a-f-]{36}\.(pdf|jpg|png|docx)$/;

  if (
    !pendingPath.startsWith(pendingPrefix) ||
    !pendingPattern.test(pendingPath.slice(pendingPrefix.length))
  ) {
    return NextResponse.json(
      { ok: false, message: "Invalid upload reference." },
      { status: 400 }
    );
  }

  const removePending = async () => {
    const { error } = await supabaseAdmin.storage
      .from(BUCKET)
      .remove([pendingPath]);

    if (error) {
      console.error("Pending upload removal failed:", error);
    }
  };

  let finalPath: string | null = null;

  try {
    const { data: pendingFile, error: downloadError } =
      await supabaseAdmin.storage.from(BUCKET).download(pendingPath);

    if (downloadError || !pendingFile) {
      return NextResponse.json(
        {
          ok: false,
          message: `"${originalFilename}" was not received. Please upload it again.`,
        },
        { status: 400 }
      );
    }

    if (pendingFile.size <= 0 || pendingFile.size > MAX_FILE_SIZE) {
      await removePending();

      return NextResponse.json(
        {
          ok: false,
          message:
            pendingFile.size <= 0
              ? `"${originalFilename}" is empty.`
              : `"${originalFilename}" exceeds 25 MB.`,
        },
        { status: 400 }
      );
    }

    const cleaned = await sanitizeUploadedFile(
      await pendingFile.arrayBuffer(),
      { allowedTypes: ["pdf", "jpeg", "png", "docx"] }
    );

    finalPath = `${order.order_reference}/${randomUUID()}.${cleaned.extension}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(finalPath, cleaned.bytes, {
        contentType: cleaned.mimeType,
        upsert: false,
      });

    if (uploadError) {
      finalPath = null;
      throw new Error(`Unable to store "${originalFilename}".`);
    }

    const { data: document, error: documentError } = await supabaseAdmin
      .from("documents")
      .insert({
        enquiry_id: order.enquiry_id,
        storage_path: finalPath,
        original_filename: filenameWithExtension(
          originalFilename,
          cleaned.extension
        ),
        mime_type: cleaned.mimeType,
        file_size: cleaned.bytes.length,
        status: "order_source",
        expires_at: null,
      })
      .select("id")
      .single();

    if (documentError || !document) {
      throw new Error(`Unable to save "${originalFilename}".`);
    }

    await removePending();
    await invalidateCertifiedBundle(order.id);

    return NextResponse.json({ ok: true, documentId: document.id });
  } catch (error) {
    await removePending();

    if (finalPath) {
      await supabaseAdmin.storage.from(BUCKET).remove([finalPath]);
    }

    if (error instanceof UnsupportedFileError) {
      return NextResponse.json(
        { ok: false, message: `"${originalFilename}": ${error.message}` },
        { status: 400 }
      );
    }

    console.error("Source document completion failed:", error);

    return NextResponse.json(
      {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : `Unable to add "${originalFilename}".`,
      },
      { status: 500 }
    );
  }
}
