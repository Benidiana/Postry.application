import { createContext, useContext, useMemo, useState } from "react";

const AuthModeContext = createContext({ dev: false, ready: false, clerk: false, role: "owner", setRole: () => {} });

export const useAuthMode = () => useContext(AuthModeContext);

export function AuthModeProvider({ dev, ready = true, clerk = false, children }) {
  const [role, setRoleState] = useState(() => localStorage.getItem("postry.devRole") || "owner");
  const setRole = (next) => {
    localStorage.setItem("postry.devRole", next);
    setRoleState(next);
  };
  const value = useMemo(() => ({ dev: !!dev, ready: !!ready, clerk: !!clerk, role: dev ? role : "owner", setRole }), [dev, ready, clerk, role]);
  return <AuthModeContext.Provider value={value}>{children}</AuthModeContext.Provider>;
}
