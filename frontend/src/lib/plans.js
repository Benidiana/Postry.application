/** Keep in sync with backend/plans.py — same limits, prices, and features.
 * Features are product benefits. Hard numbers render via compare-row helpers.
 */

export const PLANS = [
  {
    key: "free",
    name: "Free",
    tagline: "For trying Postry on one brand",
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
    monthly: 24,
    yearly: 16,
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
      "Connect your own Google AI key when you outgrow the meter",
    ],
  },
  {
    key: "studio",
    name: "Studio",
    tagline: "For teams and agencies",
    monthly: 69,
    yearly: 48,
    ai_limit: null,
    image_limit: 200,
    seats: null,
    workspaces: null,
    byo_ai: true,
    ai: "Unlimited AI requests",
    images: "200 hosted images / month",
    seats_label: "Unlimited seats",
    workspaces_label: "Unlimited workspaces",
    popular: false,
    features: [
      "Everything in Creator",
      "Unlimited hosted AI requests",
      "Unlimited seats & workspaces",
      "Owner, editor & viewer roles + audit log",
      "BYO Google AI key when you want usage on your Google bill",
    ],
  },
];

export const lookupKey = (plan, yearly) => `${plan}_${yearly ? "yearly" : "monthly"}`;

export const planByKey = (key) => PLANS.find((p) => p.key === key) || PLANS[0];

/** Prefer live catalog from /billing when present so UI matches enforced limits. */
export const resolvePlans = (billing) => (billing?.catalog?.length ? billing.catalog : PLANS);

const qty = (n) => (n == null ? "Unlimited" : Number(n).toLocaleString("en-US"));

/**
 * Postel-style comparison rows: label left, value right.
 * Em dash = not included; check = included.
 */
export function planCompareRows(p) {
  const img = p.image_limit;
  return [
    { label: "Workspaces", value: qty(p.workspaces) },
    {
      label: "AI requests a month",
      value: qty(p.ai_limit),
      emphasize: p.ai_limit == null,
    },
    {
      label: "Hosted images a month",
      value: img === 0 ? "—" : qty(img),
      muted: img === 0,
    },
    { label: "Team seats", value: qty(p.seats) },
    {
      label: "Bring your own Google AI key",
      value: p.byo_ai ? "✓" : "—",
      muted: !p.byo_ai,
      check: !!p.byo_ai,
    },
  ];
}

/** @deprecated alias — Billing still imports planLimitRows in places */
export function planLimitRows(p) {
  return planCompareRows(p).map((row) => ({
    label: row.label,
    value: row.value,
    muted: row.muted,
  }));
}

export function yearlySavings(p) {
  if (!p.monthly) return 0;
  return (p.monthly - p.yearly) * 12;
}

/** Postel-style dual billing line under the price. */
export function billingAside(p, yearly) {
  if (!p.monthly) return "Free forever · no card";
  if (yearly) return `Billed yearly · $${p.yearly}/mo ($${p.yearly * 12}/yr)`;
  return `Billed monthly or $${p.yearly} a month billed yearly`;
}
