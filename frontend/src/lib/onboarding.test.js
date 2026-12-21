import { billingNeedsCheckout } from "./checkoutIntent";
import {
  billingNeedsOnboarding,
  onboardingCanComplete,
  onboardingStepReady,
  toggleValue,
  workspaceEntryPath,
} from "./onboarding";

describe("onboarding routing", () => {
  test("unpaid non-admin still goes to Stripe Checkout first", () => {
    const billing = { is_admin: false, needs_checkout: true, needs_onboarding: false, onboarding_completed: false };
    expect(billingNeedsCheckout(billing)).toBe(true);
    expect(billingNeedsOnboarding(billing)).toBe(false);
    expect(workspaceEntryPath(billing, "starter", "monthly")).toBe("/start-trial?plan=starter&interval=monthly&checkout=1");
  });

  test("paid user who has not onboarded goes to /onboarding", () => {
    const billing = { is_admin: false, needs_checkout: false, has_subscription: true, needs_onboarding: true, onboarding_completed: false };
    expect(billingNeedsOnboarding(billing)).toBe(true);
    expect(workspaceEntryPath(billing)).toBe("/onboarding");
  });

  test("paid user who finished onboarding goes to /home", () => {
    const billing = { is_admin: false, needs_checkout: false, has_subscription: true, needs_onboarding: false, onboarding_completed: true };
    expect(billingNeedsOnboarding(billing)).toBe(false);
    expect(workspaceEntryPath(billing)).toBe("/home");
  });

  test("admins skip checkout and onboarding gates", () => {
    const billing = { is_admin: true, needs_checkout: false, needs_onboarding: false, onboarding_completed: false };
    expect(billingNeedsCheckout(billing)).toBe(false);
    expect(billingNeedsOnboarding(billing)).toBe(false);
    expect(workspaceEntryPath(billing)).toBe("/home");
  });

  test("required steps need a role, interests, platforms, and goals", () => {
    const prefs = { role: "solo_creator", interests: ["tech_ai"], platforms: ["x"], goals: ["grow_audience"] };
    expect(onboardingStepReady(0, { role: "" })).toBe(false);
    expect(onboardingCanComplete(prefs)).toBe(true);
    expect(toggleValue(["x"], "linkedin")).toEqual(["x", "linkedin"]);
    expect(toggleValue(["x", "linkedin"], "x")).toEqual(["linkedin"]);
  });
});
