import {
  authQuery,
  billingNeedsCheckout,
  checkoutLookupKey,
  intentFromSearch,
  normalizeInterval,
  persistIntentFromSearch,
  readCheckoutIntent,
  saveCheckoutIntent,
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

  test("non-admin unpaid billing needs checkout; admins do not", () => {
    expect(billingNeedsCheckout({ is_admin: false, needs_checkout: true })).toBe(true);
    expect(billingNeedsCheckout({ is_admin: false, needs_checkout: false, has_subscription: true })).toBe(false);
    expect(billingNeedsCheckout({ is_admin: true, needs_checkout: false })).toBe(false);
  });

  test("normalizes yearly aliases", () => {
    expect(normalizeInterval("year")).toBe("yearly");
    expect(normalizeInterval("monthly")).toBe("monthly");
  });
});
