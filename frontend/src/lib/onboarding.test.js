import { billingNeedsCheckout, saveCheckoutIntent } from "./checkoutIntent";
import fs from "fs";
import path from "path";
import {
  billingNeedsOnboarding,
  checkoutGateAction,
  onboardingCanComplete,
  onboardingStepReady,
  showsSavedOnboardingPreferences,
  toggleValue,
  unpaidAccessRedirect,
  workspaceEntryPath,
} from "./onboarding";

const SRC = path.join(__dirname, "..");
const PREFERENCE_FETCH = /api\.(get|put)\(["']\/onboarding["']\)/;
const PREFERENCE_COPY = /Your interests|settings-onboarding|onboarding\.preferences|ONBOARDING_INTERESTS|ONBOARDING_GOALS|ONBOARDING_CADENCES|ONBOARDING_TONES|ONBOARDING_ROLES/;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(js|jsx)$/.test(entry.name) ? [full] : [];
  });
}

describe("onboarding routing", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("unpaid non-admin without a chosen plan goes to Select a plan", () => {
    const billing = { is_admin: false, needs_checkout: true, needs_onboarding: false, onboarding_completed: false };
    saveCheckoutIntent("pro", "yearly");
    expect(billingNeedsCheckout(billing)).toBe(true);
    expect(billingNeedsOnboarding(billing)).toBe(false);
    expect(workspaceEntryPath(billing)).toBe("/select-plan");
    expect(unpaidAccessRedirect(billing, { pathname: "/home", search: "" })).toBe("/select-plan");
    expect(unpaidAccessRedirect(billing, { pathname: "/inbox", search: "" })).toBe("/select-plan");
    expect(checkoutGateAction(billing, "").type).toBe("select-plan");
  });

  test("signed-in non-admin who picks a plan goes to Stripe Checkout", () => {
    const billing = { is_admin: false, needs_checkout: true, needs_onboarding: false, onboarding_completed: false };
    expect(workspaceEntryPath(billing, "pro", "yearly")).toBe("/start-trial?plan=pro&interval=yearly&checkout=1");
    const search = "?plan=pro&interval=yearly&checkout=1";
    expect(unpaidAccessRedirect(billing, { pathname: "/home", search })).toBe("/start-trial?plan=pro&interval=yearly&checkout=1");
    const action = checkoutGateAction(billing, search);
    expect(action.type).toBe("checkout");
    expect(action.plan).toBe("pro");
    expect(action.interval).toBe("yearly");
  });

  test("explicit plan CTA still opens checkout, and a stored plan alone does not", () => {
    const billing = { is_admin: false, needs_checkout: true, has_subscription: false };
    saveCheckoutIntent("starter", "monthly");
    expect(unpaidAccessRedirect(billing, { pathname: "/home", search: "" })).toBe("/select-plan");
    expect(checkoutGateAction(billing, "?plan=starter&interval=monthly&checkout=1")).toMatchObject({
      type: "checkout",
      path: "/start-trial?plan=starter&interval=monthly&checkout=1",
    });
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
    expect(unpaidAccessRedirect(billing, { pathname: "/home", search: "" })).toBe("");
    expect(checkoutGateAction(billing, "?plan=starter&interval=monthly&checkout=1").path).toBe("/home");
  });

  test("paid non-admin still goes to onboarding, then home", () => {
    const fresh = { is_admin: false, needs_checkout: false, has_subscription: true, needs_onboarding: true, onboarding_completed: false };
    expect(unpaidAccessRedirect(fresh, { pathname: "/home" })).toBe("/onboarding");
    expect(checkoutGateAction(fresh, "?plan=starter&interval=monthly&checkout=1").path).toBe("/onboarding");
    const done = { is_admin: false, needs_checkout: false, has_subscription: true, needs_onboarding: false, onboarding_completed: true };
    expect(unpaidAccessRedirect(done, { pathname: "/home" })).toBe("");
    expect(unpaidAccessRedirect(done, { pathname: "/onboarding" })).toBe("");
  });

  test("required steps need a role, interests, platforms, and goals", () => {
    const prefs = { role: "solo_creator", interests: ["tech_ai"], platforms: ["x"], goals: ["grow_audience"] };
    expect(onboardingStepReady(0, { role: "" })).toBe(false);
    expect(onboardingCanComplete(prefs)).toBe(true);
    expect(toggleValue(["x"], "linkedin")).toEqual(["x", "linkedin"]);
    expect(toggleValue(["x", "linkedin"], "x")).toEqual(["linkedin"]);
  });

  test("saved onboarding ticks are shown only on onboarding and workspace settings", () => {
    expect(showsSavedOnboardingPreferences("/onboarding")).toBe(true);
    expect(showsSavedOnboardingPreferences("/settings")).toBe(true);
    expect(showsSavedOnboardingPreferences("/channels")).toBe(false);
    expect(showsSavedOnboardingPreferences("/home")).toBe(false);
    expect(showsSavedOnboardingPreferences("/accounts")).toBe(false);
    expect(showsSavedOnboardingPreferences("/voice")).toBe(false);
  });

  test("only onboarding and workspace settings fetch saved preference details", () => {
    const hits = walk(SRC)
      .filter((file) => PREFERENCE_FETCH.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(SRC, file))
      .sort();
    expect(hits).toEqual(["pages/Onboarding.jsx", "pages/Settings.jsx"]);
  });

  test("platform connection and other workspace pages do not render ticked onboarding settings", () => {
    const blocked = [
      "pages/Channels.jsx",
      "pages/Home.jsx",
      "pages/AutomatedAccounts.jsx",
      "pages/BrandVoice.jsx",
      "components/channels/ConnectDialogs.jsx",
      "components/common/Onboarding.jsx",
      "components/shell/Sidebar.jsx",
    ];
    blocked.forEach((rel) => {
      const text = fs.readFileSync(path.join(SRC, rel), "utf8");
      expect(text).not.toMatch(PREFERENCE_FETCH);
      expect(text).not.toMatch(PREFERENCE_COPY);
      expect(text).not.toMatch(/Solo Creator|Tech & AI|Grow audience|A few times a week/);
    });
  });
});
