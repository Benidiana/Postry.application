export const PLANS = [
  { key: "free", name: "Free", tagline: "Find your voice", monthly: 0, yearly: 0, ai: "50 AI requests / month", seats: "1 seat",
    features: ["AI Writer in your Brand Voice", "Calendar, Queue & Publishing Studio", "Unified Inbox & Community", "Viral Library", "Ask Postry (⌘J) everywhere"] },
  { key: "creator", name: "Creator", tagline: "For people who post every week", monthly: 29, yearly: 20, ai: "1,500 AI requests / month", seats: "3 seats", popular: true,
    features: ["Everything in Free", "30× more AI for drafts, rewrites and replies", "Invite 2 teammates or a ghostwriter", "Repurpose long-form into every platform", "Voice analysis from your best posts"] },
  { key: "studio", name: "Studio", tagline: "For teams and agencies", monthly: 79, yearly: 55, ai: "Unlimited AI requests", seats: "Unlimited seats",
    features: ["Everything in Creator", "Unlimited AI, no meter to watch", "Unlimited teammates and client reviewers", "One workspace per brand, switch in a click", "Owner, editor and viewer roles + audit log"] },
];

export const lookupKey = (plan, yearly) => `${plan}_${yearly ? "yearly" : "monthly"}`;
