/** Keep in sync with backend/plans.py — same limits, prices, and features.
 * Features are product benefits. Hard numbers render via limit helpers below.
 */

export const PLANS = [
  {
    key: "free",
    name: "Free",
    tagline: "Find your voice",
    monthly: 0,
    yearly: 0,
    ai_limit: 50,
    image_limit: 0,
    seats: 1,
    workspaces: 1,
    byo_ai: false,
    ai: "50 AI requests / month",
    images: "No hosted image generation",
    seats_label: "1 seat",
    workspaces_label: "1 workspace",
    popular: false,
    features: [
      "AI Writer, Ask Postry, Brand Voice",
      "Gemini chat, search & code",
      "Calendar, Queue & Publishing Studio",
      "Unified Inbox, Community & Viral Library",
    ],
  },
  {
    key: "creator",
    name: "Creator",
    tagline: "For people who post every week",
    monthly: 29,
    yearly: 20,
    ai_limit: 1500,
    image_limit: 40,
    seats: 3,
    workspaces: 3,
    byo_ai: true,
    ai: "1,500 AI requests / month",
    images: "40 hosted images / month",
    seats_label: "3 seats",
    workspaces_label: "3 workspaces",
    popular: true,
    features: [
      "Everything in Free",
      "Hosted image generation included",
      "Repurpose, weekly drafts & voice analysis",
      "Optional: connect your own Google AI key",
      "3 seats for you, a teammate or ghostwriter",
    ],
  },
  {
    key: "studio",
    name: "Studio",
    tagline: "For teams and agencies",
    monthly: 79,
    yearly: 55,
    ai_limit: 25000,
    image_limit: 200,
    seats: null,
    workspaces: null,
    byo_ai: true,
    ai: "25,000 AI requests / month",
    images: "200 hosted images / month",
    seats_label: "Unlimited seats",
    workspaces_label: "Unlimited workspaces",
    popular: false,
    features: [
      "Everything in Creator",
      "Unlimited seats & workspaces",
      "Owner, editor & viewer roles + audit log",
      "Higher hosted AI & image caps for teams",
      "BYO Google AI key for uncapped usage on your bill",
    ],
  },
];

export const lookupKey = (plan, yearly) => `${plan}_${yearly ? "yearly" : "monthly"}`;

export const planByKey = (key) => PLANS.find((p) => p.key === key) || PLANS[0];

/** Prefer live catalog from /billing when present so UI matches enforced limits. */
export const resolvePlans = (billing) => (billing?.catalog?.length ? billing.catalog : PLANS);

const qty = (n) => (n == null ? "Unlimited" : Number(n).toLocaleString("en-US"));

/** Compact values for the 2×2 limit grid on pricing cards. */
export function planLimitRows(p) {
  const img = p.image_limit;
  return [
    { label: "AI / month", value: qty(p.ai_limit) },
    {
      label: "Images / month",
      value: img === 0 ? "Not included" : qty(img),
      muted: img === 0,
    },
    { label: "Seats", value: qty(p.seats) },
    { label: "Workspaces", value: qty(p.workspaces) },
  ];
}

export function yearlySavings(p) {
  if (!p.monthly) return 0;
  return (p.monthly - p.yearly) * 12;
}
