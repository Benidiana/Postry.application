/** Keep in sync with backend/plans.py — Postel-shaped Starter/Pro/Team/Agency. */

export const PLANS = [
  {
    key: "starter",
    name: "Starter",
    tagline: "For solo creators and founders",
    monthly: 18,
    yearly: 9,
    ai_limit: 300,
    image_limit: 0,
    seats: 1,
    workspaces: 1,
    byo_ai: false,
    freemium: false,
    trial: { days: 10, amount_cents: 100, label: "$1 for 10 days" },
    ai: "300 AI requests / month",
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
    key: "pro",
    name: "Pro",
    tagline: "For people who post every day",
    monthly: 49,
    yearly: 29,
    ai_limit: 1000,
    image_limit: 40,
    seats: 3,
    workspaces: 1,
    byo_ai: true,
    freemium: false,
    trial: { days: 10, amount_cents: 100, label: "$1 for 10 days" },
    ai: "1,000 AI requests / month",
    images: "40 hosted images / month",
    seats_label: "3 seats",
    workspaces_label: "1 workspace",
    popular: true,
    features: [
      "Everything in Starter",
      "Hosted image generation included",
      "Repurpose, weekly drafts & voice analysis",
      "Connect your own Google AI key",
    ],
  },
  {
    key: "team",
    name: "Team",
    tagline: "For startups and growing teams",
    monthly: 99,
    yearly: 79,
    ai_limit: null,
    image_limit: 100,
    seats: 5,
    workspaces: 1,
    byo_ai: true,
    freemium: false,
    trial: null,
    ai: "Unlimited AI requests",
    images: "100 hosted images / month",
    seats_label: "5 seats",
    workspaces_label: "1 workspace",
    popular: false,
    features: [
      "Everything in Pro",
      "Owner, editor & viewer roles + audit log",
      "Shared brand voice across the team",
      "Priority publishing queue",
    ],
  },
  {
    key: "agency",
    name: "Agency",
    tagline: "For agencies running client brands",
    monthly: 199,
    yearly: 159,
    ai_limit: null,
    image_limit: 200,
    seats: null,
    workspaces: 30,
    byo_ai: true,
    freemium: false,
    trial: null,
    ai: "Unlimited AI requests",
    images: "200 hosted images / month",
    seats_label: "Unlimited seats",
    workspaces_label: "Up to 30 workspaces",
    popular: false,
    features: [
      "Everything in Team",
      "Client brand switching in one click",
      "Agency-ready audit trail",
      "Multi-client calendar views",
    ],
  },
];

const ALIASES = { free: "starter", creator: "pro", studio: "team" };

export const lookupKey = (plan, yearly) => `${normalizePlanKey(plan)}_${yearly ? "yearly" : "monthly"}`;

export const normalizePlanKey = (key) => {
  const k = ALIASES[(key || "starter").toLowerCase()] || (key || "starter").toLowerCase();
  return PLANS.some((p) => p.key === k) ? k : "starter";
};

export const planByKey = (key) => PLANS.find((p) => p.key === normalizePlanKey(key)) || PLANS[0];

export const isFreemium = (key) => !!planByKey(key).freemium;

export const isPaidPlan = (key) => !!planByKey(key).monthly;

/** Prefer live catalog from /billing when present so UI matches enforced limits. */
export const resolvePlans = (billing) => (billing?.catalog?.length ? billing.catalog : PLANS);

const qty = (n, { upTo } = {}) => {
  if (n == null) return "Unlimited";
  if (upTo && n >= 30) return `Up to ${n}`;
  return Number(n).toLocaleString("en-US");
};

/** Consistent limit rows across every pricing card. */
export function planCompareRows(p) {
  const img = p.image_limit;
  return [
    {
      label: "Workspaces",
      value: qty(p.workspaces, { upTo: true }),
      unlimited: p.workspaces == null,
    },
    {
      label: "AI requests / month",
      value: qty(p.ai_limit),
      unlimited: p.ai_limit == null,
    },
    {
      label: "Hosted images / month",
      value: img === 0 ? "–" : qty(img),
      muted: img === 0,
      unlimited: img == null,
    },
    {
      label: "Team seats",
      value: qty(p.seats),
      unlimited: p.seats == null,
    },
    {
      label: "Bring your own Google AI key",
      value: p.byo_ai ? "check" : "–",
      muted: !p.byo_ai,
      check: !!p.byo_ai,
    },
  ];
}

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

export const TRIAL_NOTICE = "Cancel anytime. We’ll send you a reminder before the trial ends.";

export function billingAside(p, yearly, { trialEligible = true } = {}) {
  const rate = yearly ? p.yearly : p.monthly;
  if (p.trial && trialEligible) {
    return `$1 for 10 days, then $${rate}/mo`;
  }
  if (yearly) return `$${p.yearly * 12}/yr · was $${p.monthly}/mo`;
  return `or $${p.yearly}/mo billed yearly`;
}

export function planCtaLabel(p, { trialEligible = true } = {}) {
  if (p.key === "agency") return "Contact us";
  if (p.key === "team") return "Start free trial";
  if (p.trial && trialEligible) return "Start for $1";
  return `Choose ${p.name}`;
}
