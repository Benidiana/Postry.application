import { createContext, useContext, useMemo, useState } from "react";

const AuthModeContext = createContext({ dev: false, role: "owner", setRole: () => {} });

export const useAuthMode = () => useContext(AuthModeContext);

export function AuthModeProvider({ dev, children }) {
  const [role, setRoleState] = useState(() => localStorage.getItem("postry.devRole") || "owner");
  const setRole = (next) => {
    localStorage.setItem("postry.devRole", next);
    setRoleState(next);
  };
  const value = useMemo(() => ({ dev: !!dev, role: dev ? role : "owner", setRole }), [dev, role]);
  return <AuthModeContext.Provider value={value}>{children}</AuthModeContext.Provider>;
}
