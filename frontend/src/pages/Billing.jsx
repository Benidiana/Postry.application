import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowRight, Check, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { TRIAL_NOTICE, billingAside, lookupKey, normalizePlanKey, planByKey, planCompareRows, planCtaLabel, resolvePlans } from "@/lib/plans";
import { useRefresh } from "@/lib/queries";
import { PageHeader } from "@/components/common";
import { useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";
import { allowedRedirect } from "@/lib/redirect";
import { billingNeedsCheckout, intentFromSearch, saveCheckoutIntent } from "@/lib/checkoutIntent";
import { workspaceEntryPath } from "@/lib/onboarding";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const useBilling = () => useQuery({ queryKey: ["billing"], queryFn: () => api.get("/billing").then((r) => r.data), refetchInterval: 20000 });

const MeterRow = ({ label, used, limit, compact }) => {
  const unlimited = limit == null;
  const none = limit === 0;
  const pct = unlimited || none ? 0 : Math.min(100, (Number(used || 0) / Math.max(1, limit)) * 100);
  return (
    <div>
      <div className={cn("flex justify-between text-[#71717a]", compact ? "text-[10px]" : "text-xs")}>
        <span>{label}</span>
        <span className="font-mono">
          {none ? "Not included" : <>{used ?? 0}{unlimited ? " · unlimited" : ` / ${Number(limit).toLocaleString("en-US")}`}</>}
        </span>
      </div>
      <div className={cn("mt-1.5 overflow-hidden rounded-full bg-[#ececee]", compact ? "h-1" : "h-1.5")}>
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className={cn("h-full rounded-full", !unlimited && !none && pct > 85 ? "bg-[#5b46b8]" : "bg-[#6e56cf]")}
        />
      </div>
    </div>
  );
};

export function UsageMeter({ billing, compact }) {
  if (!billing) return null;
  const byo = !!billing.byo_ai_connected;
  const admin = !!billing.is_admin;
  return (
    <div className={cn("space-y-3", compact && "space-y-2")} data-testid="usage-meter">
      {admin ? (
        <p className={cn("text-[#4c3f91]", compact ? "text-[10px]" : "text-xs")} data-testid="usage-admin-note">
          Admin access: every feature is unlimited. Plan meters do not apply.
        </p>
      ) : byo ? (
        <p className={cn("text-[#1f6b45]", compact ? "text-[10px]" : "text-xs")} data-testid="usage-byo-note">
          Your Google AI key is connected — Postry hosted AI/image meters don’t apply.
        </p>
      ) : (
        <>
          <MeterRow label="AI this month" used={billing.ai_used} limit={billing.ai_limit} compact={compact} />
          {!compact && <MeterRow label="Images this month" used={billing.images_used} limit={billing.image_limit} />}
        </>
      )}
      {!compact && (
        <>
          <MeterRow label="Seats in this workspace" used={billing.seats_used} limit={billing.seats} />
          <MeterRow label="Workspaces you own" used={billing.workspaces_used} limit={billing.workspaces} />
        </>
      )}
    </div>
  );
}

export default function Billing() {
  const { data: billing } = useBilling();
  const { isOwner, isAdmin } = useWorkspace();
  const [params] = useSearchParams();
  const [yearly, setYearly] = useState(true);
  const [busy, setBusy] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const refresh = useRefresh();
  const intent = params.get("plan");
  const intentInterval = params.get("interval");
  const autoCheckout = params.get("checkout") === "1";
  useEffect(() => {
    if (intentInterval) setYearly(intentInterval === "yearly" || intentInterval === "year");
    else if (billing?.interval) setYearly(billing.interval === "year");
  }, [billing?.interval, intentInterval]);
  const upgrade = async (plan, yearlyOverride) => {
    const yearlyBill = yearlyOverride ?? yearly;
    setBusy(plan);
    setCheckoutError("");
    try {
      const { data } = await api.post("/payments/checkout", { lookup_key: lookupKey(plan, yearlyBill), origin_url: window.location.origin });
      if (data.changed) { toast.success("Plan changed. Stripe prorates the difference."); refresh("billing"); setBusy(""); return; }
      const next = allowedRedirect(data.checkout_url);
      if (!next) {
        const msg = "The checkout link was not from the payment provider.";
        setCheckoutError(msg); toast.error(msg); setBusy(""); return;
      }
      window.location.href = next;
    } catch (e) {
      const msg = errorMessage(e, "Stripe couldn't start checkout. Try again.");
      setCheckoutError(msg); toast.error(msg); setBusy("");
    }
  };
  const cancelPlan = async (resume) => {
    try { await api.post(`/billing/${resume ? "resume" : "cancel"}`); toast.success(resume ? "Your plan will continue" : "Your plan ends at the close of this billing period"); refresh("billing"); }
    catch (e) { toast.error(errorMessage(e)); }
  };
  const [confirm, setConfirm] = useState(null);
  const plans = resolvePlans(billing);
  const unpaid = billingNeedsCheckout(billing);
  const onStarter = normalizePlanKey(billing?.plan) === "starter";
  const admin = !!(isAdmin || billing?.is_admin);
  const started = useRef(false);
  useEffect(() => {
    if (!billing || admin || !isOwner || !unpaid) return;
    if (!autoCheckout && !intent) return;
    if (started.current) return;
    started.current = true;
    const chosen = intentFromSearch(params);
    saveCheckoutIntent(chosen.plan, chosen.interval);
    setYearly(chosen.interval === "yearly");
    upgrade(chosen.plan, chosen.interval === "yearly");
    // Auto-start Stripe Checkout for unpaid owners who arrived from signup or a trial CTA.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, autoCheckout, billing, intent, isOwner, unpaid]);
  const ask = (plan) => (unpaid || onStarter || !billing?.interval ? upgrade(plan) : setConfirm(plan));

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="billing-page">
      <PageHeader eyebrow="Workspace" title={<>Your plan: <span className="text-[#1b1b1a]">{admin ? "Admin" : (billing?.name || "…")}</span></>} description={admin ? "Admin access includes every Postry feature. You do not need a paid plan, trial, or quota." : "Usage meters and plan caps below are what this workspace enforces. Upgrade or change anytime."}>
        {!admin && (
        <div className="inline-flex rounded-full border border-[#ececee] bg-white/70 p-1 text-xs">
          {[[false, "Monthly"], [true, "Yearly · -20%"]].map(([v, l]) => (
            <button key={l} onClick={() => setYearly(v)} className={cn("rounded-full px-3 py-1.5 transition-colors", yearly === v ? "bg-[#6e56cf] text-white" : "text-[#52525b]")} data-testid={`billing-toggle-${v ? "annual" : "monthly"}`}>{l}</button>
          ))}
        </div>
        )}
      </PageHeader>
      <div className="mb-8 max-w-md rounded-2xl border border-[#ececee] bg-white/80 p-5">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[#a1a1aa]">This month</p>
        {admin && (
          <p className="mb-3 inline-flex items-center rounded-full bg-[#f3f0fb] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#4c3f91]" data-testid="billing-admin-badge">
            Admin · unlimited access
          </p>
        )}
        <UsageMeter billing={billing} />
        {!admin && billing?.on_trial && billing?.trial_ends_at && (
          <p className="mt-3 rounded-xl bg-[#f3f0fb] px-3 py-2 text-[12px] font-medium leading-snug text-[#4c3f91]" data-testid="billing-trial-banner">
            $1 trial active through {new Date(billing.trial_ends_at).toLocaleDateString()} — then {billing.name} continues automatically at the regular price. Cancel anytime; we’ll remind you before it ends.
          </p>
        )}
        {billing?.interval && billing && isOwner && (
          <div className="mt-4 flex items-center gap-3 border-t border-[#F0E6DE] pt-3 text-xs text-[#52525b]">
            <span>Billed {billing.interval === "year" ? "yearly" : "monthly"}{billing.cancel_at ? ` · ends ${new Date(billing.cancel_at).toLocaleDateString()}` : ""}</span>
            <button className="btn-ghost ml-auto" onClick={() => cancelPlan(!!billing.cancel_at)} data-testid={billing.cancel_at ? "billing-resume-button" : "billing-cancel-button"}>{billing.cancel_at ? "Keep my plan" : "Cancel plan"}</button>
          </div>
        )}
        {billing && !billing.payments_ready && <p className="mt-3 text-[12px] text-[#71717a]" data-testid="billing-not-ready">Payments are not connected yet. Plan changes stay off until Stripe is added.</p>}
        {checkoutError && <p className="mt-3 text-[13px] font-medium text-[#b42318]" data-testid="billing-checkout-error">{checkoutError}</p>}
        {unpaid && !admin && <p className="mt-3 text-[13px] text-[#4d4855]" data-testid="billing-needs-checkout">Start the $1 trial to unlock this workspace. Checkout opens on Stripe.</p>}
        {billing?.payments_ready && billing?.has_customer && isOwner && (
          <button className="btn-secondary mt-3" data-testid="billing-portal-button" onClick={async () => {
            try {
              const { data } = await api.post("/billing/portal", { origin_url: window.location.origin });
              const next = allowedRedirect(data.url);
              if (!next) { toast.error("The payment page link was not from the payment provider."); return; }
              window.location.assign(next);
            } catch (e) { toast.error(errorMessage(e)); }
          }}>Update card</button>
        )}
        {billing?.test_mode && billing?.payments_ready && <p className="mt-3 text-[11px] text-[#a1a1aa]" data-testid="billing-test-mode">Test mode: use card 4242 4242 4242 4242, any future date and CVC. No real charge.</p>}
      </div>
      <Dialog open={!!confirm} onOpenChange={() => setConfirm(null)}>
        <DialogContent className="max-w-md border-[#ececee] bg-[#ffffff]" data-testid="billing-confirm-dialog">
          <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Change to {planByKey(confirm)?.name}, billed {yearly ? "yearly" : "monthly"}?</DialogTitle>
            <DialogDescription>Stripe charges the prorated difference to your card on file right away, minus credit for unused time on your current plan.</DialogDescription></DialogHeader>
          <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn-primary rounded-full" onClick={() => { const p = confirm; setConfirm(null); upgrade(p); }} data-testid="billing-confirm-change">Confirm change</button></div>
        </DialogContent>
      </Dialog>
      {admin ? (
        <div className="rounded-2xl border border-[#ececee] bg-white/80 p-6" data-testid="billing-admin-access">
          <p className="text-lg font-semibold tracking-tight">Full-feature access</p>
          <p className="mt-2 max-w-2xl text-sm text-[#52525b]">This account is on the Postry admin allowlist. AI, images, seats, workspaces, Assist, Co-pilot, and Full hand-over stay unlocked. Paid checkout is optional and Stripe webhooks still sync any subscription you already have.</p>
        </div>
      ) : (
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {plans.map((p) => {
          const current = !unpaid && normalizePlanKey(billing?.plan) === p.key;
          const price = yearly ? p.yearly : p.monthly;
          const trialEligible = !!p.trial && !!billing?.trial_eligible;
          return (
            <div key={p.key} className={cn("flex flex-col rounded-[24px] border p-6 transition-shadow", current ? "border-[#6e56cf] bg-[#ffffff] shadow-[0_12px_40px_-28px_rgba(110,86,207,0.55)]" : "border-[#ececee] bg-white/80", intent === p.key && !current && "ai-ring shadow-[0_20px_50px_-25px_rgba(110,86,207,0.35)]")} data-testid={`billing-plan-${p.key}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-semibold tracking-tight">{p.name}</span>
                {current && <span className="rounded-full bg-[#eceae4] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#4c3f91]">Current</span>}
                {p.popular && !current && <span className="rounded-full bg-[#f3f0fb] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#4c3f91]">Most popular</span>}
                {trialEligible && !current && <span className="rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#1f6b45]">$1 trial</span>}
              </div>
              <p className="mt-1 text-[13px] text-[#71717a]">{p.tagline}</p>
              <div className="mt-4 min-h-[52px]">
                {yearly && (
                  <p className="mb-0.5 text-[12px] text-[#a1a1aa]"><s>${p.monthly}/mo</s></p>
                )}
                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tracking-tight">${price}</span>
                  <span className="text-sm text-[#71717a]">/mo</span>
                </div>
              </div>
              <p className={cn("mt-1 min-h-[16px] text-[11px] text-[#a1a1aa]", !billingAside(p, yearly) && "invisible")}>{billingAside(p, yearly) || "\u00a0"}</p>
              {trialEligible && (
                <p className="mt-2 text-[11px] leading-snug text-[#52525b]" data-testid={`billing-trial-notice-${p.key}`}>{TRIAL_NOTICE}</p>
              )}
              <dl className="mt-5 divide-y divide-[#f0eeea] border-y border-[#f0eeea]" aria-label={`${p.name} limits`}>
                {planCompareRows(p).map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-[13px] text-[#71717a]">{row.label}</dt>
                    <dd className={cn(
                      "inline-flex items-center justify-end text-right text-sm font-semibold tracking-tight",
                      row.muted && "font-medium text-[#a1a1aa]",
                      row.unlimited && "text-[#6e56cf]",
                      row.check && "text-[#6e56cf]",
                      !row.muted && !row.unlimited && !row.check && "text-[#18181b]",
                    )}>
                      {row.check ? <Check className="h-4 w-4" strokeWidth={2.5} aria-label="Included" /> : row.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <ul className="mt-4 flex-1 space-y-2 text-[13px] text-[#52525b]">{(p.features || []).map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6e56cf]" />{f}</li>)}</ul>
              {current && billing?.interval && billing?.interval !== (yearly ? "year" : "month") && (
                <button className="btn-secondary mt-6 justify-center rounded-full py-3" disabled={!isOwner || !!busy} onClick={() => ask(p.key)} data-testid={`switch-interval-${p.key}-btn`}>Switch to {yearly ? "yearly" : "monthly"} billing</button>
              )}
              {!current && (
                <button className="btn-primary mt-6 justify-center rounded-full py-3" disabled={!isOwner || !!busy || !billing?.payments_ready} onClick={() => ask(p.key)} data-testid={`upgrade-plan-${p.key}-btn`}>
                  {busy === p.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                  {trialEligible ? planCtaLabel(p, { trialEligible }) : (p.key === "team" ? "Get Team Plan" : `${onStarter || !billing?.interval ? "Upgrade" : "Switch"} to ${p.name}`)}
                </button>
              )}
              {current && !billing?.interval && <p className="mt-6 text-center text-[12px] text-[#a1a1aa]">Choose a plan to activate billing</p>}
              {!isOwner && !current && <p className="mt-2 text-[11px] text-[#a1a1aa]">Only the workspace owner can change the plan.</p>}
            </div>
          );
        })}
      </div>
      )}
      {!admin && <p className="mt-6 max-w-3xl text-[11px] leading-relaxed text-[#a1a1aa]">Starter and Pro: $1 unlocks 8 days, then Stripe bills the plan price automatically. Cancel anytime — we’ll remind you before the trial ends. Team starts at full price. Images stay capped; Pro and up can connect a Google AI key in Settings.</p>}
    </div>
  );
}

export function PaymentResult({ cancelled }) {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const refresh = useRefresh();
  const [state, setState] = useState(cancelled ? "cancelled" : "checking");
  useEffect(() => {
    if (cancelled) return;
    const id = params.get("session_id");
    let tries = 0, alive = true;
    const poll = async () => {
      try {
        const { data } = await api.get(`/payments/status/${id}`);
        if (data.payment_status === "paid") { setState("paid"); refresh("billing", "notifications"); return; }
        if (["expired", "failed"].includes(data.payment_status)) return setState("failed");
      } catch { return alive && setState("failed"); }
      if (alive && ++tries < 15) setTimeout(poll, 2000); else if (alive) setState("timeout");
    };
    poll();
    return () => { alive = false; };
  }, [cancelled, params]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = {
    checking: [Loader2, "Confirming your payment…", "This takes a few seconds."],
    paid: [CheckCircle2, "You're upgraded.", "Your new limits are active in this workspace."],
    failed: [XCircle, "Payment didn't go through", "No charge was made. You can try again from Billing."],
    timeout: [Loader2, "Still confirming", "Stripe is taking longer than usual. Check Billing in a minute."],
    cancelled: [XCircle, "Checkout cancelled", "Nothing was charged. Your plan hasn't changed."],
  }[state];
  const [I, t, b] = copy;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-24 text-center" data-testid={`payment-${state}`}>
      <I className={cn("h-10 w-10", state === "paid" ? "text-[#1f6b45]" : "text-[#1b1b1a]", state === "checking" && "animate-spin")} />
      <h1 className="mt-5 text-3xl font-semibold tracking-tight">{t}</h1><p className="mt-2 text-sm text-[#71717a]">{b}</p>
      <div className="mt-8 flex gap-2">
        <button className="btn-primary rounded-full" onClick={async () => {
          if (state !== "paid") { nav("/start-trial"); return; }
          try {
            const { data } = await api.get("/billing");
            nav(workspaceEntryPath(data));
          } catch {
            nav("/onboarding");
          }
        }} data-testid="payment-go-home">{state === "paid" ? "Continue" : "Return to checkout"}</button>
        <Link to="/billing" className="btn-secondary rounded-full" data-testid="payment-go-billing">Billing</Link>
      </div>
    </div>
  );
}
