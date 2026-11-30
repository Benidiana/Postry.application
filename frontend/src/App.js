import "@/App.css";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Show, SignIn, SignUp } from "@clerk/react";
import { Toaster } from "@/components/ui/sonner";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import { AssistantProvider, WorkspaceProvider } from "@/context/WorkspaceContext";
import AppShell from "@/components/shell/AppShell";
import Landing from "@/pages/Landing";
import FreeTool from "@/pages/FreeTool";
import Home from "@/pages/Home";
import Inbox from "@/pages/Inbox";
import Community from "@/pages/Community";
import Channels from "@/pages/Channels";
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

const AuthPage = ({ children }) => (
  <div className="flex min-h-screen bg-[#FAF8F5]">
    <div className="hidden w-[44%] flex-col justify-between border-r border-[#E7DFD5] bg-[#F4EFEA] p-12 lg:flex">
      <span className="font-serif text-2xl">Postry</span>
      <p className="max-w-sm font-serif text-4xl leading-tight text-[#18181b]">Your social presence, <em className="text-[#9E4A56]">written in your voice.</em></p>
      <span className="text-xs text-[#71717a]">Create · Refine · Organize · Schedule · Publish · Engage</span>
    </div>
    <div className="flex flex-1 items-center justify-center p-4">{children}</div>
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
          <Route path="/tools/:tool" element={<FreeTool />} />
          <Route path="/sign-in/*" element={<AuthRoute><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></AuthRoute>} />
          <Route path="/sign-up/*" element={<AuthRoute><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></AuthRoute>} />
          <Route element={<Protected><WorkspaceProvider><AssistantProvider><AppShell /></AssistantProvider></WorkspaceProvider></Protected>}>
            <Route path="/home" element={<Home />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/community" element={<Community />} />
            <Route path="/channels" element={<Channels />} />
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
        <Toaster position="bottom-right" toastOptions={{ style: { background: "#FFFDFB", border: "1px solid #EBE3DA", fontFamily: "'Plus Jakarta Sans'" } }} />
      </ClerkAuthProvider>
    </BrowserRouter>
  );
}

export default App;
