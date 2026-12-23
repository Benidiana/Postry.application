import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { billingAside, planCtaLabel, PLANS, TRIAL_NOTICE } from "@/lib/plans";
import { billingNeedsCheckout, guestCheckoutSignupPath, saveCheckoutIntent, startTrialPath } from "@/lib/checkoutIntent";
import { workspaceEntryPath } from "@/lib/onboarding";
import { useWorkspace } from "@/context/WorkspaceContext";
import { useAuthMode } from "@/context/AuthMode";
import PostryLogo from "@/components/brand/PostryLogo";
import { cn } from "@/lib/utils";

function SelectPlanView({
  guest = false,
  yearly,
  setYearly,
  busy,
  choose,
  waiting = false,
  blocked = false,
  isOwner = true,
  workspaceError = false,
  billingError = false,
  billing = null,
}) {
  return (
    <div className="min-h-screen bg-[#f5f3ef] px-4 py-10 text-[#1a1820] sm:px-6" data-testid="select-plan-page">
      <div className="mx-auto flex max-w-5xl flex-col items-center">
        <a href="/welcome.html" aria-label="Postry home" className="text-[#1a1820]">
          <PostryLogo variant="lockup" tone="light" size={36} decorative />
        </a>
        <p className="mt-10 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6e56cf]">Pricing</p>
        <h1 className="mt-2 text-center font-serif text-4xl tracking-tight sm:text-5xl">Select a plan</h1>
        <p className="mt-3 max-w-xl text-center text-sm text-[#4d4855]">
          Starter and Pro begin at $1 for 8 days. Pick monthly or yearly, then continue to checkout. You can cancel anytime.
        </p>

        <div className="mt-6 inline-flex rounded-full border border-[#e3e0da] bg-white p-1 text-xs" role="group" aria-label="Billing period">
          {[[false, "Monthly", "monthly"], [true, "Yearly · -20%", "yearly"]].map(([value, label, id]) => (
            <button
              key={id}
              type="button"
              aria-pressed={yearly === value}
              onClick={() => setYearly(value)}
              className={cn("rounded-full px-3 py-1.5 transition-colors", yearly === value ? "bg-[#6e56cf] text-white" : "text-[#52525b]")}
              data-testid={`select-plan-toggle-${id}`}
            >
              {label}
            </button>
          ))}
        </div>

        {workspaceError || billingError ? (
          <p className="mt-10 text-sm text-[#b42318]" data-testid="select-plan-error">Couldn&apos;t load plans. Refresh to retry.</p>
        ) : waiting ? (
          <div className="mt-16 flex flex-col items-center gap-3" data-testid="select-plan-loading">
            <Loader2 className="h-6 w-6 animate-spin" />
            <p className="text-sm text-[#4d4855]">Loading plans…</p>
          </div>
        ) : (
          <>
            {!guest && !isOwner && (
              <p className="mt-6 max-w-lg text-center text-sm text-[#4d4855]" data-testid="select-plan-owner-note">
                This workspace still needs a paid plan. Ask the owner to choose one.
              </p>
            )}
            {blocked && (
              <p className="mt-4 text-center text-sm text-[#4d4855]" data-testid="select-plan-payments">
                Payments are not connected yet. Stripe checkout cannot start until billing is configured.
              </p>
            )}
            <div className="mt-8 grid w-full gap-4 md:grid-cols-3">
              {PLANS.map((plan) => {
                const price = yearly ? plan.yearly : plan.monthly;
                const interval = yearly ? "yearly" : "monthly";
                const trialEligible = !!plan.trial && billing?.trial_eligible !== false;
                return (
                  <article
                    key={plan.key}
                    className={cn(
                      "flex flex-col rounded-[24px] border bg-white p-6",
                      plan.popular ? "border-[#6e56cf] shadow-[0_20px_50px_-28px_rgba(110,86,207,0.55)]" : "border-[#e3e0da]",
                    )}
                    data-testid={`select-plan-${plan.key}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold tracking-tight">{plan.name}</h2>
                      {plan.popular && (
                        <span className="rounded-full bg-[#f3f0fb] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#4c3f91]">Most popular</span>
                      )}
                    </div>
                    <p className="mt-1 text-[13px] text-[#71717a]">{plan.tagline}</p>
                    <div className="mt-4 flex items-baseline gap-1.5">
                      <span className="text-3xl font-semibold tracking-tight">${price}</span>
                      <span className="text-sm text-[#71717a]">/mo</span>
                    </div>
                    <p className="mt-1 min-h-[16px] text-[11px] text-[#a1a1aa]">{billingAside(plan, yearly) || (yearly ? "billed yearly" : "\u00a0")}</p>
                    {trialEligible && (
                      <p className="mt-2 text-[11px] leading-snug text-[#52525b]">{TRIAL_NOTICE}</p>
                    )}
                    <ul className="mt-4 flex-1 space-y-2 text-[13px] text-[#52525b]">
                      {(plan.features || []).slice(0, 4).map((feature) => (
                        <li key={feature} className="flex gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6e56cf]" />
                          {feature}
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      className="btn-primary mt-6 justify-center rounded-full py-3"
                      disabled={(!guest && !isOwner) || !!busy}
                      onClick={() => choose(plan.key)}
                      data-testid={`select-plan-cta-${plan.key}`}
                      data-plan={plan.key}
                      data-interval={interval}
                      data-checkout-path={guest ? guestCheckoutSignupPath(plan.key, interval) : startTrialPath(plan.key, interval)}
                    >
                      {busy === plan.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                      {planCtaLabel(plan, { trialEligible })}
                    </button>
                  </article>
                );
              })}
            </div>
            <p className="mt-6 max-w-2xl text-center text-[11px] leading-relaxed text-[#a1a1aa]">
              $1 for your first 8 days on Starter and Pro, then the plan price. Team starts at full price. Cancel anytime.
            </p>
            {guest ? (
              <p className="mt-4 text-sm text-[#4d4855]">
                Already have an account? <a className="font-semibold text-[#6e56cf]" href="/sign-in" data-testid="select-plan-login-link">Log in</a>
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function GuestSelectPlan() {
  const nav = useNavigate();
  const [yearly, setYearly] = useState(false);
  const [busy, setBusy] = useState("");

  const choose = (planKey) => {
    if (busy) return;
    const interval = yearly ? "yearly" : "monthly";
    saveCheckoutIntent(planKey, interval);
    setBusy(planKey);
    nav(guestCheckoutSignupPath(planKey, interval));
  };

  return (
    <SelectPlanView
      guest
      yearly={yearly}
      setYearly={setYearly}
      busy={busy}
      choose={choose}
    />
  );
}

function SignedInSelectPlan() {
  const nav = useNavigate();
  const { dev } = useAuthMode();
  const { isOwner, isAdmin, loading: workspaceLoading, error: workspaceError } = useWorkspace();
  const billingQuery = useQuery({
    queryKey: ["billing"],
    queryFn: () => api.get("/billing").then((r) => r.data),
  });
  const billing = billingQuery.data;
  const [yearly, setYearly] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    if (dev || workspaceLoading || !billing) return;
    if (isAdmin || billing.is_admin || !billingNeedsCheckout(billing)) {
      nav(workspaceEntryPath(billing), { replace: true });
    }
  }, [billing, dev, isAdmin, nav, workspaceLoading]);

  const choose = (planKey) => {
    if (!isOwner || busy) return;
    const interval = yearly ? "yearly" : "monthly";
    saveCheckoutIntent(planKey, interval);
    setBusy(planKey);
    nav(startTrialPath(planKey, interval));
  };

  const waiting = workspaceLoading || billingQuery.isLoading;
  const blocked = !waiting && billing && !billing.payments_ready;

  return (
    <SelectPlanView
      yearly={yearly}
      setYearly={setYearly}
      busy={busy}
      choose={choose}
      waiting={waiting}
      blocked={blocked}
      isOwner={isOwner}
      workspaceError={!!workspaceError}
      billingError={billingQuery.isError}
      billing={billing}
    />
  );
}

export default function SelectPlan({ guest = false }) {
  if (guest) return <GuestSelectPlan />;
  return <SignedInSelectPlan />;
}
