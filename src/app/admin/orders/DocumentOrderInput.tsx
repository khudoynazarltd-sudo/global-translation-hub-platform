"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/*
  Small number field shown next to each document.
  The value defines the document's position in the
  certified bundle. Saved on blur or Enter.
*/
export default function DocumentOrderInput({
  documentId,
  sortOrder,
  position,
}: {
  documentId: string;
  sortOrder: number | null | undefined;
  position: number;
}) {
  const router = useRouter();

  const initialValue =
    typeof sortOrder === "number" ? String(sortOrder) : "";

  const [value, setValue] = useState(initialValue);
  const [savedValue, setSavedValue] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function save() {
    const trimmed = value.trim();

    if (trimmed === savedValue) {
      return;
    }

    setSaving(true);
    setErrorMessage("");

    try {
      const response = await fetch(
        `/api/admin/documents/${documentId}/order`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sortOrder: trimmed === "" ? null : Number(trimmed),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.message || "Unable to save the order number.");
      }

      setSavedValue(trimmed);
      router.refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to save the order number."
      );
      setValue(savedValue);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-start">
      <label className="flex items-center gap-2 text-xs font-semibold text-[#65736b]">
        No.
        <input
          type="number"
          min={1}
          max={999}
          step={1}
          value={value}
          placeholder={String(position)}
          disabled={saving}
          onChange={(event) => setValue(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
          title="Position in the certified bundle"
          className="w-16 rounded-lg border border-[#d7e1da] bg-white px-2 py-1.5 text-center text-sm font-semibold text-[#102B20] disabled:opacity-50"
        />
      </label>

      {errorMessage && (
        <div className="mt-1 max-w-[220px] text-xs text-[#9a3f2f]">
          {errorMessage}
        </div>
      )}
    </div>
  );
}
