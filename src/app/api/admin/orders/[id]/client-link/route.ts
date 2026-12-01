import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createOrderAccessToken } from "@/lib/orders/access-token";
import { getPublicAppUrl } from "@/lib/public-app-url";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await requireAdmin();

  const { id: orderId } = await context.params;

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

  const token = await createOrderAccessToken(order.id);

  const url = `${getPublicAppUrl()}/order?token=${encodeURIComponent(token)}`;

  return NextResponse.json({
    ok: true,
    orderReference: order.order_reference,
    url,
  });
}