/** Keep in sync with backend/plans.py — same limits, prices, and features. */

export const PLANS = [
  {
    key: "free",
    name: "Free",
    tagline: "Find your voice",
    monthly: 0,
    yearly: 0,
    ai_limit: 50,
    seats: 1,
    workspaces: 1,
    ai: "50 AI requests / month",
    seats_label: "1 seat",
    workspaces_label: "1 workspace",
    popular: false,
    features: [
      "AI Writer, Ask Postry, Brand Voice",
      "Gemini tools: search, code, vision & images*",
      "Calendar, Queue & Publishing Studio",
      "Unified Inbox, Community & Viral Library",
      "50 AI requests / month · 1 seat · 1 workspace",
    ],
  },
  {
    key: "creator",
    name: "Creator",
    tagline: "For people who post every week",
    monthly: 29,
    yearly: 20,
    ai_limit: 1500,
    seats: 3,
    workspaces: 3,
    ai: "1,500 AI requests / month",
    seats_label: "3 seats",
    workspaces_label: "3 workspaces",
    popular: true,
    features: [
      "Everything in Free",
      "1,500 AI requests / month (30× Free)",
      "3 seats for you, a teammate or ghostwriter",
      "Up to 3 workspaces (one per brand)",
      "Repurpose, weekly drafts & voice analysis at scale",
    ],
  },
  {
    key: "studio",
    name: "Studio",
    tagline: "For teams and agencies",
    monthly: 79,
    yearly: 55,
    ai_limit: null,
    seats: null,
    workspaces: null,
    ai: "Unlimited AI requests",
    seats_label: "Unlimited seats",
    workspaces_label: "Unlimited workspaces",
    popular: false,
    features: [
      "Everything in Creator",
      "Unlimited AI requests — no meter to watch",
      "Unlimited seats for teammates & reviewers",
      "Unlimited workspaces, switch brands in a click",
      "Owner, editor & viewer roles + audit log",
    ],
  },
];

export const lookupKey = (plan, yearly) => `${plan}_${yearly ? "yearly" : "monthly"}`;

export const planByKey = (key) => PLANS.find((p) => p.key === key) || PLANS[0];

/** Prefer live catalog from /billing when present so UI matches enforced limits. */
export const resolvePlans = (billing) => (billing?.catalog?.length ? billing.catalog : PLANS);
