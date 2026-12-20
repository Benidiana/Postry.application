import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bot, Loader2, Plug, Send, Unplug, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { PLATFORM_META } from "@/lib/constants";
import { usePlatforms, useRefresh } from "@/lib/queries";
import { LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace } from "@/context/WorkspaceContext";
import { allowedRedirect } from "@/lib/redirect";
import { cn } from "@/lib/utils";

const NO_ACCOUNTS = [];

const LEVELS = [
  { id: "assist", label: "Assist", hint: "Drafts and times wait for your approval." },
  { id: "copilot", label: "Co-pilot", hint: "Not on Starter, Pro, or Team. Assist drafts and waits for approval." },
  { id: "handover", label: "Full hand-over", hint: "Managed plan only. Same rules as Co-pilot, and a failed rule still stops it." },
];

const emptyForm = {
  autonomy: "assist",
  avoid: "",
  banned: "",
  max_per_day: 3,
  max_per_week: 14,
  quiet_start: "",
  quiet_end: "",
  paused: false,
  group_id: "",
};

function splitList(value) {
  return value.split(",").map((part) => part.trim()).filter(Boolean);
}

function formFrom(account) {
  const g = account?.guardrails || {};
  return {
    autonomy: account?.autonomy || "assist",
    avoid: (g.avoid_topics || []).join(", "),
    banned: (g.banned_words || []).join(", "),
    max_per_day: g.max_per_day ?? 3,
    max_per_week: g.max_per_week ?? 14,
    quiet_start: g.quiet_start || "",
    quiet_end: g.quiet_end || "",
    paused: !!g.paused,
    group_id: account?.group_id || "",
  };
}

function AccountAssistant({
  open, setOpen, selected, assistantOn, messages, chatInput, setChatInput, sendChat, decide, canEdit,
}) {
  const wrapRef = useRef(null);
  const bubbleRef = useRef(null);
  const inputRef = useRef(null);
  const logRef = useRef(null);
  const pending = messages.reduce((count, message) => count + (message.actions || []).filter((action) => action.status === "pending").length, 0);

  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      bubbleRef.current?.focus();
    };
    const onPointer = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open, setOpen]);

  useEffect(() => {
    if (open && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [open, messages]);

  const close = () => { setOpen(false); bubbleRef.current?.focus(); };

  return createPortal(
    <div className="acct-bot" ref={wrapRef}>
      <section className="acct-bot-panel" id="accounts-chat" hidden={!open} data-testid="accounts-chat" aria-label="Account assistant">
        <div className="flex items-start gap-3 px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-[#f6f0e6]">Assistant</div>
            <p className="text-[12px] leading-snug text-[#f3c9b5]" data-testid="accounts-chat-scope">
              {selected.length ? `Talking about ${selected.length} selected account${selected.length === 1 ? "" : "s"}.` : "Select one or more accounts to include them."}
              {" "}{assistantOn ? "Grok can draft and propose. Assist still needs Approve." : "Grok is off until GROK_API_KEY is set."}
            </p>
          </div>
          <button type="button" className="grid h-8 w-8 place-items-center rounded-full text-[#f6f0e6] hover:bg-white/10" onClick={close} aria-label="Close assistant" data-testid="accounts-chat-close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="acct-bot-log" ref={logRef} data-testid="accounts-chat-log">
          {!messages.length && <p className="text-[13px] text-[#f3c9b5]">Ask for a draft or a time. Nothing is scheduled until you approve it, unless Co-pilot clears the rules.</p>}
          {messages.map((message, index) => (
            <div key={message.id || `${message.role}-${index}`} className={cn("acct-bot-msg", message.role === "user" ? "is-user" : "is-assistant")} data-testid={`accounts-chat-${message.role}`}>
              {message.text}
              {(message.actions || []).map((action) => (
                <div key={action.id} className="acct-bot-action" data-testid={`agent-action-${action.id}`}>
                  <p>{action.summary}</p>
                  <p className="mt-1 text-[11px] uppercase tracking-wider text-[#f3c9b5]">{action.status}</p>
                  {action.status === "pending" && canEdit && (
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="rounded-full bg-[#f6f0e6] px-3 py-1.5 text-[12px] font-semibold text-[#17112e]" disabled={decide.isPending} onClick={() => decide.mutate({ id: action.id, op: "approve" })} data-testid={`agent-approve-${action.id}`}>Approve</button>
                      <button type="button" className="rounded-full border border-[#f3c9b5] px-3 py-1.5 text-[12px] font-semibold text-[#f6f0e6]" disabled={decide.isPending} onClick={() => decide.mutate({ id: action.id, op: "reject" })} data-testid={`agent-reject-${action.id}`}>Reject</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
        <form className="flex gap-2 border-t border-[#f3c9b5]/30 p-3" onSubmit={(e) => { e.preventDefault(); if (chatInput.trim() && selected.length) sendChat.mutate(chatInput.trim()); }}>
          <input className="acct-bot-input" ref={inputRef} value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder={selected.length ? "Ask about these accounts" : "Select accounts first"} disabled={!selected.length || sendChat.isPending} data-testid="accounts-chat-input" />
          <button className="acct-bot-send" type="submit" disabled={!selected.length || !chatInput.trim() || sendChat.isPending} data-testid="accounts-chat-send" aria-label="Send">
            {sendChat.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </section>
      <button
        type="button"
        ref={bubbleRef}
        className="acct-bot-launch"
        aria-expanded={open}
        aria-controls="accounts-chat"
        onClick={() => setOpen((value) => !value)}
        data-testid="accounts-assistant-bubble"
      >
        <Bot className="h-6 w-6" strokeWidth={1.7} />
        <span className="sr-only">{open ? "Close account assistant" : "Open account assistant"}</span>
        {pending > 0 && <span className="acct-bot-dot">{pending}</span>}
      </button>
    </div>,
    document.body,
  );
}

function MastodonDialog({ open, setOpen, onDone }) {
  const [instance, setInstance] = useState("mastodon.social");
  const connect = useMutation({
    mutationFn: () => api.post("/channels/mastodon/oauth/start", { instance }, { params: { next: "/accounts" } }).then((r) => r.data),
    onSuccess: (data) => {
      const href = allowedRedirect(data.url);
      if (!href) { toast.error("That sign-in link is not from a known network."); return; }
      window.location.assign(href);
    },
    onError: (e) => toast.error(errorMessage(e, "Mastodon connection failed")),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="border-[#ececee] bg-white" data-testid="accounts-mastodon-dialog">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Connect a Mastodon account</DialogTitle>
          <DialogDescription>
            Enter the instance, then sign in on that server. A second account is added beside the first.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); connect.mutate(); }}>
          <input className="field" placeholder="mastodon.social" value={instance} onChange={(e) => setInstance(e.target.value)} data-testid="accounts-mastodon-instance" />
          <button className="btn-primary w-full justify-center" type="submit" disabled={!instance.trim() || connect.isPending} data-testid="accounts-mastodon-submit">
            {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Continue to Mastodon
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BlueskyDialog({ open, setOpen, onDone }) {
  const [handle, setHandle] = useState("");
  const [pw, setPw] = useState("");
  const connect = useMutation({
    mutationFn: () => api.post("/channels/bluesky", { handle, app_password: pw }),
    onSuccess: () => { toast.success("Bluesky connected"); setOpen(false); setPw(""); onDone(); },
    onError: (e) => toast.error(errorMessage(e, "Bluesky connection failed")),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="border-[#ececee] bg-white" data-testid="accounts-bluesky-dialog">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Connect another Bluesky account</DialogTitle>
          <DialogDescription>
            Use an app password from Bluesky settings. A second handle is added beside the first. It does not replace it.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); connect.mutate(); }}>
          <input className="field" placeholder="yourname.bsky.social" value={handle} onChange={(e) => setHandle(e.target.value)} data-testid="accounts-bluesky-handle" />
          <input className="field" type="password" placeholder="app password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="accounts-bluesky-password" />
          <button className="btn-primary w-full justify-center" type="submit" disabled={!handle.trim() || !pw.trim() || connect.isPending} data-testid="accounts-bluesky-submit">
            {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Connect
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AutomatedAccounts() {
  const { canEdit } = useWorkspace();
  const refresh = useRefresh();
  const { data: platforms = [] } = usePlatforms();
  const registry = useQuery({ queryKey: ["accounts"], queryFn: () => api.get("/accounts").then((r) => r.data) });
  const automations = useQuery({ queryKey: ["account-automations"], queryFn: () => api.get("/accounts/automations").then((r) => r.data) });
  const [params] = useSearchParams();
  const [bsky, setBsky] = useState(false);
  const [masto, setMasto] = useState(false);
  const [groupFilter, setGroupFilter] = useState("all");
  const [selected, setSelected] = useState([]);
  const [focusedId, setFocusedId] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [newGroup, setNewGroup] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [chatOpen, setChatOpen] = useState(false);

  useEffect(() => {
    if (params.get("oauth") === "connected") toast.success("Account connected");
    if (params.get("oauth") === "failed") toast.error("Connection was cancelled or failed");
  }, [params]);

  const accounts = registry.data?.accounts ?? NO_ACCOUNTS
  const groups = registry.data?.groups || [];
  const handover = !!registry.data?.entitlements?.handover;
  const copilot = !!registry.data?.entitlements?.copilot;
  const adminAccess = !!registry.data?.entitlements?.is_admin;
  const assistantOn = !!registry.data?.assistant?.configured;
  const groupName = Object.fromEntries(groups.map((g) => [g.id, g.name]));

  const visible = useMemo(() => accounts.filter((account) => {
    if (groupFilter === "all") return true;
    if (groupFilter === "ungrouped") return !account.group_id;
    return account.group_id === groupFilter;
  }), [accounts, groupFilter]);

  const focused = accounts.find((account) => account.id === focusedId) || null;

  useEffect(() => {
    if (!focusedId && accounts[0]) setFocusedId(accounts[0].id);
  }, [accounts, focusedId]);

  useEffect(() => {
    if (focused) setForm(formFrom(focused));
  }, [focused]);

  const done = () => refresh("accounts", "channels", "overview");

  const startOauth = useMutation({
    mutationFn: (platform) => api.post(`/channels/${platform}/oauth/start`, null, { params: { next: "/accounts" } }).then((r) => r.data),
    onSuccess: (data) => {
      const next = allowedRedirect(data.url);
      if (!next) { toast.error("That sign-in link is not from a known network."); return; }
      window.location.assign(next);
    },
    onError: (e, platform) => {
      if (e.response?.status === 412) {
        const detail = e.response.data?.detail;
        const env = (detail?.required_env || []).join(" and ");
        toast.error(platform === "youtube"
          ? "YouTube is not ready to connect yet."
          : `${PLATFORM_META[platform]?.name || "This network"} is not ready to connect yet.`);
        return;
      }
      toast.error(errorMessage(e, "This network needs a developer app on the server first."));
    },
  });

  const addGroup = useMutation({
    mutationFn: () => api.post("/accounts/groups", { name: newGroup.trim() }),
    onSuccess: () => { setNewGroup(""); toast.success("Group created"); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const save = useMutation({
    mutationFn: async () => {
      await api.put(`/accounts/${focused.id}/group`, { group_id: form.group_id || null });
      return api.put(`/accounts/${focused.id}/settings`, {
        autonomy: form.autonomy,
        guardrails: {
          avoid_topics: splitList(form.avoid),
          banned_words: splitList(form.banned),
          max_per_day: Number(form.max_per_day),
          max_per_week: Number(form.max_per_week),
          quiet_start: form.quiet_start,
          quiet_end: form.quiet_end,
          paused: form.paused,
        },
      });
    },
    onSuccess: () => { toast.success("Rules saved"); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const disconnect = useMutation({
    mutationFn: (id) => api.delete(`/channels/${id}`),
    onSuccess: () => { toast.success("Account disconnected"); setFocusedId(""); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const refreshAutomations = () => automations.refetch();
  const toggleAutomation = useMutation({
    mutationFn: ({ key, connected }) => api.post(`/accounts/automations/${key}/${connected ? "disconnect" : "connect"}`).then((r) => r.data),
    onSuccess: () => refreshAutomations(),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const decideDraft = useMutation({
    mutationFn: ({ id, op }) => api.post(`/accounts/automations/posts/${id}/${op}`).then((r) => r.data),
    onSuccess: () => { refreshAutomations(); refresh("posts"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const decideReply = useMutation({
    mutationFn: ({ id, op }) => api.post(`/accounts/automations/replies/${id}/${op}`).then((r) => r.data),
    onSuccess: () => refreshAutomations(),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const check = useMutation({
    mutationFn: (id) => api.post(`/channels/${id}/sync`),
    onSuccess: () => { toast.success("Connection checked"); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const threadKey = selected.slice().sort().join(",");
  const history = useQuery({
    queryKey: ["account-assistant", threadKey],
    queryFn: () => api.get("/accounts/assistant/history", { params: { account_ids: threadKey } }).then((r) => r.data),
    enabled: selected.length > 0,
  });
  useEffect(() => {
    setMessages(threadKey ? (history.data || []) : []);
  }, [history.data, threadKey]);

  const sendChat = useMutation({
    mutationFn: (message) => api.post("/accounts/assistant", { message, account_ids: selected }).then((r) => r.data),
    onSuccess: (data, message) => {
      setChatInput("");
      if (data?.reply) {
        setMessages((curr) => [
          ...curr,
          { role: "user", text: message, actions: [] },
          { role: "assistant", text: data.reply, actions: data.actions || [] },
        ]);
      }
      history.refetch();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const decide = useMutation({
    mutationFn: ({ id, op }) => api.post(`/accounts/actions/${id}/${op}`),
    onSuccess: (_data, vars) => {
      toast.success(vars.op === "approve" ? "Approved" : "Declined");
      history.refetch();
      refresh("posts", "overview");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const toggle = (id) => setSelected((curr) => (curr.includes(id) ? curr.filter((item) => item !== id) : [...curr, id]));
  const selectVisible = () => setSelected(visible.map((account) => account.id));

  const connectPlatform = (platform) => {
    if (platform.connect === "app_password") setBsky(true);
    else if (platform.connect === "mastodon") setMasto(true);
    else startOauth.mutate(platform.key);
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="accounts-page">
      <PageHeader
        eyebrow="Social Studio"
        title="Automated Accounts"
        description="Every connected account in one place. Open the assistant bubble to draft or schedule. Assist waits for your approval. Co-pilot can send when the saved rules pass."
      >
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {platforms.map((platform) => (
              <button key={platform.key} className="btn-secondary" disabled={startOauth.isPending} onClick={() => connectPlatform(platform)} data-testid={`accounts-connect-${platform.key}`}>
                <Plug className="h-3.5 w-3.5" /> {platform.name}
              </button>
            ))}
          </div>
        )}
      </PageHeader>
      {platforms.some((p) => p.key === "youtube" && !p.configured) && (
        <p className="mb-6 text-[13px] text-[#71717a]" data-testid="accounts-youtube-unconfigured">
          YouTube is not ready to connect yet.
        </p>
      )}

      <section className="mb-6" data-testid="ready-automations">
        <div className="mb-3">
          <h2 className="text-sm font-semibold">Ready-made automations</h2>
          <p className="text-[13px] text-[#71717a]">Connect one to turn it on. Every network uses this same path, including TikTok and YouTube. A channel that is not connected yet stays waiting, and the automation starts for it as soon as it is connected. Drafts and replies still wait for your approval.</p>
        </div>
        {automations.isLoading ? <LoadingRows /> : (
          <div className="grid gap-3 md:grid-cols-2">
            {(automations.data?.automations || []).map((item) => (
              <article key={item.key} className="rounded-xl border border-[#ececee] bg-white p-4" data-testid={`automation-${item.key}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold">{item.name}</h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-[#52525b]">{item.summary}</p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      className={item.connected ? "btn-secondary shrink-0" : "btn-primary shrink-0"}
                      disabled={toggleAutomation.isPending}
                      onClick={() => toggleAutomation.mutate({ key: item.key, connected: item.connected })}
                      data-testid={`automation-toggle-${item.key}`}
                    >
                      {item.connected ? "Disconnect" : "Connect"}
                    </button>
                  )}
                </div>
                <p className="mt-3 text-[12px] text-[#71717a]" data-testid={`automation-status-${item.key}`}>
                  {item.connected ? (item.note || (item.status === "waiting" ? "Waiting for a channel to be connected." : "On for connected accounts.")) : "Off"}
                </p>
                {item.connected && item.waiting_for?.length ? (
                  <p className="mt-1 text-[12px] text-[#71717a]" data-testid={`automation-waiting-${item.key}`}>Still waiting for {item.waiting_for.join(", ")}.</p>
                ) : null}
                {item.key === "weekly_drafts" || item.key === "fresh_version" ? (
                  <div className="mt-3 space-y-2">
                    {(automations.data?.pending_posts || []).filter((post) => post.automation === item.key).map((post) => (
                      <div key={post.id} className="rounded-lg border border-[#f4f4f5] p-2 text-[13px]" data-testid={`automation-draft-${post.id}`}>
                        <p>{post.caption}</p>
                        {canEdit && (
                          <div className="mt-2 flex gap-2">
                            <button type="button" className="btn-primary" disabled={decideDraft.isPending} onClick={() => decideDraft.mutate({ id: post.id, op: "approve" })}>Approve</button>
                            <button type="button" className="btn-secondary" disabled={decideDraft.isPending} onClick={() => decideDraft.mutate({ id: post.id, op: "reject" })}>Reject</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
                {item.key === "mention_replies" ? (
                  <div className="mt-3 space-y-2">
                    {(automations.data?.pending_replies || []).map((reply) => (
                      <div key={reply.id} className="rounded-lg border border-[#f4f4f5] p-2 text-[13px]" data-testid={`automation-reply-${reply.id}`}>
                        <p className="text-[#71717a]">{reply.text}</p>
                        <p className="mt-1">{reply.reply_draft}</p>
                        {canEdit && (
                          <div className="mt-2 flex gap-2">
                            <button type="button" className="btn-primary" disabled={decideReply.isPending} onClick={() => decideReply.mutate({ id: reply.id, op: "approve" })}>Approve</button>
                            <button type="button" className="btn-secondary" disabled={decideReply.isPending} onClick={() => decideReply.mutate({ id: reply.id, op: "reject" })}>Reject</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      {registry.isLoading ? <LoadingRows /> : registry.isError ? (
        <p className="text-sm text-[#71717a]" data-testid="accounts-error">{errorMessage(registry.error, "Could not load accounts")}</p>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
          <section className="overflow-hidden rounded-xl border border-[#ececee] bg-white" data-testid="accounts-list">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#f4f4f5] px-4 py-3">
              <button type="button" className={cn("rounded-full px-3 py-1 text-[12px]", groupFilter === "all" ? "bg-[#18181b] text-white" : "bg-[#f4f4f5] text-[#3f3f46]")} onClick={() => setGroupFilter("all")} data-testid="accounts-filter-all">All {accounts.length}</button>
              <button type="button" className={cn("rounded-full px-3 py-1 text-[12px]", groupFilter === "ungrouped" ? "bg-[#18181b] text-white" : "bg-[#f4f4f5] text-[#3f3f46]")} onClick={() => setGroupFilter("ungrouped")} data-testid="accounts-filter-ungrouped">Ungrouped</button>
              {groups.map((group) => (
                <button key={group.id} type="button" className={cn("rounded-full px-3 py-1 text-[12px]", groupFilter === group.id ? "bg-[#18181b] text-white" : "bg-[#f4f4f5] text-[#3f3f46]")} onClick={() => setGroupFilter(group.id)} data-testid={`accounts-filter-${group.id}`}>{group.name}</button>
              ))}
              <button type="button" className="ml-auto text-[12px] text-[#4c3f91]" onClick={selectVisible} data-testid="accounts-select-visible">Select these</button>
            </div>
            {canEdit && (
              <form className="flex gap-2 border-b border-[#f4f4f5] px-4 py-3" onSubmit={(e) => { e.preventDefault(); addGroup.mutate(); }}>
                <input className="field" placeholder="New group, for example a client name" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} data-testid="accounts-group-name" />
                <button className="btn-secondary shrink-0" type="submit" disabled={!newGroup.trim() || addGroup.isPending} data-testid="accounts-group-create">Add group</button>
              </form>
            )}
            {!visible.length ? (
              <p className="px-4 py-8 text-sm text-[#71717a]" data-testid="accounts-empty">No accounts in this group yet. Connect one above. Sample accounts are labelled and are not sent to a network.</p>
            ) : visible.map((account) => (
              <div key={account.id} className={cn("flex items-center gap-3 border-b border-[#f4f4f5] px-4 py-3 last:border-0", focusedId === account.id && "bg-[#fafafa]")} data-testid={`account-row-${account.id}`}>
                <input type="checkbox" className="h-4 w-4" checked={selected.includes(account.id)} onChange={() => toggle(account.id)} aria-label={`Include ${account.display_name}`} data-testid={`account-check-${account.id}`} />
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setFocusedId(account.id)} data-testid={`account-open-${account.id}`}>
                  <PlatformGlyph platform={account.platform} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <span className="truncate">{account.display_name}</span>
                      <SampleBadge show={account.is_sample} />
                    </span>
                    <span className="block truncate text-xs text-[#71717a]">
                      {account.handle} · {PLATFORM_META[account.platform]?.name} · {account.group_id ? groupName[account.group_id] : "No group"}
                      {account.can_publish ? " · can publish" : " · cannot publish yet"}
                      {account.can_reply ? " · can reply" : account.reply_note ? " · replies unavailable" : ""}
                    </span>
                  </span>
                  <StatusPill status={account.health} testId={`account-health-${account.id}`} />
                </button>
              </div>
            ))}
          </section>

          <div className="space-y-4">
            <section className="rounded-xl border border-[#ececee] bg-white p-4" data-testid="account-settings">
              {!focused ? (
                <p className="text-sm text-[#71717a]">Select an account to see its status and rules.</p>
              ) : (
                <>
                  <div className="mb-4 flex items-start gap-3">
                    <PlatformGlyph platform={focused.platform} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold">{focused.display_name}</div>
                      <p className="text-xs text-[#71717a]" data-testid="account-publish-reason">{focused.publish_reason}</p>
                    </div>
                  </div>
                  {canEdit && (
                    <div className="mb-4 flex gap-2">
                      <button className="btn-ghost" onClick={() => check.mutate(focused.id)} data-testid="account-check-connection">Check</button>
                      {(focused.health === "needs_reauth" || focused.health === "expired") && (
                        <button className="btn-secondary" onClick={() => connectPlatform(platforms.find((p) => p.key === focused.platform) || { key: focused.platform, connect: focused.platform === "bluesky" ? "app_password" : focused.platform === "mastodon" ? "mastodon" : "oauth" })} data-testid="account-reconnect">Reconnect</button>
                      )}
                      <button className="btn-ghost" onClick={() => disconnect.mutate(focused.id)} data-testid="account-disconnect"><Unplug className="h-3.5 w-3.5" /> Disconnect</button>
                    </div>
                  )}
                  <fieldset className="space-y-2" disabled={!canEdit}>
                    <legend className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">Autonomy</legend>
                    {LEVELS.map((level) => {
                      const locked = (level.id === "handover" && !handover) || (level.id === "copilot" && !copilot);
                      const hint = locked
                        ? (level.id === "copilot" ? "Not on this plan. Assist drafts and waits for your approval." : "Not on this plan. Full hand-over stays locked.")
                        : (adminAccess && level.id !== "assist" ? "Included with admin access." : level.hint);
                      return (
                        <label key={level.id} className={cn("flex items-start gap-2 rounded-lg border px-3 py-2", form.autonomy === level.id ? "border-[#18181b]" : "border-[#ececee]", locked && "opacity-60")}>
                          <input
                            type="radio"
                            name="autonomy"
                            className="mt-1"
                            checked={form.autonomy === level.id}
                            disabled={locked}
                            onChange={() => setForm((curr) => ({ ...curr, autonomy: level.id }))}
                            data-testid={`autonomy-${level.id}`}
                          />
                          <span>
                            <span className="block text-sm font-medium">{level.label}</span>
                            <span className="block text-[12px] text-[#71717a]">{hint}</span>
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                  <div className="mt-4 space-y-3">
                    <label className="block text-[12px] text-[#71717a]">Group
                      <select className="field mt-1" value={form.group_id} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, group_id: e.target.value }))} data-testid="account-group-select">
                        <option value="">No group</option>
                        {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                      </select>
                    </label>
                    <label className="block text-[12px] text-[#71717a]">Topics to avoid
                      <input className="field mt-1" value={form.avoid} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, avoid: e.target.value }))} placeholder="politics, competitors" data-testid="guardrail-topics" />
                    </label>
                    <label className="block text-[12px] text-[#71717a]">Banned words
                      <input className="field mt-1" value={form.banned} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, banned: e.target.value }))} placeholder="cheap, guaranteed" data-testid="guardrail-banned" />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block text-[12px] text-[#71717a]">Max per day
                        <input className="field mt-1" type="number" min="0" max="24" value={form.max_per_day} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, max_per_day: e.target.value }))} data-testid="guardrail-day" />
                      </label>
                      <label className="block text-[12px] text-[#71717a]">Max per week
                        <input className="field mt-1" type="number" min="0" max="100" value={form.max_per_week} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, max_per_week: e.target.value }))} data-testid="guardrail-week" />
                      </label>
                      <label className="block text-[12px] text-[#71717a]">Quiet from
                        <input className="field mt-1" type="time" value={form.quiet_start} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, quiet_start: e.target.value }))} data-testid="guardrail-quiet-start" />
                      </label>
                      <label className="block text-[12px] text-[#71717a]">Quiet until
                        <input className="field mt-1" type="time" value={form.quiet_end} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, quiet_end: e.target.value }))} data-testid="guardrail-quiet-end" />
                      </label>
                    </div>
                    <label className="flex items-center gap-2 text-[13px] text-[#3f3f46]">
                      <input type="checkbox" checked={form.paused} disabled={!canEdit} onChange={(e) => setForm((curr) => ({ ...curr, paused: e.target.checked }))} data-testid="guardrail-paused" />
                      Pause this account’s future assistant
                    </label>
                    {canEdit && (
                      <button className="btn-primary w-full justify-center" disabled={save.isPending} onClick={() => save.mutate()} data-testid="account-settings-save">
                        {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save rules
                      </button>
                    )}
                    <p className="text-[11px] leading-relaxed text-[#a1a1aa]">
                      Assist is included
                      {registry.data?.entitlements?.assist_turns != null ? ` · ${registry.data.entitlements.assist_turns_used || 0} of ${registry.data.entitlements.assist_turns} turns used this month` : ""}.
                      {" "}{adminAccess || (copilot && handover) ? "Co-pilot and Full hand-over are available on this account." : "Co-pilot and Full hand-over are not on Starter, Pro, or Team."}
                    </p>
                  </div>
                </>
              )}
            </section>

          </div>
        </div>
      )}
      <AccountAssistant
        open={chatOpen}
        setOpen={setChatOpen}
        selected={selected}
        assistantOn={assistantOn}
        messages={messages}
        chatInput={chatInput}
        setChatInput={setChatInput}
        sendChat={sendChat}
        decide={decide}
        canEdit={canEdit}
      />
      <BlueskyDialog open={bsky} setOpen={setBsky} onDone={done} />
      <MastodonDialog open={masto} setOpen={setMasto} onDone={done} />
    </div>
  );
}
