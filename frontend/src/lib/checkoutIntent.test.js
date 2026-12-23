import fs from "fs";
import path from "path";
import {
  authQuery,
  authRedirectTarget,
  billingNeedsCheckout,
  checkoutLookupKey,
  guestCheckoutSignupPath,
  hasExplicitCheckoutIntent,
  intentFromSearch,
  isMissingClerkAccount,
  loginHref,
  normalizeInterval,
  persistIntentFromSearch,
  readCheckoutIntent,
  saveCheckoutIntent,
  signUpHref,
  startTrialPath,
} from "./checkoutIntent";

describe("checkout intent", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("plain signup defaults to the starter monthly $1 trial", () => {
    expect(intentFromSearch("")).toEqual({ plan: "starter", interval: "monthly" });
    expect(checkoutLookupKey("starter", "monthly")).toBe("starter_monthly");
    expect(startTrialPath()).toBe("/start-trial?plan=starter&interval=monthly&checkout=1");
  });

  test("plain signup path keeps a stored yearly Pro choice", () => {
    saveCheckoutIntent("pro", "yearly");
    expect(startTrialPath()).toBe("/start-trial?plan=pro&interval=yearly&checkout=1");
  });

  test("preserves plan and yearly interval from welcome CTAs", () => {
    persistIntentFromSearch("?plan=pro&interval=yearly&checkout=1");
    expect(readCheckoutIntent()).toEqual({ plan: "pro", interval: "yearly" });
    expect(intentFromSearch("")).toEqual({ plan: "pro", interval: "yearly" });
    expect(checkoutLookupKey("pro", "yearly")).toBe("pro_yearly");
    expect(startTrialPath("pro", "yearly")).toBe("/start-trial?plan=pro&interval=yearly&checkout=1");
  });

  test("query params win over stored intent after login", () => {
    saveCheckoutIntent("starter", "monthly");
    expect(intentFromSearch("?plan=team&interval=yearly")).toEqual({ plan: "team", interval: "yearly" });
  });

  test("auth links keep plan and interval across sign-in and sign-up", () => {
    expect(authQuery("?plan=starter&interval=yearly&checkout=1")).toBe("?plan=starter&interval=yearly&checkout=1");
  });

  test("plain login stays on the login page and does not open checkout", () => {
    saveCheckoutIntent("pro", "yearly");
    expect(hasExplicitCheckoutIntent("")).toBe(false);
    expect(hasExplicitCheckoutIntent("?plan=pro")).toBe(false);
    expect(hasExplicitCheckoutIntent("?plan=pro&interval=yearly")).toBe(false);
    expect(hasExplicitCheckoutIntent("?checkout=1")).toBe(false);
    expect(loginHref("")).toBe("/sign-in");
    expect(loginHref("?plan=starter")).toBe("/sign-in");
    expect(loginHref("?redirect_url=/select-plan")).toBe("/sign-in?redirect_url=%2Fselect-plan");
    expect(authRedirectTarget("")).toBe("/home");
    expect(authRedirectTarget("?redirect_url=/select-plan")).toBe("/select-plan");
    expect(authRedirectTarget("?plan=pro&interval=yearly")).toBe("/home");
  });

  test("explicit plan CTA keeps checkout through sign-in and sign-up", () => {
    const search = "?plan=pro&interval=yearly&checkout=1";
    expect(hasExplicitCheckoutIntent(search)).toBe(true);
    expect(loginHref(search)).toBe("/sign-in?plan=pro&interval=yearly&checkout=1");
    expect(signUpHref(search)).toBe("/sign-up?plan=pro&interval=yearly&checkout=1");
    expect(authRedirectTarget(search)).toBe("/start-trial?plan=pro&interval=yearly&checkout=1");
    expect(signUpHref("")).toBe("/sign-up?plan=starter&interval=monthly&checkout=1");
  });

  test("login buttons point at the login page", () => {
    const root = path.join(__dirname, "../..");
    const welcome = fs.readFileSync(path.join(root, "public/welcome.html"), "utf8");
    const anchors = welcome.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
    const logins = anchors.filter((tag) => /log\s*in/i.test(tag.replace(/<[^>]+>/g, "")));
    expect(logins.length).toBeGreaterThanOrEqual(2);
    logins.forEach((tag) => {
      expect(tag).toContain('href="/sign-in"');
      expect(tag).not.toContain("sign-up");
      expect(tag).not.toContain("checkout");
      expect(tag).not.toContain("plan=");
    });
    const planCtas = welcome.match(/sign-up\?plan=[^"'&]*&interval=[^"'&]*&checkout=1/g) || [];
    expect(planCtas.length).toBeGreaterThanOrEqual(4);

    const chrome = fs.readFileSync(path.join(root, "src/components/marketing/SiteChrome.jsx"), "utf8");
    const loginLines = chrome.split("\n").filter((line) => line.includes("Log in") || line.includes("landing-sign-in"));
    expect(loginLines.length).toBeGreaterThanOrEqual(2);
    loginLines.forEach((line) => {
      expect(line).toContain('"/sign-in"');
      expect(line).not.toContain("sign-up");
    });

    const app = fs.readFileSync(path.join(root, "src/App.js"), "utf8");
    expect(app).toContain("loginHref(params)");
    expect(app).toContain('data-testid="auth-login-link"');
    expect(app).toContain('path="/sign-in"');
    expect(app).toContain('path="/select-plan"');
    expect(app).toContain("SignInSessionGate");
    expect(app).toContain("MissingAccountToPlans");
    expect(app).toContain("SelectPlanRoute");
    expect(app).not.toContain("wantsCheckout");
    expect(app).not.toMatch(/path="\/select-plan"[^>]*Protected/);

    const selectPlan = fs.readFileSync(path.join(root, "src/pages/SelectPlan.jsx"), "utf8");
    expect(selectPlan).toContain("Select a plan");
    expect(selectPlan).toContain("startTrialPath");
    expect(selectPlan).toContain("guestCheckoutSignupPath");
    expect(selectPlan).toContain('href="/sign-in"');

    const shell = fs.readFileSync(path.join(root, "src/components/shell/AppShell.jsx"), "utf8");
    expect(shell).toContain("unpaidAccessRedirect");
    expect(shell).not.toContain("startTrialPath");
  });

  test("non-admin unpaid billing needs checkout; admins do not", () => {
    expect(billingNeedsCheckout({ is_admin: false, needs_checkout: true })).toBe(true);
    expect(billingNeedsCheckout({ is_admin: false, needs_checkout: false, has_subscription: true })).toBe(false);
    expect(billingNeedsCheckout({ is_admin: true, needs_checkout: false })).toBe(false);
  });

  test("normalizes yearly aliases", () => {
    expect(normalizeInterval("year")).toBe("yearly");
    expect(normalizeInterval("monthly")).toBe("monthly");
  });

  test("a missing login account is recognised and sent into plan sign-up", () => {
    expect(isMissingClerkAccount("Couldn't find your account.")).toBe(true);
    expect(isMissingClerkAccount("Couldn’t find your account.")).toBe(true);
    expect(isMissingClerkAccount("Password is incorrect. Try again, or use another method.")).toBe(false);
    expect(guestCheckoutSignupPath("pro", "yearly")).toBe("/sign-up?plan=pro&interval=yearly&checkout=1");
  });
});
