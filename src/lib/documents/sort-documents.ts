/*
  Orders documents for display and for the certified bundle.

  1. Documents with a manual sort_order come first, ascending.
  2. Documents without a number follow, by upload time.
  3. Ties are broken by a natural filename comparison
     ("page 2" before "page 10").
*/

type SortableDocument = {
  sort_order?: number | null;
  created_at?: string | null;
  original_filename?: string | null;
};

const filenameCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export function sortDocuments<T extends SortableDocument>(
  documents: T[] | null | undefined
): T[] {
  return [...(documents ?? [])].sort((a, b) => {
    const aOrder =
      typeof a.sort_order === "number" ? a.sort_order : null;
    const bOrder =
      typeof b.sort_order === "number" ? b.sort_order : null;

    if (aOrder !== null && bOrder !== null && aOrder !== bOrder) {
      return aOrder - bOrder;
    }

    if (aOrder !== null && bOrder === null) {
      return -1;
    }

    if (aOrder === null && bOrder !== null) {
      return 1;
    }

    const aTime = a.created_at ? Date.parse(a.created_at) : 0;
    const bTime = b.created_at ? Date.parse(b.created_at) : 0;

    if (aTime !== bTime) {
      return aTime - bTime;
    }

    return filenameCollator.compare(
      a.original_filename ?? "",
      b.original_filename ?? ""
    );
  });
}
