import { billingNeedsCheckout, hasExplicitCheckoutIntent, SELECT_PLAN_PATH, startTrialPath } from "./checkoutIntent";

export const ONBOARDING_PATH = "/onboarding";
export { SELECT_PLAN_PATH };
export const ONBOARDING_PREFERENCE_PAGES = ["/onboarding", "/settings"];

export function showsSavedOnboardingPreferences(pathname) {
  const path = String(pathname || "");
  return path === "/onboarding" || path === "/settings" || path.startsWith("/settings?");
}

export const ONBOARDING_ROLES = [
  { id: "solo_creator", label: "Solo Creator", hint: "Writing and publishing as yourself" },
  { id: "founder", label: "Founder / Startup", hint: "Building in public for a company" },
  { id: "small_business", label: "Small Business", hint: "A local or independent brand" },
  { id: "agency", label: "Agency / Social Media Manager", hint: "Posting for clients or a team" },
  { id: "educator", label: "Educator / Coach", hint: "Teaching, coaching, or courses" },
  { id: "brand", label: "Brand / E-commerce", hint: "Products, shops, and campaigns" },
  { id: "other", label: "Other", hint: "A different kind of creator" },
];

// Main fields for the free AI Feed: checked daily, trends + career plan weekly.
export const ONBOARDING_INTERESTS = [
  { id: "tech_ai", label: "AI" },
  { id: "automobile", label: "Automobile Industry" },
  { id: "medicine", label: "Medicine" },
  { id: "business_startups", label: "Business & Startups" },
  { id: "marketing_growth", label: "Marketing & Growth" },
  { id: "finance_investing", label: "Finance & Investing" },
  { id: "education", label: "Education" },
  { id: "design_creativity", label: "Design & Creativity" },
  { id: "ecommerce_products", label: "E-commerce & Products" },
  { id: "engineering", label: "Engineering" },
  { id: "energy_climate", label: "Energy & Climate" },
  { id: "science", label: "Science & Space" },
  { id: "real_estate", label: "Real Estate" },
  { id: "law_policy", label: "Law & Policy" },
  { id: "agriculture", label: "Agriculture & Food Tech" },
  { id: "lifestyle_wellness", label: "Lifestyle & Wellness" },
  { id: "entertainment_culture", label: "Entertainment & Culture" },
  { id: "travel_food", label: "Travel & Food" },
  { id: "fitness_sports", label: "Fitness & Sports" },
  { id: "news_commentary", label: "News & Commentary" },
];

// Feed filters, professionally organised: five labelled groups, fixed order.
export const ONBOARDING_INTEREST_GROUPS = [
  { label: "Technology & Science", ids: ["tech_ai", "engineering", "science", "energy_climate"] },
  { label: "Business & Money", ids: ["business_startups", "marketing_growth", "finance_investing", "ecommerce_products", "real_estate"] },
  { label: "Health & Life", ids: ["medicine", "lifestyle_wellness", "fitness_sports"] },
  { label: "Industry & World", ids: ["automobile", "agriculture", "law_policy", "news_commentary"] },
  { label: "Creative & Culture", ids: ["design_creativity", "education", "entertainment_culture", "travel_food"] },
];

export const ONBOARDING_PLATFORMS = [
  { id: "x", label: "X" }, { id: "linkedin", label: "LinkedIn" },
  { id: "threads", label: "Threads" }, { id: "facebook", label: "Facebook" },
  { id: "youtube", label: "YouTube" }, { id: "tiktok", label: "TikTok (not yet available)" },
  { id: "bluesky", label: "Bluesky" }, { id: "instagram", label: "Instagram (not yet available)" },
];

export const ONBOARDING_GOALS = [
  { id: "grow_audience", label: "Grow audience" },
  { id: "stay_consistent", label: "Stay consistent" },
  { id: "automate_multi_account", label: "Automate multi-account posting" },
  { id: "repurpose_content", label: "Repurpose content across platforms" },
  { id: "drive_traffic_sales", label: "Drive traffic & sales" },
  { id: "save_time_ai", label: "Save time with AI" },
];

export const ONBOARDING_CADENCES = [
  { id: "daily", label: "Daily" }, { id: "few_times_week", label: "A few times a week" },
  { id: "weekly", label: "Weekly" }, { id: "flexible", label: "Flexible" },
];

export const ONBOARDING_TONES = [
  { id: "professional", label: "Professional" }, { id: "warm", label: "Warm" },
  { id: "witty", label: "Witty" }, { id: "bold", label: "Bold" },
  { id: "educational", label: "Educational" }, { id: "conversational", label: "Conversational" },
];

export const EMPTY_ONBOARDING = { role: "", interests: [], platforms: [], goals: [], cadence: "", tone: "" };

export function billingNeedsOnboarding(billing) {
  if (!billing) return false;
  if (billing.is_admin) return false;
  if (billingNeedsCheckout(billing)) return false;
  if (typeof billing.needs_onboarding === "boolean") return billing.needs_onboarding;
  return billing.onboarding_completed !== true;
}

export function workspaceEntryPath(billing, plan, interval) {
  if (!billing) return "/home";
  if (billing.is_admin) return "/home";
  if (billingNeedsCheckout(billing)) return plan ? startTrialPath(plan, interval) : SELECT_PLAN_PATH;
  if (billingNeedsOnboarding(billing)) return ONBOARDING_PATH;
  return "/home";
}

export function unpaidAccessRedirect(billing, { pathname = "", search = "" } = {}) {
  if (!billing || billing.is_admin) return "";
  if (String(pathname).startsWith("/payment/")) return "";
  if (billingNeedsCheckout(billing)) {
    if (pathname === SELECT_PLAN_PATH) return "";
    if (hasExplicitCheckoutIntent(search)) {
      const params = new URLSearchParams(search || "");
      return startTrialPath(params.get("plan"), params.get("interval"));
    }
    return SELECT_PLAN_PATH;
  }
  if (billingNeedsOnboarding(billing) && pathname !== ONBOARDING_PATH) return ONBOARDING_PATH;
  return "";
}

export function checkoutGateAction(billing, search) {
  if (!hasExplicitCheckoutIntent(search)) return { type: "select-plan", path: SELECT_PLAN_PATH };
  if (!billing || billing.is_admin || !billingNeedsCheckout(billing)) {
    return { type: "enter", path: workspaceEntryPath(billing) };
  }
  const params = new URLSearchParams(search || "");
  return { type: "checkout", path: startTrialPath(params.get("plan"), params.get("interval")), plan: params.get("plan"), interval: params.get("interval") };
}

export function onboardingStepReady(step, prefs) {
  const values = { ...EMPTY_ONBOARDING, ...(prefs || {}) };
  if (step === 0) return !!values.role;
  if (step === 1) return values.interests.length > 0;
  if (step === 2) return values.platforms.length > 0;
  if (step === 3) return values.goals.length > 0;
  return true;
}

export function onboardingCanComplete(prefs) {
  return [0, 1, 2, 3].every((step) => onboardingStepReady(step, prefs));
}

export function toggleValue(list, id) {
  const current = Array.isArray(list) ? list : [];
  return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
}

export function labelFor(catalog, id) {
  return (catalog || []).find((item) => item.id === id)?.label || id;
}
