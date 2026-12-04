import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 25 * 1024 * 1024;

const EXTENSION_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
};

/*
  Issues a one-time signed upload URL so the browser can upload a
  source document directly to Supabase Storage. The file lands in a
  "pending" folder of this order and is only accepted after the
  /complete step has validated and cleaned it.
*/
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await requireAdmin();

  const { id: orderId } = await context.params;

  let body: { filename?: unknown; mimeType?: unknown; fileSize?: unknown };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Invalid request body." },
      { status: 400 }
    );
  }

  const filename = String(body.filename ?? "").trim();
  const mimeType = String(body.mimeType ?? "").trim();
  const fileSize = Number(body.fileSize);
  const extension = EXTENSION_BY_MIME[mimeType];

  if (!filename || !Number.isFinite(fileSize)) {
    return NextResponse.json(
      { ok: false, message: "File information is incomplete." },
      { status: 400 }
    );
  }

  if (!extension) {
    return NextResponse.json(
      {
        ok: false,
        message: `"${filename}" is not supported. Please upload PDF, JPG, PNG or DOCX files.`,
      },
      { status: 400 }
    );
  }

  if (fileSize <= 0 || fileSize > MAX_FILE_SIZE) {
    return NextResponse.json(
      {
        ok: false,
        message:
          fileSize <= 0
            ? `"${filename}" is empty.`
            : `"${filename}" exceeds 25 MB.`,
      },
      { status: 400 }
    );
  }

  const { data: order, error: orderError } = await supabaseAdmin
    .from("orders")
    .select("id, order_reference")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError || !order) {
    return NextResponse.json(
      { ok: false, message: "Order not found." },
      { status: 404 }
    );
  }

  const storagePath = `${order.order_reference}/pending/${randomUUID()}.${extension}`;

  const { data, error } = await supabaseAdmin.storage
    .from("order-source-files")
    .createSignedUploadUrl(storagePath, { upsert: false });

  if (error || !data) {
    console.error("Unable to create signed source upload URL:", error);

    return NextResponse.json(
      { ok: false, message: "Unable to prepare a secure upload." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, path: data.path, token: data.token });
}
