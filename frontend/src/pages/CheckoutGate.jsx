import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { allowedRedirect } from "@/lib/redirect";
import {
  billingNeedsCheckout,
  checkoutLookupKey,
  clearCheckoutIntent,
  intentFromSearch,
  saveCheckoutIntent,
} from "@/lib/checkoutIntent";
import { useWorkspace } from "@/context/WorkspaceContext";
import { useAuthMode } from "@/context/AuthMode";
import PostryLogo from "@/components/brand/PostryLogo";
import { workspaceEntryPath } from "@/lib/onboarding";

export default function CheckoutGate() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { isOwner, isAdmin, loading, error } = useWorkspace();
  const { dev } = useAuthMode();
  const [message, setMessage] = useState("Taking you to the $1 trial checkout…");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(true);

  const start = async () => {
    setBusy(true);
    setFailed("");
    setMessage("Taking you to the $1 trial checkout…");
    const intent = intentFromSearch(params);
    saveCheckoutIntent(intent.plan, intent.interval);
    try {
      const { data: billing } = await api.get("/billing");
      if (dev || isAdmin || billing?.is_admin || !billingNeedsCheckout(billing)) {
        clearCheckoutIntent();
        nav(dev ? "/home" : workspaceEntryPath(billing), { replace: true });
        return;
      }
      if (!isOwner) {
        setBusy(false);
        setFailed("This workspace still needs a paid plan. Ask the owner to start the $1 trial.");
        return;
      }
      if (!billing?.payments_ready) {
        setBusy(false);
        setFailed("Payments are not connected yet. Stripe checkout cannot start until billing is configured.");
        return;
      }
      const { data } = await api.post("/payments/checkout", {
        lookup_key: checkoutLookupKey(intent.plan, intent.interval),
        origin_url: window.location.origin,
      });
      if (data.changed) {
        clearCheckoutIntent();
        nav("/billing", { replace: true });
        return;
      }
      const next = allowedRedirect(data.checkout_url);
      if (!next) {
        setBusy(false);
        setFailed("The checkout link was not from the payment provider. Try again in a moment.");
        return;
      }
      clearCheckoutIntent();
      window.location.href = next;
    } catch (e) {
      setBusy(false);
      setFailed(errorMessage(e, "Stripe couldn't start checkout. Try again."));
    }
  };

  useEffect(() => {
    if (loading || error) return;
    start();
    // Start once the workspace session is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, error, isOwner, isAdmin, params]);

  return (
    <div className="grid min-h-screen place-items-center bg-[#f5f3ef] px-6 text-center" data-testid="checkout-gate">
      <div className="max-w-md">
        <div className="mb-6 flex justify-center text-[#1a1820]">
          <PostryLogo variant="lockup" tone="light" size={36} decorative />
        </div>
        {error ? (
          <p className="text-sm text-[#b42318]" data-testid="checkout-gate-error">Couldn't load your workspace. Refresh to retry.</p>
        ) : failed ? (
          <>
            <h1 className="text-2xl font-semibold text-[#1a1820]">Checkout didn't start</h1>
            <p className="mt-3 text-sm text-[#b42318]" data-testid="checkout-gate-error">{failed}</p>
            <button className="btn-primary mt-6 rounded-full" onClick={start} disabled={busy} data-testid="checkout-gate-retry">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Try checkout again
            </button>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#1a1820]" />
            <h1 className="mt-5 text-2xl font-semibold text-[#1a1820]">Start your $1 trial</h1>
            <p className="mt-2 text-sm text-[#4d4855]" data-testid="checkout-gate-status">{message}</p>
          </>
        )}
      </div>
    </div>
  );
}
