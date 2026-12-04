import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

// Same limit as the enquiry form.
const MAX_DOCUMENT_SIZE = 15 * 1024 * 1024;

const EXTENSION_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/*
  Issues a one-time signed upload URL for a document that will be
  attached to a new enquiry. The file is staged under
  "pending-documents/" and is only accepted when the enquiry is
  submitted: the server then checks its real type and size, removes
  all metadata and moves it into the enquiry folder.
*/
export async function POST(request: Request) {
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
        message: `"${filename}" is not supported. Please upload PDF, JPG or PNG files.`,
      },
      { status: 400 }
    );
  }

  if (fileSize <= 0 || fileSize > MAX_DOCUMENT_SIZE) {
    return NextResponse.json(
      {
        ok: false,
        message:
          fileSize <= 0
            ? `"${filename}" is empty.`
            : `"${filename}" exceeds the 15 MB limit.`,
      },
      { status: 400 }
    );
  }

  const storagePath = `pending-documents/${randomUUID()}.${extension}`;

  const { data, error } = await supabaseAdmin.storage
    .from("temporary-enquiries")
    .createSignedUploadUrl(storagePath, { upsert: false });

  if (error || !data) {
    console.error("Unable to create signed document upload URL:", error);

    return NextResponse.json(
      { ok: false, message: "Unable to prepare a secure upload." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, path: data.path, token: data.token });
}
