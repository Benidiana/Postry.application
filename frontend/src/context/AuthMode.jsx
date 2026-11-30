import { createContext, useContext, useEffect, useMemo, useState } from "react";

const AuthModeContext = createContext({ dev: false, ready: false, clerk: false, role: "owner", setRole: () => {} });

export const useAuthMode = () => useContext(AuthModeContext);

export function AuthModeProvider({ dev, ready = true, clerk = false, children }) {
  const devSession = process.env.NODE_ENV === "development" && !!dev;
  const [role, setRoleState] = useState("owner");
  const setRole = (next) => {
    if (process.env.NODE_ENV !== "development") return;
    localStorage.setItem("postry.devRole", next);
    setRoleState(next);
  };
  useEffect(() => {
    if (process.env.NODE_ENV === "development") setRoleState(localStorage.getItem("postry.devRole") || "owner");
  }, []);
  const value = useMemo(() => ({ dev: devSession, ready: !!ready, clerk: !!clerk, role: devSession ? role : "owner", setRole }), [devSession, ready, clerk, role]);
  return <AuthModeContext.Provider value={value}>{children}</AuthModeContext.Provider>;
}
