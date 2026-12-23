import { lookupKey, normalizePlanKey } from "./plans";

export const PLAN_INTENT_KEY = "postry.plan-intent";
export const INTERVAL_INTENT_KEY = "postry.interval-intent";
export const SELECT_PLAN_PATH = "/select-plan";
export const SIGN_IN_PATH = "/sign-in";

function toParams(search) {
  if (search instanceof URLSearchParams) return search;
  return new URLSearchParams(search || "");
}

/** A plan CTA is explicit only when the URL carries plan, interval, and checkout=1. */
export function hasExplicitCheckoutIntent(search) {
  const params = toParams(search);
  return Boolean(params.get("plan") && params.get("interval") && params.get("checkout") === "1");
}

/** Clerk's identifier-first form uses this when the email has no account. */
export function isMissingClerkAccount(text) {
  return /couldn['’]t find your account|could not find your account|couldn't find your account|no account found|form_identifier_not_found/i.test(String(text || ""));
}

/** Signed-out plan picking continues into the normal new-user sign-up + checkout path. */
export function guestCheckoutSignupPath(plan, interval) {
  const key = normalizePlanKey(plan || "starter");
  const cycle = normalizeInterval(interval);
  const q = new URLSearchParams({ plan: key, interval: cycle, checkout: "1" });
  return `/sign-up?${q.toString()}`;
}

/** Login links stay on the sign-in page. An in-progress plan CTA keeps its query. */
export function loginHref(search) {
  const params = toParams(search);
  const next = new URLSearchParams();
  if (hasExplicitCheckoutIntent(params)) {
    ["plan", "interval", "checkout"].forEach((key) => {
      const value = params.get(key);
      if (value) next.set(key, value);
    });
  }
  const redirect = params.get("redirect_url");
  if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) next.set("redirect_url", redirect);
  const q = next.toString();
  return q ? `${SIGN_IN_PATH}?${q}` : SIGN_IN_PATH;
}

/** Plan CTAs keep the chosen plan. A plain sign-up link uses the Starter $1 trial. */
export function signUpHref(search) {
  const params = toParams(search);
  if (hasExplicitCheckoutIntent(params)) return `/sign-up${authQuery(params)}`;
  return "/sign-up?plan=starter&interval=monthly&checkout=1";
}

/**
 * Where auth should send the browser after sign-in or sign-up.
 * An explicit plan CTA opens checkout. Anything else waits for billing
 * (unpaid accounts are then sent to Select a plan).
 */
export function authRedirectTarget(search) {
  const params = toParams(search);
  if (hasExplicitCheckoutIntent(params)) return startTrialPath(params.get("plan"), params.get("interval"));
  const redirect = params.get("redirect_url");
  if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) return redirect;
  return "/home";
}

export function normalizeInterval(value) {
  const v = String(value || "").toLowerCase();
  if (v === "year" || v === "yearly" || v === "annual") return "yearly";
  return "monthly";
}

export function saveCheckoutIntent(plan, interval) {
  const key = normalizePlanKey(plan || "starter");
  const cycle = normalizeInterval(interval);
  try {
    localStorage.setItem(PLAN_INTENT_KEY, key);
    localStorage.setItem(INTERVAL_INTENT_KEY, cycle);
  } catch {
    /* private mode */
  }
  return { plan: key, interval: cycle };
}

export function readCheckoutIntent() {
  try {
    const plan = localStorage.getItem(PLAN_INTENT_KEY);
    const interval = localStorage.getItem(INTERVAL_INTENT_KEY);
    return {
      plan: plan ? normalizePlanKey(plan) : "",
      interval: interval ? normalizeInterval(interval) : "",
    };
  } catch {
    return { plan: "", interval: "" };
  }
}

export function clearCheckoutIntent() {
  try {
    localStorage.removeItem(PLAN_INTENT_KEY);
    localStorage.removeItem(INTERVAL_INTENT_KEY);
  } catch {
    /* private mode */
  }
}

export function intentFromSearch(search) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search || "");
  const stored = readCheckoutIntent();
  const plan = params.get("plan") || stored.plan || "starter";
  const interval = params.get("interval") || stored.interval || "monthly";
  return { plan: normalizePlanKey(plan), interval: normalizeInterval(interval) };
}

export function persistIntentFromSearch(search) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search || "");
  if (!params.get("plan") && !params.get("interval") && params.get("checkout") !== "1") {
    return readCheckoutIntent();
  }
  return saveCheckoutIntent(params.get("plan") || "starter", params.get("interval") || readCheckoutIntent().interval || "monthly");
}

export function startTrialPath(plan, interval) {
  const stored = readCheckoutIntent();
  const intent = {
    plan: normalizePlanKey(plan || stored.plan || "starter"),
    interval: normalizeInterval(interval || stored.interval || "monthly"),
  };
  const q = new URLSearchParams({ plan: intent.plan, interval: intent.interval, checkout: "1" });
  return `/start-trial?${q.toString()}`;
}

export function checkoutLookupKey(plan, interval) {
  return lookupKey(plan || "starter", normalizeInterval(interval) === "yearly");
}

export function billingNeedsCheckout(billing) {
  if (!billing) return false;
  if (billing.is_admin) return false;
  if (typeof billing.needs_checkout === "boolean") return billing.needs_checkout;
  return !billing.has_subscription;
}

export function authQuery(search) {
  const params = search instanceof URLSearchParams ? new URLSearchParams(search) : new URLSearchParams(search || "");
  const next = new URLSearchParams();
  ["plan", "interval", "checkout", "redirect_url"].forEach((key) => {
    const value = params.get(key);
    if (value) next.set(key, value);
  });
  const q = next.toString();
  return q ? `?${q}` : "";
}
