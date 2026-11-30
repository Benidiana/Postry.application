import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClerkProvider } from "@clerk/react";
import { AuthModeProvider } from "@/context/AuthMode";

const appearance = {
  variables: {
    colorPrimary: "#18181b",
    colorPrimaryForeground: "#FAF8F5",
    colorBackground: "#FFFDFB",
    colorForeground: "#18181b",
    colorInput: "#FFFFFF",
    colorInputForeground: "#18181b",
    colorBorder: "#E7DFD5",
    fontFamily: "'Plus Jakarta Sans', sans-serif",
    borderRadius: "0.6rem",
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
