import { supabaseAdmin } from "@/lib/supabase/admin";

/*
  After source documents change, an existing certified bundle no longer
  matches the order. The bundle is removed and the certificate goes back
  to "approved" so it must be generated again before delivery.
*/
export async function invalidateCertifiedBundle(orderId: string) {
  const { data: certificate, error: certificateError } = await supabaseAdmin
    .from("certificates")
    .select("id, status, bundle_storage_path")
    .eq("order_id", orderId)
    .maybeSingle();

  if (
    certificateError ||
    !certificate ||
    !certificate.bundle_storage_path
  ) {
    return;
  }

  const oldBundlePath = certificate.bundle_storage_path;

  const { error: updateError } = await supabaseAdmin
    .from("certificates")
    .update({
      status: "approved",
      bundle_storage_path: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", certificate.id);

  if (updateError) {
    throw new Error("Unable to invalidate the existing certified bundle.");
  }

  const { error: storageError } = await supabaseAdmin.storage
    .from("certified-bundles")
    .remove([oldBundlePath]);

  if (storageError) {
    console.error("Old certified bundle removal failed:", storageError);
  }
}
