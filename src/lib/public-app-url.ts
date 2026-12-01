export function getPublicAppUrl() {
  const configuredUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");

  if (!configuredUrl.trim()) {
    throw new Error("NEXT_PUBLIC_APP_URL or NEXT_PUBLIC_SITE_URL must be configured in production.");
  }

  let url: URL;
  try {
    url = new URL(configuredUrl.trim());
  } catch {
    throw new Error("The public application URL is invalid.");
  }

  if (!["https:", "http:"].includes(url.protocol)) {
    throw new Error("The public application URL must use HTTP or HTTPS.");
  }

  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("The public application URL must use HTTPS in production.");
  }

  return url.toString().replace(/\/+$/, "");
}
