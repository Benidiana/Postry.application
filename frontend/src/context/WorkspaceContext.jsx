import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getWorkspaceId, setTokenGetter, setWorkspaceId } from "@/lib/api";
import { useAuthMode } from "@/context/AuthMode";

const WorkspaceCtx = createContext(null);

function WorkspaceInner({ getToken, children }) {
  const { dev, role: devRole } = useAuthMode();
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [current, setCurrent] = useState(getWorkspaceId());

  useEffect(() => {
    setTokenGetter(() => getToken());
    setReady(true);
  }, [getToken]);

  const scope = dev ? devRole : "clerk";
  const workspaces = useQuery({ queryKey: ["workspaces", scope], queryFn: () => api.get("/workspaces").then((r) => r.data), enabled: ready });
  const me = useQuery({ queryKey: ["me", current, scope], queryFn: () => api.get("/me").then((r) => r.data), enabled: ready });

  useEffect(() => {
    if (me.data && me.data.workspace_id !== current) {
      setWorkspaceId(me.data.workspace_id);
      setCurrent(me.data.workspace_id);
    }
  }, [me.data, current]);

  const switchWorkspace = useCallback((id) => {
    setWorkspaceId(id);
    setCurrent(id);
    qc.clear();
  }, [qc]);

  const value = useMemo(() => {
    const role = me.data?.role;
    return {
      me: me.data, role, canEdit: role === "owner" || role === "editor", isOwner: role === "owner",
      isAdmin: !!me.data?.is_admin,
      workspaces: workspaces.data || [], current: workspaces.data?.find((w) => w.id === current),
      switchWorkspace, loading: !me.data, error: me.error,
    };
  }, [me.data, me.error, workspaces.data, current, switchWorkspace]);

  return <WorkspaceCtx.Provider value={value}>{children}</WorkspaceCtx.Provider>;
}

function ClerkWorkspace({ children }) {
  const { getToken } = useAuth();
  return <WorkspaceInner getToken={getToken}>{children}</WorkspaceInner>;
}

function DevWorkspace({ children }) {
  const getToken = useCallback(async () => (process.env.NODE_ENV === "development" ? "dev" : null), []);
  return <WorkspaceInner getToken={getToken}>{children}</WorkspaceInner>;
}

export function WorkspaceProvider({ children }) {
  const { dev } = useAuthMode();
  if (process.env.NODE_ENV !== "development") return <ClerkWorkspace>{children}</ClerkWorkspace>;
  return dev ? <DevWorkspace>{children}</DevWorkspace> : <ClerkWorkspace>{children}</ClerkWorkspace>;
}

export const useWorkspace = () => useContext(WorkspaceCtx);

const AssistantCtx = createContext(null);

export function AssistantProvider({ children }) {
  const [open, setOpen] = useState(false);
  const [pageContext, setPageContext] = useState({ page: "", text: "", onInsert: null });
  const value = useMemo(() => ({ open, setOpen, pageContext, setPageContext }), [open, pageContext]);
  return <AssistantCtx.Provider value={value}>{children}</AssistantCtx.Provider>;
}

export const useAssistant = () => useContext(AssistantCtx);

// Lets a page share its current text and an insert handler with the assistant.
export function useAssistantContext(page, text, onInsert) {
  const { setPageContext } = useAssistant();
  const insertRef = useRef(onInsert);
  insertRef.current = onInsert;
  const hasInsert = !!onInsert;
  useEffect(() => {
    setPageContext({ page, text: text || "", onInsert: hasInsert ? (t) => insertRef.current?.(t) : null });
  }, [page, text, hasInsert, setPageContext]);
  useEffect(() => () => setPageContext({ page: "", text: "", onInsert: null }), [setPageContext]);
}
