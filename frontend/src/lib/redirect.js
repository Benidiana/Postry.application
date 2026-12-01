const HOSTS = ["stripe.com", "twitter.com", "x.com", "linkedin.com", "facebook.com", "threads.net", "tiktok.com", "google.com", "accounts.google.com"];

export function allowedRedirect(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return "";
    const host = parsed.hostname.toLowerCase();
    const ok = HOSTS.some((name) => host === name || host.endsWith(`.${name}`));
    return ok ? parsed.toString() : "";
  } catch {
    return "";
  }
}
