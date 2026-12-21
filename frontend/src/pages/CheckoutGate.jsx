import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { allowedRedirect } from "@/lib/redirect";
import {
  checkoutLookupKey,
  clearCheckoutIntent,
  hasExplicitCheckoutIntent,
  SELECT_PLAN_PATH,
} from "@/lib/checkoutIntent";
import { useWorkspace } from "@/context/WorkspaceContext";
import PostryLogo from "@/components/brand/PostryLogo";
import { checkoutGateAction } from "@/lib/onboarding";

export default function CheckoutGate() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { isOwner, isAdmin, loading, error } = useWorkspace();
  const [message, setMessage] = useState("Taking you to the $1 trial checkout…");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(true);

  const explicit = hasExplicitCheckoutIntent(params);

  const start = async () => {
    setBusy(true);
    setFailed("");
    setMessage("Taking you to the $1 trial checkout…");
    try {
      const { data: billing } = await api.get("/billing");
      const action = checkoutGateAction(billing, params);
      if (isAdmin || billing?.is_admin || action.type !== "checkout") {
        clearCheckoutIntent();
        nav(isAdmin || billing?.is_admin ? "/home" : action.path, { replace: true });
        return;
      }
      const intent = { plan: action.plan, interval: action.interval };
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
    if (!explicit || loading || error) return;
    start();
    // Start once the workspace session is ready and a plan was chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explicit, loading, error, isOwner, isAdmin, params]);

  if (!explicit) return <Navigate to={SELECT_PLAN_PATH} replace />;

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
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              <button className="btn-primary rounded-full" onClick={start} disabled={busy} data-testid="checkout-gate-retry">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Try checkout again
              </button>
              <button className="btn-secondary rounded-full" type="button" onClick={() => nav(SELECT_PLAN_PATH)} data-testid="checkout-gate-select-plan">
                Select a plan
              </button>
            </div>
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
