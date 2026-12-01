import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClerkProvider } from "@clerk/react";
import { AuthModeProvider } from "@/context/AuthMode";

const appearance = {
  variables: {
    colorPrimary: "#6e56cf",
    colorPrimaryForeground: "#f6f1ea",
    colorBackground: "#fffdfb",
    colorForeground: "#1a1820",
    colorInput: "#ffffff",
    colorInputForeground: "#1a1820",
    colorNeutral: "#4d4855",
    colorBorder: "#e3e0da",
    colorDanger: "#b42318",
    fontFamily: "'Instrument Sans', 'Plus Jakarta Sans', sans-serif",
    borderRadius: "0.75rem",
  },
  elements: {
    card: "shadow-[0_24px_60px_-30px_rgba(110,86,207,0.35)] border border-[#e3e0da]",
    headerTitle: "font-semibold tracking-tight text-[#1a1820]",
    headerSubtitle: "text-[#4d4855]",
    socialButtonsBlockButton: "border-[#e3e0da] hover:bg-[#f5f3ef]",
    formFieldInput: "border-[#e3e0da] focus:border-[#6e56cf] focus:ring-[#6e56cf]/20",
    formButtonPrimary: "bg-[#6e56cf] hover:bg-[#5b46b8] text-[#f6f1ea] shadow-none",
    footerActionLink: "text-[#6e56cf] hover:text-[#5b46b8]",
    identityPreviewEditButton: "text-[#6e56cf]",
  },
};

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "";

export default function ClerkAuthProvider({ children }) {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async (attempt = 0) => {
      try {
        const cfg = await (await fetch(`${BACKEND_URL}/api/clerk/config`)).json();
        if (process.env.NODE_ENV === "development") {
          if (cfg.dev) localStorage.setItem("postry.devAuth", "1");
          else localStorage.removeItem("postry.devAuth");
        }
        if (cfg.enabled || (process.env.NODE_ENV === "development" && cfg.dev)) return cancelled || setConfig(cfg);
      } catch {}
      if (cancelled) return;
      if (attempt >= 20) return setUnavailable(true);
      setTimeout(() => load(attempt + 1), 1500);
    };
    load();
    return () => { cancelled = true; };
  }, []);

  if (!config) return <AuthModeProvider dev={false} ready={unavailable} clerk={false}>{children}</AuthModeProvider>;
  if (process.env.NODE_ENV === "development" && config.dev) return <AuthModeProvider dev clerk={false}>{children}</AuthModeProvider>;
  return (
    <AuthModeProvider dev={false} clerk>
    <ClerkProvider
      publishableKey={config.publishable_key}
      proxyUrl={config.proxy_url || undefined}
      appearance={appearance}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      afterSignOutUrl="/"
    >
      {children}
    </ClerkProvider>
    </AuthModeProvider>
  );
}
