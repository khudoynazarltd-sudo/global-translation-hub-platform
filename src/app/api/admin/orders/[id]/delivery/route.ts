import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/auth/require-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createOrderAccessToken } from "@/lib/orders/access-token";
import { getPublicAppUrl } from "@/lib/public-app-url";
import { sendTranslationReadyEmail } from "@/lib/email/send-translation-ready";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: {
    params: Promise<{ id: string }>;
  }
) {
  await requireAdmin();

  const { id: orderId } =
    await context.params;

  const {
    data: order,
    error: orderError,
  } = await supabaseAdmin
    .from("orders")
    .select(`
      id,
      order_reference,
      enquiry_id,
      status,
      enquiries (
        full_name,
        email
      )
    `)
    .eq(
      "id",
      orderId
    )
    .maybeSingle();

  if (
    orderError ||
    !order
  ) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Order not found.",
      },
      {
        status: 404,
      }
    );
  }

  if (order.status !== "ready") {
    return NextResponse.json(
      { ok: false, message: "The client delivery email can only be sent after the order is Ready." },
      { status: 409 }
    );
  }

  const enquiry =
    Array.isArray(
      order.enquiries
    )
      ? order.enquiries[0]
      : order.enquiries;

  if (
    !enquiry?.email
  ) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "The client does not have an email address.",
      },
      {
        status: 400,
      }
    );
  }

  const {
    data: certificate,
    error: certificateError,
  } = await supabaseAdmin
    .from("certificates")
    .select(`
      status,
      bundle_storage_path
    `)
    .eq(
      "order_id",
      order.id
    )
    .maybeSingle();

  if (
    certificateError ||
    !certificate ||
    certificate.status !==
      "issued" ||
    !certificate.bundle_storage_path
  ) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "The certified bundle must be generated before it can be sent to the client.",
      },
      {
        status: 400,
      }
    );
  }

  const token =
    await createOrderAccessToken(
      order.id
    );

  const url =
    `${getPublicAppUrl()}/order?token=${encodeURIComponent(
      token
    )}`;

  try {
    await sendTranslationReadyEmail({
      to:
        enquiry.email,

      clientName:
        enquiry.full_name ||
        "Client",

      orderReference:
        order.order_reference,

      orderUrl:
        url,
    });
  } catch (error) {
    console.error(
      "Final delivery email failed:",
      error
    );

    return NextResponse.json(
      {
        ok: false,
        message:
          "The secure link was created, but the email could not be sent.",
        url,
      },
      {
        status: 500,
      }
    );
  }

  return NextResponse.json({
    ok: true,
    message:
      "Final translation email sent successfully.",
    url,
  });
}
