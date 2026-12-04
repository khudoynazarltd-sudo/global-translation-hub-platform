import { createClient } from "@/lib/supabase/client";

/*
  Browser helpers for uploading files directly to Supabase Storage
  with a server-issued signed upload URL. Files never pass through the
  Vercel function body, so the 4.5 MB request limit does not apply.
*/

const UPLOAD_TIMEOUT_MS = 180_000;
const REQUEST_TIMEOUT_MS = 90_000;

/*
  Reads a JSON response safely. If the server returns plain text or
  HTML (for example "Request Entity Too Large"), a readable error is
  thrown instead of the browser's generic JSON parse error.
*/
export async function readJsonResponse<T = Record<string, unknown>>(
  response: Response
): Promise<T> {
  const text = await response.text();

  try {
    return JSON.parse(text) as T;
  } catch {
    if (response.status === 413) {
      throw new Error(
        "The file is too large to upload. Please choose a smaller file."
      );
    }

    if (response.status === 504 || response.status === 408) {
      throw new Error(
        "The server took too long to respond. Please try again."
      );
    }

    throw new Error(
      `The server returned an unexpected response (HTTP ${response.status}). Please try again.`
    );
  }
}

export function withTimeout<T>(
  promise: Promise<T>,
  milliseconds: number,
  message: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

export async function postJson<T = Record<string, unknown>>(
  url: string,
  body: unknown
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await readJsonResponse<T & { ok?: boolean; message?: string }>(
      response
    );

    if (!response.ok || data.ok === false) {
      throw new Error(data.message || "The request failed.");
    }

    return data;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("The server took too long to respond. Please try again.");
    }

    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/*
  Requests a signed upload URL from `prepareUrl` and uploads the file
  to it. One automatic retry with a fresh URL on failure.
*/
export async function uploadFileWithSignedUrl({
  prepareUrl,
  bucket,
  file,
}: {
  prepareUrl: string;
  bucket: string;
  file: File;
}): Promise<{ path: string }> {
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const prepared = await postJson<{ path: string; token: string }>(
        prepareUrl,
        {
          filename: file.name,
          mimeType: file.type,
          fileSize: file.size,
        }
      );

      const supabase = createClient();

      const { error } = await withTimeout(
        supabase.storage
          .from(bucket)
          .uploadToSignedUrl(prepared.path, prepared.token, file, {
            contentType: file.type || "application/octet-stream",
          }),
        UPLOAD_TIMEOUT_MS,
        "The upload took too long. Please check your connection and try again."
      );

      if (error) {
        throw new Error(error.message || "The upload failed.");
      }

      return { path: prepared.path };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("The upload failed.");
}

/*
  Runs `worker` over `items` with at most `limit` running at once.
  A failing item does not stop the others.
*/
export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
) {
  let nextIndex = 0;

  async function runNext(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex++;

      try {
        await worker(items[index], index);
      } catch {
        // The worker reports its own errors.
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => runNext())
  );
}
