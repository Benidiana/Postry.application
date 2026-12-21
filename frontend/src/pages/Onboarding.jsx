import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Loader2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { billingNeedsCheckout, SELECT_PLAN_PATH } from "@/lib/checkoutIntent";
import {
  EMPTY_ONBOARDING,
  ONBOARDING_CADENCES,
  ONBOARDING_GOALS,
  ONBOARDING_INTERESTS,
  ONBOARDING_PLATFORMS,
  ONBOARDING_ROLES,
  ONBOARDING_TONES,
  onboardingCanComplete,
  onboardingStepReady,
  toggleValue,
} from "@/lib/onboarding";
import { useWorkspace } from "@/context/WorkspaceContext";
import { useAuthMode } from "@/context/AuthMode";
import PostryLogo from "@/components/brand/PostryLogo";
import PlatformGlyph from "@/components/common/PlatformGlyph";
import { cn } from "@/lib/utils";

const STEPS = [
  { id: "role", title: "What best describes you?", copy: "Pick the role that matches how you publish." },
  { id: "interests", title: "What do you post about?", copy: "Tick every topic that belongs in your feed." },
  { id: "platforms", title: "Where do you publish?", copy: "Choose the channels you want Postry ready for." },
  { id: "goals", title: "What should Postry help with?", copy: "Select the outcomes that matter most right now." },
  { id: "style", title: "How do you like to post?", copy: "Cadence and tone are optional. You can change them later." },
];

function Chip({ selected, onClick, children, testId, className }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      data-testid={testId}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 py-2 text-left text-[13px] font-medium transition-colors",
        selected
          ? "border-[#6e56cf] bg-[#f3f0fb] text-[#4c3f91]"
          : "border-[#e3e0da] bg-white text-[#1a1820] hover:border-[#cfc8ee]",
        className,
      )}
    >
      <span className={cn("grid h-4 w-4 place-items-center rounded-full border", selected ? "border-[#6e56cf] bg-[#6e56cf] text-white" : "border-[#d4d0c8] bg-white")}>
        {selected ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
      </span>
      {children}
    </button>
  );
}

export default function Onboarding() {
  const nav = useNavigate();
  const { isAdmin, loading: workspaceLoading, error: workspaceError } = useWorkspace();
  const { dev } = useAuthMode();
  const [step, setStep] = useState(0);
  const [prefs, setPrefs] = useState(EMPTY_ONBOARDING);
  const [completed, setCompleted] = useState(false);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      setBusy(true);
      setFailed("");
      try {
        const [{ data: billing }, { data }] = await Promise.all([
          api.get("/billing"),
          api.get("/onboarding"),
        ]);
        if (!alive) return;
        if (!dev && !isAdmin && !billing?.is_admin && billingNeedsCheckout(billing)) {
          nav(SELECT_PLAN_PATH, { replace: true });
          return;
        }
        setPrefs({ ...EMPTY_ONBOARDING, ...(data.preferences || {}) });
        setCompleted(!!data.onboarding_completed);
      } catch (e) {
        if (alive) setFailed(errorMessage(e, "Couldn't load your onboarding details."));
      } finally {
        if (alive) setBusy(false);
      }
    };
    if (!workspaceLoading && !workspaceError) load();
    return () => { alive = false; };
  }, [dev, isAdmin, nav, workspaceError, workspaceLoading]);

  const current = STEPS[step];
  const canContinue = onboardingStepReady(step, prefs);
  const last = step === STEPS.length - 1;
  const progress = useMemo(() => `${step + 1} of ${STEPS.length}`, [step]);

  const save = async (complete) => {
    setSaving(true);
    setFailed("");
    try {
      const { data } = await api.put("/onboarding", { ...prefs, complete });
      setPrefs({ ...EMPTY_ONBOARDING, ...(data.preferences || {}) });
      setCompleted(!!data.onboarding_completed);
      if (complete) nav("/home", { replace: true });
    } catch (e) {
      setFailed(errorMessage(e, "Couldn't save your interests. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const next = () => {
    if (!canContinue) return;
    if (last) {
      if (!onboardingCanComplete(prefs)) return;
      save(true);
      return;
    }
    setStep((value) => value + 1);
  };

  if (workspaceError) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f5f3ef] px-6 text-center">
        <p className="text-sm text-[#b42318]">Couldn't load your workspace. Refresh to retry.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f3ef] px-4 py-8 sm:px-6 sm:py-12" data-testid="onboarding-page">
      <div className="mx-auto flex w-full max-w-3xl flex-col">
        <div className="mb-8 flex items-center justify-between gap-4">
          <a href="/welcome.html" aria-label="Postry home" className="text-[#1a1820]">
            <PostryLogo variant="lockup" tone="light" size={34} decorative />
          </a>
          {(isAdmin || completed) && (
            <button className="btn-ghost min-h-11 px-3" onClick={() => nav("/home")} data-testid="onboarding-skip-home">
              Back to studio
            </button>
          )}
        </div>

        <div className="rounded-[28px] border border-[#e3e0da] bg-white/90 p-5 shadow-[0_18px_50px_-32px_rgba(26,24,32,0.35)] sm:p-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8a8494]">Set up your studio</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#1a1820] sm:text-[32px]">{current.title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#4d4855]">{current.copy}</p>

          <div className="mt-6 flex items-center gap-2" aria-label={`Step ${progress}`}>
            {STEPS.map((item, index) => (
              <span
                key={item.id}
                className={cn("h-1.5 flex-1 rounded-full", index <= step ? "bg-[#6e56cf]" : "bg-[#eceae4]")}
              />
            ))}
          </div>
          <p className="mt-2 text-[12px] text-[#8a8494]" data-testid="onboarding-progress">{progress}</p>

          {busy || workspaceLoading ? (
            <div className="flex min-h-[240px] items-center justify-center" data-testid="onboarding-loading">
              <Loader2 className="h-7 w-7 animate-spin text-[#1a1820]" />
            </div>
          ) : (
            <div className="mt-6">
              {step === 0 && (
                <div className="grid gap-3 sm:grid-cols-2" data-testid="onboarding-roles">
                  {ONBOARDING_ROLES.map((role) => {
                    const selected = prefs.role === role.id;
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => setPrefs((value) => ({ ...value, role: role.id }))}
                        aria-pressed={selected}
                        data-testid={`onboarding-role-${role.id}`}
                        className={cn(
                          "rounded-2xl border p-4 text-left transition-colors",
                          selected ? "border-[#6e56cf] bg-[#f3f0fb]" : "border-[#ececee] bg-[#faf9f7] hover:border-[#d9d3c8]",
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-[15px] font-semibold text-[#1a1820]">{role.label}</div>
                            <div className="mt-1 text-[12px] text-[#6b6573]">{role.hint}</div>
                          </div>
                          <span className={cn("mt-0.5 grid h-5 w-5 place-items-center rounded-full border", selected ? "border-[#6e56cf] bg-[#6e56cf] text-white" : "border-[#d4d0c8] bg-white")}>
                            {selected ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {step === 1 && (
                <div className="flex flex-wrap gap-2" data-testid="onboarding-interests">
                  {ONBOARDING_INTERESTS.map((item) => (
                    <Chip
                      key={item.id}
                      selected={prefs.interests.includes(item.id)}
                      onClick={() => setPrefs((value) => ({ ...value, interests: toggleValue(value.interests, item.id) }))}
                      testId={`onboarding-interest-${item.id}`}
                    >
                      {item.label}
                    </Chip>
                  ))}
                </div>
              )}

              {step === 2 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="onboarding-platforms">
                  {ONBOARDING_PLATFORMS.map((item) => {
                    const selected = prefs.platforms.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPrefs((value) => ({ ...value, platforms: toggleValue(value.platforms, item.id) }))}
                        aria-pressed={selected}
                        data-testid={`onboarding-platform-${item.id}`}
                        className={cn(
                          "flex min-h-[72px] flex-col items-start justify-between rounded-2xl border p-3 text-left transition-colors",
                          selected ? "border-[#6e56cf] bg-[#f3f0fb]" : "border-[#ececee] bg-[#faf9f7] hover:border-[#d9d3c8]",
                        )}
                      >
                        <PlatformGlyph platform={item.id} size={18} />
                        <span className="text-[13px] font-medium text-[#1a1820]">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {step === 3 && (
                <div className="flex flex-wrap gap-2" data-testid="onboarding-goals">
                  {ONBOARDING_GOALS.map((item) => (
                    <Chip
                      key={item.id}
                      selected={prefs.goals.includes(item.id)}
                      onClick={() => setPrefs((value) => ({ ...value, goals: toggleValue(value.goals, item.id) }))}
                      testId={`onboarding-goal-${item.id}`}
                    >
                      {item.label}
                    </Chip>
                  ))}
                </div>
              )}

              {step === 4 && (
                <div className="space-y-6" data-testid="onboarding-style">
                  <div>
                    <p className="mb-2 text-[13px] font-semibold text-[#1a1820]">Posting cadence</p>
                    <div className="flex flex-wrap gap-2">
                      {ONBOARDING_CADENCES.map((item) => (
                        <Chip
                          key={item.id}
                          selected={prefs.cadence === item.id}
                          onClick={() => setPrefs((value) => ({ ...value, cadence: value.cadence === item.id ? "" : item.id }))}
                          testId={`onboarding-cadence-${item.id}`}
                        >
                          {item.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-[13px] font-semibold text-[#1a1820]">Tone preference</p>
                    <div className="flex flex-wrap gap-2">
                      {ONBOARDING_TONES.map((item) => (
                        <Chip
                          key={item.id}
                          selected={prefs.tone === item.id}
                          onClick={() => setPrefs((value) => ({ ...value, tone: value.tone === item.id ? "" : item.id }))}
                          testId={`onboarding-tone-${item.id}`}
                        >
                          {item.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {failed && <p className="mt-5 text-sm text-[#b42318]" data-testid="onboarding-error">{failed}</p>}

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn-secondary min-h-11 rounded-full px-4"
              disabled={step === 0 || saving}
              onClick={() => setStep((value) => Math.max(0, value - 1))}
              data-testid="onboarding-back"
            >
              Back
            </button>
            <button
              type="button"
              className="btn-primary ml-auto min-h-11 rounded-full px-5"
              disabled={!canContinue || saving || busy}
              onClick={next}
              data-testid={last ? "onboarding-finish" : "onboarding-continue"}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {last ? (completed ? "Save and open studio" : "Enter the workspace") : "Continue"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}