import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/*
  Sets the manual position of a document inside the
  certified bundle. An empty value clears the position.
*/
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await requireAdmin();

  const { id } = await context.params;

  let body: { sortOrder?: unknown };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Invalid request body." },
      { status: 400 }
    );
  }

  const rawValue = body.sortOrder;

  let sortOrder: number | null = null;

  if (rawValue !== null && rawValue !== undefined && rawValue !== "") {
    const parsed = Number(rawValue);

    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 999) {
      return NextResponse.json(
        {
          ok: false,
          message: "The order number must be a whole number from 1 to 999.",
        },
        { status: 400 }
      );
    }

    sortOrder = parsed;
  }

  const { data, error } = await supabaseAdmin
    .from("documents")
    .update({ sort_order: sortOrder })
    .eq("id", id)
    .select("id, sort_order")
    .maybeSingle();

  if (error || !data) {
    console.error("Document order update failed:", error);

    return NextResponse.json(
      {
        ok: false,
        message:
          "Unable to save the order number. Make sure the documents.sort_order column has been added in Supabase.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, document: data });
}
