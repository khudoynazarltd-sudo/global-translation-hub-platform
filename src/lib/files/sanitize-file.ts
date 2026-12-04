import sharp from "sharp";
import JSZip from "jszip";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
} from "pdf-lib";

/*
  Server-side metadata removal for every uploaded file.

  - JPEG: EXIF (GPS, capture time, camera, ...), XMP, IPTC and
    comments are removed. Photos with an EXIF orientation are
    rotated into the pixels first so they never appear sideways.
  - PNG:  text, EXIF and timestamp chunks are removed (lossless).
  - PDF:  document information (author, creator, dates, ...),
    XMP metadata and EXIF inside embedded JPEG images are removed.
  - DOCX: core and extended document properties are reset.

  The detected type always comes from the file content, never
  from the client-supplied name or MIME type.
*/

export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type DetectedFileType =
  | "pdf"
  | "jpeg"
  | "png"
  | "docx"
  | "heic"
  | "unknown";

export type SanitizedFile = {
  bytes: Uint8Array;
  mimeType: string;
  extension: "pdf" | "jpg" | "png" | "docx";
  type: Exclude<DetectedFileType, "heic" | "unknown">;
};

export class UnsupportedFileError extends Error {}

const MIME_BY_TYPE = {
  pdf: "application/pdf",
  jpeg: "image/jpeg",
  png: "image/png",
  docx: DOCX_MIME_TYPE,
} as const;

const EXTENSION_BY_TYPE = {
  pdf: "pdf",
  jpeg: "jpg",
  png: "png",
  docx: "docx",
} as const;

export function mimeTypeForDetectedType(
  type: keyof typeof MIME_BY_TYPE
) {
  return MIME_BY_TYPE[type];
}

export function detectFileType(
  bytes: Uint8Array
): DetectedFileType {
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return "pdf";
  }

  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpeg";
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) {
    return "docx";
  }

  if (bytes.length >= 12) {
    const box = String.fromCharCode(
      ...bytes.subarray(4, 12)
    );

    if (
      /^ftyp(heic|heix|hevc|heim|heis|mif1|msf1|avif)$/.test(
        box
      )
    ) {
      return "heic";
    }
  }

  return "unknown";
}

/* ------------------------------------------------------------------ */
/* JPEG                                                               */
/* ------------------------------------------------------------------ */

function startsWithAscii(
  bytes: Uint8Array,
  offset: number,
  text: string
) {
  if (offset + text.length > bytes.length) {
    return false;
  }

  for (let index = 0; index < text.length; index++) {
    if (bytes[offset + index] !== text.charCodeAt(index)) {
      return false;
    }
  }

  return true;
}

/*
  Lossless removal of metadata segments from a JPEG stream.
  Kept: APP0 (JFIF), APP2 ICC_PROFILE (colour), APP14 (Adobe colour
  transform). Removed: APP1 (EXIF/XMP), APP13 (IPTC), all other
  APPn segments and COM comments.
*/
export function stripJpegMetadata(
  input: Uint8Array
): Uint8Array {
  if (
    input.length < 4 ||
    input[0] !== 0xff ||
    input[1] !== 0xd8
  ) {
    return input;
  }

  const parts: Uint8Array[] = [
    input.subarray(0, 2),
  ];

  let offset = 2;

  while (offset + 4 <= input.length) {
    if (input[offset] !== 0xff) {
      // Corrupt structure: keep the remainder untouched.
      parts.push(input.subarray(offset));
      offset = input.length;
      break;
    }

    const marker = input[offset + 1];

    // Fill bytes.
    if (marker === 0xff) {
      offset += 1;
      continue;
    }

    // Start of scan: the rest is image data.
    if (marker === 0xda) {
      parts.push(input.subarray(offset));
      offset = input.length;
      break;
    }

    // Markers without a length field.
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      parts.push(input.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }

    const segmentLength =
      (input[offset + 2] << 8) | input[offset + 3];
    const segmentEnd = offset + 2 + segmentLength;

    if (segmentLength < 2 || segmentEnd > input.length) {
      parts.push(input.subarray(offset));
      offset = input.length;
      break;
    }

    const payloadStart = offset + 4;
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const isComment = marker === 0xfe;

    let keep = true;

    if (isComment) {
      keep = false;
    } else if (isApp) {
      keep =
        marker === 0xe0 ||
        marker === 0xee ||
        (marker === 0xe2 &&
          startsWithAscii(input, payloadStart, "ICC_PROFILE"));
    }

    if (keep) {
      parts.push(input.subarray(offset, segmentEnd));
    }

    offset = segmentEnd;
  }

  if (offset < input.length) {
    parts.push(input.subarray(offset));
  }

  const totalLength = parts.reduce(
    (sum, part) => sum + part.length,
    0
  );
  const output = new Uint8Array(totalLength);
  let position = 0;

  for (const part of parts) {
    output.set(part, position);
    position += part.length;
  }

  return output;
}

async function sanitizeJpeg(
  bytes: Uint8Array
): Promise<Uint8Array> {
  let orientation = 1;

  try {
    const metadata = await sharp(bytes).metadata();
    orientation = metadata.orientation ?? 1;
  } catch {
    orientation = 1;
  }

  if (orientation !== 1) {
    // Bake the rotation into the pixels; sharp writes no metadata.
    const rotated = await sharp(bytes)
      .rotate()
      .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
      .toBuffer();

    return stripJpegMetadata(new Uint8Array(rotated));
  }

  return stripJpegMetadata(bytes);
}

/* ------------------------------------------------------------------ */
/* PNG                                                                */
/* ------------------------------------------------------------------ */

const PNG_CHUNKS_TO_REMOVE = new Set([
  "tEXt",
  "zTXt",
  "iTXt",
  "eXIf",
  "tIME",
]);

export function stripPngMetadata(
  input: Uint8Array
): Uint8Array {
  if (input.length < 8) {
    return input;
  }

  const parts: Uint8Array[] = [input.subarray(0, 8)];
  let offset = 8;

  while (offset + 12 <= input.length) {
    const length =
      ((input[offset] << 24) >>> 0) +
      (input[offset + 1] << 16) +
      (input[offset + 2] << 8) +
      input[offset + 3];
    const type = String.fromCharCode(
      ...input.subarray(offset + 4, offset + 8)
    );
    const chunkEnd = offset + 12 + length;

    if (chunkEnd > input.length) {
      parts.push(input.subarray(offset));
      offset = input.length;
      break;
    }

    if (!PNG_CHUNKS_TO_REMOVE.has(type)) {
      parts.push(input.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;

    if (type === "IEND") {
      break;
    }
  }

  const totalLength = parts.reduce(
    (sum, part) => sum + part.length,
    0
  );
  const output = new Uint8Array(totalLength);
  let position = 0;

  for (const part of parts) {
    output.set(part, position);
    position += part.length;
  }

  return output;
}

/* ------------------------------------------------------------------ */
/* PDF                                                                */
/* ------------------------------------------------------------------ */

function isDctImageStream(stream: PDFStream) {
  const filter = stream.dict.get(PDFName.of("Filter"));

  if (filter instanceof PDFName) {
    return filter === PDFName.of("DCTDecode");
  }

  if (filter instanceof PDFArray && filter.size() === 1) {
    return filter.get(0) === PDFName.of("DCTDecode");
  }

  return false;
}

export async function sanitizePdf(
  bytes: Uint8Array
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, {
    updateMetadata: false,
  });

  const context = document.context;
  const metadataKey = PDFName.of("Metadata");
  const pieceInfoKey = PDFName.of("PieceInfo");

  // Remove the document information dictionary.
  const infoReference = context.trailerInfo.Info;

  if (infoReference) {
    context.trailerInfo.Info = undefined;
  }

  for (const [reference, object] of context.enumerateIndirectObjects()) {
    if (infoReference && reference === infoReference) {
      context.delete(reference);
      continue;
    }

    const dict =
      object instanceof PDFDict
        ? object
        : object instanceof PDFStream
          ? object.dict
          : null;

    if (!dict) {
      continue;
    }

    // XMP packets and application private data.
    dict.delete(metadataKey);
    dict.delete(pieceInfoKey);

    if (
      dict.get(PDFName.of("Type")) === metadataKey
    ) {
      context.delete(reference);
      continue;
    }

    // EXIF inside embedded JPEG images (e.g. phone photos saved as PDF).
    if (
      object instanceof PDFRawStream &&
      dict.get(PDFName.of("Subtype")) === PDFName.of("Image") &&
      isDctImageStream(object)
    ) {
      const cleaned = stripJpegMetadata(object.contents);

      if (cleaned.length !== object.contents.length) {
        dict.set(PDFName.of("Length"), PDFNumber.of(cleaned.length));
        context.assign(reference, PDFRawStream.of(dict, cleaned));
      }
    }
  }

  return document.save({ updateFieldAppearances: false });
}

/* ------------------------------------------------------------------ */
/* DOCX                                                               */
/* ------------------------------------------------------------------ */

const NEUTRAL_CORE_PROPERTIES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
  'xmlns:dcterms="http://purl.org/dc/terms/" ' +
  'xmlns:dcmitype="http://purl.org/dc/dcmitype/" ' +
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"></cp:coreProperties>';

async function sanitizeDocx(
  bytes: Uint8Array
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);

  if (!zip.file("word/document.xml")) {
    throw new UnsupportedFileError(
      "The file is not a valid Word (.docx) document."
    );
  }

  if (zip.file("docProps/core.xml")) {
    zip.file("docProps/core.xml", NEUTRAL_CORE_PROPERTIES);
  }

  const appFile = zip.file("docProps/app.xml");

  if (appFile) {
    const appXml = await appFile.async("string");
    const cleaned = appXml
      .replace(/<Company>[\s\S]*?<\/Company>/g, "")
      .replace(/<Manager>[\s\S]*?<\/Manager>/g, "")
      .replace(/<Template>[\s\S]*?<\/Template>/g, "")
      .replace(/<HyperlinkBase>[\s\S]*?<\/HyperlinkBase>/g, "");

    zip.file("docProps/app.xml", cleaned);
  }

  if (zip.file("docProps/custom.xml")) {
    // Custom properties may hold names or IDs. Keep the part (it is
    // referenced from the package relationships) but empty it.
    zip.file(
      "docProps/custom.xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" ' +
        'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"></Properties>'
    );
  }

  const output = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return output;
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                 */
/* ------------------------------------------------------------------ */

export async function sanitizeUploadedFile(
  input: Uint8Array | ArrayBuffer,
  options: {
    allowedTypes: ReadonlyArray<"pdf" | "jpeg" | "png" | "docx">;
  }
): Promise<SanitizedFile> {
  const bytes =
    input instanceof Uint8Array ? input : new Uint8Array(input);

  const type = detectFileType(bytes);

  if (type === "heic") {
    throw new UnsupportedFileError(
      "HEIC photos are not supported. Please upload the photo as JPG or PNG."
    );
  }

  if (
    type === "unknown" ||
    !options.allowedTypes.includes(type)
  ) {
    throw new UnsupportedFileError(
      "This file type is not supported."
    );
  }

  let cleaned: Uint8Array;

  try {
    switch (type) {
      case "jpeg":
        cleaned = await sanitizeJpeg(bytes);
        break;
      case "png":
        cleaned = stripPngMetadata(bytes);
        break;
      case "pdf":
        cleaned = await sanitizePdf(bytes);
        break;
      case "docx":
        cleaned = await sanitizeDocx(bytes);
        break;
    }
  } catch (error) {
    if (error instanceof UnsupportedFileError) {
      throw error;
    }

    console.error(`Metadata removal failed for ${type} file:`, error);

    throw new UnsupportedFileError(
      type === "pdf"
        ? "This PDF could not be processed. It may be password-protected or damaged."
        : "This file could not be processed. It may be damaged."
    );
  }

  return {
    bytes: cleaned,
    mimeType: MIME_BY_TYPE[type],
    extension: EXTENSION_BY_TYPE[type],
    type,
  };
}

/*
  Replaces the extension of an original file name so that the stored
  name matches the real content (e.g. IMG_0001.HEIC -> IMG_0001.jpg).
*/
export function filenameWithExtension(
  originalFilename: string,
  extension: string
) {
  const trimmed = originalFilename.trim() || "document";
  const base = trimmed.replace(/\.[^./\\]{1,10}$/, "");

  return `${base}.${extension}`;
}

/*
  Used when assembling the certified bundle: files stored before
  metadata removal existed are cleaned on the fly. If a file cannot be
  cleaned (for example an unusual PDF), the original is used so the
  bundle can still be generated, and a warning is logged.
*/
export async function cleanBytesForBundle(
  bytes: Uint8Array,
  label: string
): Promise<Uint8Array> {
  try {
    const cleaned = await sanitizeUploadedFile(bytes, {
      allowedTypes: ["pdf", "jpeg", "png"],
    });

    return cleaned.bytes;
  } catch (error) {
    console.warn(
      `Metadata could not be removed from ${label}; using the original file.`,
      error
    );

    return bytes;
  }
}
