import "@/App.css";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Show, SignIn, SignUp } from "@clerk/react";
import { Toaster } from "@/components/ui/sonner";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import { AssistantProvider, WorkspaceProvider } from "@/context/WorkspaceContext";
import AppShell from "@/components/shell/AppShell";
import Landing from "@/pages/Landing";
import Legal from "@/pages/Legal";
import RadarTool from "@/pages/RadarTool";
import MagicLinkSent from "@/pages/MagicLinkSent";
import Home from "@/pages/Home";
import Inbox from "@/pages/Inbox";
import Community from "@/pages/Community";
import Channels from "@/pages/Channels";
import AutomatedAccounts from "@/pages/AutomatedAccounts";
import Feed from "@/pages/Feed";
import Writer from "@/pages/Writer";
import BrandVoice from "@/pages/BrandVoice";
import Repurpose from "@/pages/Repurpose";
import Library from "@/pages/Library";
import CalendarPage from "@/pages/Calendar";
import Studio from "@/pages/Studio";
import Queue from "@/pages/Queue";
import Settings from "@/pages/Settings";
import Licenses from "@/pages/Licenses";
import Viral from "@/pages/Viral";
import Weekly from "@/pages/Weekly";
import Approvals from "@/pages/Approvals";
import Billing, { PaymentResult } from "@/pages/Billing";
import { useAuthMode } from "@/context/AuthMode";
import PostryLogo from "@/components/brand/PostryLogo";

const AuthPage = ({ children }) => (
  <div className="flex min-h-screen bg-[#f5f3ef]">
    <div className="relative hidden w-[44%] overflow-hidden border-r border-[#e3e0da] lg:flex lg:flex-col lg:justify-between p-12"
      style={{ background: "linear-gradient(155deg, #241a35 0%, #4a3d78 48%, #6e56cf 100%)" }}>
      <div className="pointer-events-none absolute -right-16 top-24 h-64 w-64 rounded-full bg-[#f6f1ea]/10 blur-3xl" />
      <div className="pointer-events-none absolute -left-10 bottom-20 h-48 w-48 rounded-full bg-[#5b46b8]/40 blur-2xl" />
      <a href="/welcome.html" aria-label="Postry home" className="relative text-[#f6f1ea]">
        <PostryLogo variant="lockup" tone="dark" size={40} decorative />
      </a>
      <p className="relative max-w-sm font-serif text-4xl leading-tight text-[#f6f1ea]">
        Your social presence, <em className="italic text-[#f6f1ea]/85">written in your voice.</em>
      </p>
      <span className="relative text-xs font-medium tracking-wide text-[#f6f1ea]/70">Create · Refine · Organize · Schedule · Publish · Engage</span>
    </div>
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-4 sm:p-8">
      <a href="/welcome.html" aria-label="Postry home" className="text-[#1a1820] lg:hidden">
        <PostryLogo variant="lockup" tone="light" size={36} decorative />
      </a>
      {children}
    </div>
  </div>
);

const Gate = ({ when, children }) => {
  const { dev, ready, clerk } = useAuthMode();
  if (!ready) return null;
  if (dev) return when === "signed-in" ? children : null;
  if (!clerk) return when === "signed-out" ? children : null;
  return <Show when={when}>{children}</Show>;
};

const Protected = ({ children }) => (
  <>
    <Gate when="signed-in">{children}</Gate>
    <Gate when="signed-out"><Navigate to="/" replace /></Gate>
  </>
);

const Root = () => {
  const { dev, ready, clerk } = useAuthMode();
  // The local session is always signed in, so a redirect here hid the marketing page.
  if (!ready || dev || !clerk) return <Landing />;
  return (
    <>
      {/* Signed-in users land in the workspace from `/`. Marketing lives at `/welcome`. */}
      <Gate when="signed-in"><Navigate to="/home" replace /></Gate>
      <Gate when="signed-out"><Landing /></Gate>
    </>
  );
};

const AuthRoute = ({ children }) => {
  const { dev, ready } = useAuthMode();
  if (!ready) return null;
  if (dev) return <Navigate to="/home" replace />;
  return <AuthPage>{children}</AuthPage>;
};

function App() {
  return (
    <BrowserRouter>
      <ClerkAuthProvider>
        <Routes>
          <Route path="/" element={<Root />} />
          <Route path="/welcome" element={<Landing />} />
          <Route path="/privacy" element={<Legal kind="privacy" />} />
          <Route path="/terms" element={<Legal kind="terms" />} />
          <Route path="/radar/:tool" element={<RadarTool />} />
          <Route path="/radar" element={<Navigate to="/radar/listening" replace />} />
          <Route path="/tools/*" element={<Navigate to="/radar/listening" replace />} />
          <Route path="/magic-link-sent" element={<MagicLinkSent />} />
          <Route path="/sign-in/check-email" element={<MagicLinkSent />} />
          <Route path="/sign-in/*" element={<AuthRoute><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></AuthRoute>} />
          <Route path="/sign-up/*" element={<AuthRoute><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></AuthRoute>} />
          <Route element={<Protected><WorkspaceProvider><AssistantProvider><AppShell /></AssistantProvider></WorkspaceProvider></Protected>}>
            <Route path="/home" element={<Home />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/community" element={<Community />} />
            <Route path="/channels" element={<Channels />} />
            <Route path="/accounts" element={<AutomatedAccounts />} />
            <Route path="/feed" element={<Feed />} />
            <Route path="/writer" element={<Writer />} />
            <Route path="/voice" element={<BrandVoice />} />
            <Route path="/repurpose" element={<Repurpose />} />
            <Route path="/viral" element={<Viral />} />
            <Route path="/weekly" element={<Weekly />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="/payment/success" element={<PaymentResult />} />
            <Route path="/payment/cancel" element={<PaymentResult cancelled />} />
            <Route path="/library" element={<Library />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/studio" element={<Studio />} />
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/queue" element={<Queue />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/licenses" element={<Licenses />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <Toaster position="bottom-right" />
      </ClerkAuthProvider>
    </BrowserRouter>
  );
}

export default App;
