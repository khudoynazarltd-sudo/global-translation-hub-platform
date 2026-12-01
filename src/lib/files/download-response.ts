import { NextResponse } from "next/server";

export function createAttachmentResponse(
  file: Blob,
  filename: string,
  contentType: string
) {
  const fallbackName = filename.replace(/[^\x20-\x7E]|["\\]/g, "_") || "download";
  const encodedName = encodeURIComponent(filename).replace(/[!'()*]/g, (character) =>
    "%" + character.charCodeAt(0).toString(16).toUpperCase()
  );

  return new NextResponse(file.stream(), {
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Disposition": "attachment; filename=\"" + fallbackName + "\"; filename*=UTF-8''" + encodedName,
      "Content-Length": String(file.size),
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
