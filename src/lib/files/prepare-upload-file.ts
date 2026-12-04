/*
  Browser-side preparation of files before upload.

  Photos are redrawn on a canvas and re-encoded as JPEG. This:
  - removes all metadata (GPS location, capture time, camera, ...),
  - applies the EXIF orientation so the photo is upright,
  - converts HEIC/WebP photos to JPEG where the browser can decode them,
  - reduces very large photos to a size suitable for documents.

  PDF and DOCX files are passed through unchanged; the server removes
  their metadata.
*/

// Long edge in pixels. 3000 px keeps A4 documents sharp at ~250 dpi.
export const UPLOAD_IMAGE_MAX_EDGE = 3000;

// JPEG quality (0-1).
export const UPLOAD_IMAGE_QUALITY = 1;

const IMAGE_EXTENSION_PATTERN = /\.(jpe?g|png|heic|heif|webp)$/i;

export function isImageFile(file: File) {
  return (
    file.type.startsWith("image/") ||
    IMAGE_EXTENSION_PATTERN.test(file.name)
  );
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });

      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Fall back to an <img> element below.
    }
  }

  const url = URL.createObjectURL(file);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.decoding = "async";
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("decode failed"));
      element.src = url;
    });

    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("encode failed")),
      "image/jpeg",
      UPLOAD_IMAGE_QUALITY
    );
  });
}

function jpegFileName(name: string) {
  const base = (name || "photo").replace(/\.[^./\\]{1,10}$/, "");

  return `${base}.jpg`;
}

export async function prepareUploadFile(file: File): Promise<File> {
  if (!isImageFile(file)) {
    return file;
  }

  let decoded: DecodedImage;

  try {
    decoded = await decodeImage(file);
  } catch {
    throw new Error(
      `"${file.name}" could not be opened. Please upload the photo as JPG or PNG.`
    );
  }

  try {
    const longestEdge = Math.max(decoded.width, decoded.height);
    const scale =
      longestEdge > UPLOAD_IMAGE_MAX_EDGE
        ? UPLOAD_IMAGE_MAX_EDGE / longestEdge
        : 1;
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("canvas unavailable");
    }

    // White background for transparent PNGs.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, width, height);

    const blob = await canvasToBlob(canvas);

    // Free canvas memory early (important on iPhone with many photos).
    canvas.width = 0;
    canvas.height = 0;

    return new File([blob], jpegFileName(file.name), {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } catch {
    throw new Error(
      `"${file.name}" could not be processed. Please try again or upload it as JPG or PNG.`
    );
  } finally {
    decoded.release();
  }
}
