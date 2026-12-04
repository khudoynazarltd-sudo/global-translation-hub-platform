"use client";

import {
  useRef,
  useState,
} from "react";

import {
  useRouter,
} from "next/navigation";

import DocumentOrderInput from "@/app/admin/orders/DocumentOrderInput";
import {
  prepareUploadFile,
} from "@/lib/files/prepare-upload-file";
import {
  postJson,
  runWithConcurrency,
  uploadFileWithSignedUrl,
} from "@/lib/files/direct-upload";

type UploadState =
  | "waiting"
  | "preparing"
  | "uploading"
  | "saving"
  | "done"
  | "error";

type UploadProgress = {
  name: string;
  state: UploadState;
  error?: string;
};

const UPLOAD_STATE_LABELS: Record<UploadState, string> = {
  waiting: "Waiting",
  preparing: "Preparing (removing metadata)",
  uploading: "Uploading",
  saving: "Checking and saving",
  done: "Added",
  error: "Failed",
};

// Number of files uploaded at the same time.
const UPLOAD_CONCURRENCY = 2;

type SourceDocument = {
  id: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  status: string;
  sort_order?: number | null;
};

function readableStatus(
  status: string
) {
  return status
    .split("_")
    .map(
      (word) =>
        word.charAt(0).toUpperCase() +
        word.slice(1)
    )
    .join(" ");
}

export default function SourceDocumentManager({
  orderId,
  documents,
}: {
  orderId: string;
  documents: SourceDocument[];
}) {
  const router =
    useRouter();

  const fileInputRef =
    useRef<HTMLInputElement | null>(
      null
    );

  const [files, setFiles] =
    useState<File[]>([]);

  const [uploading, setUploading] =
    useState(false);

  const [
    deletingDocumentId,
    setDeletingDocumentId,
  ] =
    useState<string | null>(
      null
    );

  const [message, setMessage] =
    useState("");

  const [errorMessage, setErrorMessage] =
    useState("");

  const [progress, setProgress] =
    useState<UploadProgress[]>([]);

  async function uploadDocuments() {
    if (
      files.length === 0 ||
      uploading
    ) {
      return;
    }

    const queue = [...files];

    setUploading(true);
    setMessage("");
    setErrorMessage("");
    setProgress(
      queue.map((file) => ({
        name: file.name,
        state: "waiting",
      }))
    );

    const updateProgress = (
      index: number,
      update: Partial<UploadProgress>
    ) => {
      setProgress((current) =>
        current.map((item, itemIndex) =>
          itemIndex === index
            ? { ...item, ...update }
            : item
        )
      );
    };

    const failedFiles: File[] = [];
    let addedCount = 0;

    await runWithConcurrency(
      queue,
      UPLOAD_CONCURRENCY,
      async (file, index) => {
        try {
          updateProgress(index, { state: "preparing" });

          // Photos: metadata removed and size reduced in the browser.
          const prepared =
            await prepareUploadFile(file);

          updateProgress(index, { state: "uploading" });

          const { path } =
            await uploadFileWithSignedUrl({
              prepareUrl: `/api/admin/orders/${orderId}/source-documents/upload-url`,
              bucket: "order-source-files",
              file: prepared,
            });

          updateProgress(index, { state: "saving" });

          await postJson(
            `/api/admin/orders/${orderId}/source-documents/complete`,
            {
              path,
              originalFilename: prepared.name,
            }
          );

          addedCount += 1;
          updateProgress(index, { state: "done" });
        } catch (error) {
          failedFiles.push(file);
          updateProgress(index, {
            state: "error",
            error:
              error instanceof Error
                ? error.message
                : "Upload failed.",
          });
        }
      }
    );

    // Keep only failed files selected so they can be retried.
    setFiles(failedFiles);

    if (
      failedFiles.length === 0 &&
      fileInputRef.current
    ) {
      fileInputRef.current.value = "";
    }

    if (addedCount > 0) {
      setMessage(
        `${addedCount} file${addedCount === 1 ? "" : "s"} added. Regenerate the certified bundle before delivery.`
      );
    }

    if (failedFiles.length > 0) {
      setErrorMessage(
        `${failedFiles.length} file${failedFiles.length === 1 ? "" : "s"} could not be added. Press the button again to retry only the failed files.`
      );
    }

    setUploading(false);
    router.refresh();
  }

  async function deleteDocument(
    document: SourceDocument
  ) {
    const confirmed =
      window.confirm(
        `Delete "${document.original_filename}"? If a certified bundle already exists, it will need to be generated again.`
      );

    if (!confirmed) {
      return;
    }

    setDeletingDocumentId(
      document.id
    );

    setMessage("");
    setErrorMessage("");

    try {
      const response =
        await fetch(
          `/api/admin/orders/${orderId}/source-documents?documentId=${encodeURIComponent(
            document.id
          )}`,
          {
            method:
              "DELETE",
          }
        );

      const data =
        await response.json();

      if (
        !response.ok ||
        !data.ok
      ) {
        throw new Error(
          data.message ||
            "Unable to delete the source document."
        );
      }

      setMessage(
        "Source document deleted successfully. Regenerate the certified bundle before delivery."
      );

      router.refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to delete the source document."
      );
    } finally {
      setDeletingDocumentId(
        null
      );
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-[#dce6df] bg-white p-6 shadow-sm">
      <h2 className="text-xl font-bold">
        Source Documents
      </h2>

      <p className="mt-2 text-sm leading-6 text-[#65736b]">
        Add source documents or photographs received from the client.
        Changes to source documents require the certified bundle to be
        generated again before delivery. The No. field sets the order of
        the source documents in the certified bundle.
      </p>

      <div className="mt-5 rounded-xl border border-[#dce6df] bg-[#fafcfb] p-4">
        <input
          ref={
            fileInputRef
          }
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.docx,image/*"
          disabled={uploading}
          onChange={(event) => {
            setFiles(
              Array.from(
                event.target.files ??
                  []
              )
            );
            setProgress([]);
            setMessage("");
            setErrorMessage("");
          }}
          className="block w-full rounded-xl border border-[#d7e1da] bg-white p-3"
        />

        {files.length > 0 && (
          <div className="mt-3 text-sm text-[#607067]">
            Selected:{" "}
            <strong>
              {files.length}
            </strong>{" "}
            file
            {files.length === 1
              ? ""
              : "s"}
          </div>
        )}

        <button
          type="button"
          onClick={
            uploadDocuments
          }
          disabled={
            files.length === 0 ||
            uploading
          }
          className="mt-4 rounded-xl bg-[#087f5b] px-6 py-3 font-semibold text-white disabled:opacity-50"
        >
          {uploading
            ? `Uploading ${progress.filter((item) => item.state === "done" || item.state === "error").length} of ${progress.length}...`
            : "Add Documents / Photos"}
        </button>

        <p className="mt-3 text-xs leading-5 text-[#65736b]">
          Photo location, capture time, camera and all other metadata are
          removed automatically.
        </p>

        {progress.length > 0 && (
          <ul className="mt-4 space-y-2">
            {progress.map((item, index) => (
              <li
                key={`${item.name}-${index}`}
                className="rounded-lg border border-[#e3ebe6] bg-white px-3 py-2 text-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate font-medium text-[#173025]">
                    {item.name}
                  </span>

                  <span
                    className={
                      item.state === "done"
                        ? "shrink-0 font-semibold text-[#087f5b]"
                        : item.state === "error"
                          ? "shrink-0 font-semibold text-[#a53d2d]"
                          : "shrink-0 text-[#65736b]"
                    }
                  >
                    {UPLOAD_STATE_LABELS[item.state]}
                  </span>
                </div>

                {item.error && (
                  <div className="mt-1 text-xs text-[#9a3f2f]">
                    {item.error}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 space-y-3">
        {documents.map(
          (document, index) => (
            <div
              key={
                document.id
              }
              className="flex flex-col gap-3 rounded-xl border border-[#e3ebe6] bg-[#fafcfb] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-4">
              <DocumentOrderInput
                documentId={document.id}
                sortOrder={document.sort_order}
                position={index + 1}
              />

              <div>
                <div className="font-semibold">
                  {
                    document.original_filename
                  }
                </div>

                <div className="mt-1 text-xs text-[#69766f]">
                  {
                    document.mime_type
                  }{" "}
                  ·{" "}
                  {(
                    Number(
                      document.file_size
                    ) /
                    1024 /
                    1024
                  ).toFixed(
                    2
                  )}{" "}
                  MB
                </div>

                <div className="mt-1 text-xs font-medium text-[#65736b]">
                  {readableStatus(
                    document.status
                  )}
                </div>
              </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={`/api/admin/documents/${document.id}/view`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white"
                >
                  View
                </a>

                <button
                  type="button"
                  onClick={() =>
                    deleteDocument(
                      document
                    )
                  }
                  disabled={
                    deletingDocumentId ===
                    document.id
                  }
                  className="rounded-lg border border-[#d7a59c] px-4 py-2 text-sm font-semibold text-[#a53d2d] disabled:opacity-50"
                >
                  {deletingDocumentId ===
                  document.id
                    ? "Deleting..."
                    : "Delete"}
                </button>
              </div>
            </div>
          )
        )}

        {documents.length === 0 && (
          <div className="text-sm text-[#69766f]">
            No source documents found.
          </div>
        )}
      </div>

      {message && (
        <div className="mt-4 rounded-xl bg-[#eaf8f0] px-4 py-3 text-sm font-medium text-[#087f5b]">
          {message}
        </div>
      )}

      {errorMessage && (
        <div className="mt-4 rounded-xl bg-[#fff0ed] px-4 py-3 text-sm text-[#9a3f2f]">
          {errorMessage}
        </div>
      )}
    </section>
  );
}
