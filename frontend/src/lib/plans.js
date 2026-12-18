/** Keep in sync with backend/plans.py — Starter / Pro / Team. */

export const PLANS = [
  {
    key: "starter",
    name: "Starter",
    tagline: "Solo creators",
    monthly: 18,
    yearly: 14,
    ai_limit: 300,
    image_limit: 0,
    seats: 1,
    workspaces: 1,
    posts: 30,
    for_you_drafts: 0,
    byo_ai: false,
    copilot: false,
    handover: false,
    assist_accounts: 1,
    assist_turns: 20,
    freemium: false,
    trial: { days: 10, amount_cents: 100, label: "$1 for 10 days" },
    ai: "300 AI requests / month",
    images: "No hosted image generation",
    seats_label: "1 seat",
    workspaces_label: "1 workspace",
    popular: false,
    features: [
      "AI Writer, Ask Postry, Brand Voice",
      "Weekly drafts, Repurpose, Viral Library",
      "Calendar, Queue & Publishing Studio",
      "Public replies & Community",
      "20 Assist turns a month on 1 account. You approve every post.",
    ],
  },
  {
    key: "pro",
    name: "Pro",
    tagline: "Daily posters",
    monthly: 49,
    yearly: 39,
    ai_limit: 1000,
    image_limit: 40,
    seats: 3,
    workspaces: 1,
    posts: 100,
    for_you_drafts: 60,
    byo_ai: true,
    copilot: false,
    handover: false,
    assist_accounts: 1,
    assist_turns: 200,
    freemium: false,
    trial: { days: 10, amount_cents: 100, label: "$1 for 10 days" },
    ai: "1,000 AI requests / month",
    images: "40 hosted images / month",
    seats_label: "3 seats",
    workspaces_label: "1 workspace",
    popular: true,
    features: [
      "Everything in Starter",
      "Hosted image generation, 40 a month",
      "Connect your own Google AI key",
      "200 Assist turns a month on 1 account. You approve every post.",
    ],
  },
  {
    key: "team",
    name: "Team",
    tagline: "Growing teams",
    monthly: 99,
    yearly: 79,
    ai_limit: null,
    image_limit: 100,
    seats: null,
    workspaces: 1,
    posts: null,
    for_you_drafts: 200,
    byo_ai: true,
    copilot: false,
    handover: false,
    assist_accounts: null,
    assist_turns: 500,
    freemium: false,
    trial: null,
    ai: "Unlimited AI requests",
    images: "100 hosted images / month",
    seats_label: "Unlimited seats",
    workspaces_label: "1 workspace",
    popular: false,
    features: [
      "Everything in Pro",
      "Unlimited seats: owner, editor and viewer",
      "One brand voice shared by the team",
      "500 Assist turns a month on every account. You still approve.",
    ],
  },
];

const ALIASES = { free: "starter", creator: "pro", studio: "team", agency: "team" };

export const lookupKey = (plan, yearly) => `${normalizePlanKey(plan)}_${yearly ? "yearly" : "monthly"}`;

export const normalizePlanKey = (key) => {
  const k = ALIASES[(key || "starter").toLowerCase()] || (key || "starter").toLowerCase();
  return PLANS.some((p) => p.key === k) ? k : "starter";
};

export const planByKey = (key) => PLANS.find((p) => p.key === normalizePlanKey(key)) || PLANS[0];

export const isFreemium = (key) => !!planByKey(key).freemium;

export const isPaidPlan = (key) => !!planByKey(key).monthly;

/** Prefer live catalog from /billing when present so UI matches enforced limits. */
export const resolvePlans = (billing) => {
  const keys = new Set(PLANS.map((p) => p.key));
  const live = (billing?.catalog || []).filter((p) => keys.has(p.key));
  return live.length ? live : PLANS;
};

const qty = (n, { upTo } = {}) => {
  if (n == null) return "Unlimited";
  if (n === 0) return "–";
  if (upTo && n >= 30) return `Up to ${n}`;
  return Number(n).toLocaleString("en-US");
};

/** Limit rows for pricing cards. Only caps the server actually enforces. */
export function planCompareRows(p) {
  return [
    {
      label: "Brands",
      value: qty(p.workspaces, { upTo: true }),
      unlimited: p.workspaces == null,
    },
    {
      label: "AI credits",
      value: qty(p.ai_limit),
      unlimited: p.ai_limit == null,
    },
    {
      label: "Seats",
      value: qty(p.seats),
      unlimited: p.seats == null,
    },
    {
      label: "Own AI key",
      value: p.byo_ai ? "check" : "–",
      muted: !p.byo_ai,
      check: !!p.byo_ai,
    },
    {
      label: "Account assistant",
      value: p.assist_turns == null ? "Unlimited Assist" : `${Number(p.assist_turns).toLocaleString("en-US")} Assist`,
      unlimited: p.assist_turns == null,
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

/** One-line billing note for Monthly view only. */
export function billingAside(p, yearly) {
  if (yearly) return "";
  return `or $${p.yearly}/mo yearly`;
}

export function planCtaLabel(p, { trialEligible = true } = {}) {
  if (p.key === "team") return "Get Team Plan";
  if (p.trial && trialEligible) return "Start for $1";
  return `Choose ${p.name}`;
}
