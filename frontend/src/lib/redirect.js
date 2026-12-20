const HOSTS = ["stripe.com", "twitter.com", "x.com", "linkedin.com", "facebook.com", "instagram.com", "threads.net", "tiktok.com", "google.com", "accounts.google.com"];

export function allowedRedirect(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return "";
    const host = parsed.hostname.toLowerCase();
    const known = HOSTS.some((name) => host === name || host.endsWith(`.${name}`));
    const mastodon = parsed.pathname === "/oauth/authorize";
    return known || mastodon ? parsed.toString() : "";
  } catch {
    return "";
  }
}
