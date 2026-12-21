import { billingNeedsCheckout, startTrialPath } from "./checkoutIntent";

export const ONBOARDING_PATH = "/onboarding";
// Saved ticks are collected on /onboarding and reviewed only in Workspace settings.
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

export const ONBOARDING_INTERESTS = [
  { id: "tech_ai", label: "Tech & AI" },
  { id: "business_startups", label: "Business & Startups" },
  { id: "marketing_growth", label: "Marketing & Growth" },
  { id: "finance_investing", label: "Finance & Investing" },
  { id: "lifestyle_wellness", label: "Lifestyle & Wellness" },
  { id: "education", label: "Education" },
  { id: "entertainment_culture", label: "Entertainment & Culture" },
  { id: "ecommerce_products", label: "E-commerce & Products" },
  { id: "travel_food", label: "Travel & Food" },
  { id: "news_commentary", label: "News & Commentary" },
  { id: "design_creativity", label: "Design & Creativity" },
  { id: "fitness_sports", label: "Fitness & Sports" },
];

export const ONBOARDING_PLATFORMS = [
  { id: "x", label: "X" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "threads", label: "Threads" },
  { id: "facebook", label: "Facebook" },
  { id: "youtube", label: "YouTube" },
  { id: "tiktok", label: "TikTok" },
  { id: "bluesky", label: "Bluesky" },
  { id: "instagram", label: "Instagram" },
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
  { id: "daily", label: "Daily" },
  { id: "few_times_week", label: "A few times a week" },
  { id: "weekly", label: "Weekly" },
  { id: "flexible", label: "Flexible" },
];

export const ONBOARDING_TONES = [
  { id: "professional", label: "Professional" },
  { id: "warm", label: "Warm" },
  { id: "witty", label: "Witty" },
  { id: "bold", label: "Bold" },
  { id: "educational", label: "Educational" },
  { id: "conversational", label: "Conversational" },
];

export const EMPTY_ONBOARDING = {
  role: "",
  interests: [],
  platforms: [],
  goals: [],
  cadence: "",
  tone: "",
};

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
  if (billingNeedsCheckout(billing)) return startTrialPath(plan, interval);
  if (billingNeedsOnboarding(billing)) return ONBOARDING_PATH;
  return "/home";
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
