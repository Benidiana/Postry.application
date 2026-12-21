import { lookupKey, normalizePlanKey } from "./plans";

export const PLAN_INTENT_KEY = "postry.plan-intent";
export const INTERVAL_INTENT_KEY = "postry.interval-intent";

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
