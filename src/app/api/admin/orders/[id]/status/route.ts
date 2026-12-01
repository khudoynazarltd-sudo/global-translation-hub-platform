import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createOrderAccessToken } from "@/lib/orders/access-token";
import { sendTranslationReadyEmail } from "@/lib/email/send-translation-ready";
import { getPublicAppUrl } from "@/lib/public-app-url";

const ALLOWED_STATUSES = new Set([
  "awaiting_processing",
  "assigned",
  "in_translation",
  "quality_check",
  "certification",
  "ready",
  "delivered",
  "cancelled",
  "refunded",
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user } = await requireAdmin();
  const { id } = await context.params;

  const body = await request.json();
  const newStatus = String(body.status ?? "").trim();

  if (!ALLOWED_STATUSES.has(newStatus)) {
    return NextResponse.json(
      { ok: false, message: "Invalid order status." },
      { status: 400 }
    );
  }

  const { data: order, error: orderError } = await supabaseAdmin
    .from("orders")
    .select(`
      id,
      status,
      order_reference,
      enquiry_id
    `)
    .eq("id", id)
    .maybeSingle();


  if (orderError || !order) {
    return NextResponse.json(
      { ok: false, message: "Order not found." },
      { status: 404 }
    );
  }

  if (order.status === newStatus) {
    return NextResponse.json({
      ok: true,
      status: newStatus,
    });
  }

  if (newStatus === "ready") {
    const { data: certificate, error: certificateError } = await supabaseAdmin
      .from("certificates")
      .select("status,bundle_storage_path")
      .eq("order_id", order.id)
      .maybeSingle();

    if (certificateError) {
      console.error("Unable to verify the certified bundle before delivery:", certificateError);
      return NextResponse.json(
        { ok: false, message: "Unable to verify the final files." },
        { status: 500 }
      );
    }

    if (certificate?.status !== "issued" || !certificate.bundle_storage_path) {
      return NextResponse.json(
        { ok: false, message: "Generate the certified PDF bundle before setting the order to Ready." },
        { status: 400 }
      );
    }
  }

  const { error: updateError } = await supabaseAdmin
    .from("orders")
    .update({
      status: newStatus,
    })
    .eq("id", id);

  if (updateError) {
    return NextResponse.json(
      { ok: false, message: "Unable to update order status." },
      { status: 500 }
    );
  }

  await supabaseAdmin
    .from("order_status_history")
    .insert({
      order_id: id,
      previous_status: order.status,
      new_status: newStatus,
      changed_by: user.id,
      notes: "Status updated through the administration panel.",
    });

  let deliveryEmailSent = false;

  if (newStatus === "ready") {
    try {
      const { data: enquiryDetails, error: enquiryError } =
        await supabaseAdmin
          .from("enquiries")
          .select(`
            full_name,
            email
          `)
          .eq("id", order.enquiry_id)
          .maybeSingle();

      if (enquiryError) {
        console.error(
          "Unable to load client details for ready email:",
          enquiryError
        );
      }

      if (enquiryDetails?.email) {
        const clientAccessToken =
          await createOrderAccessToken(order.id);

        const orderUrl =
          `${getPublicAppUrl()}/order?token=${encodeURIComponent(
            clientAccessToken
          )}`;

        await sendTranslationReadyEmail({
          to: enquiryDetails.email,

          clientName:
            enquiryDetails.full_name ||
            "Client",

          orderReference:
            order.order_reference,

          orderUrl,
        });

        deliveryEmailSent = true;
      }
    } catch (error) {
      /*
        Email failure must never roll back or invalidate
        the legitimate order status change.
      */
      console.error(
        "Translation ready email failed:",
        error
      );
    }
  }

  return NextResponse.json({
    ok: true,
    status: newStatus,
    ...(newStatus === "ready" ? { deliveryEmailSent } : {}),
  });
}