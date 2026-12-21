import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Plus, Trash2, UserPlus } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo } from "@/lib/constants";
import { useAIStatus, useRefresh } from "@/lib/queries";
import { LoadingRows, PageHeader } from "@/components/common";
import { useWorkspace } from "@/context/WorkspaceContext";
import { useBilling } from "@/pages/Billing";
import { planByKey } from "@/lib/plans";
import { ONBOARDING_CADENCES, ONBOARDING_GOALS, ONBOARDING_INTERESTS, ONBOARDING_PLATFORMS, ONBOARDING_ROLES, ONBOARDING_TONES, labelFor } from "@/lib/onboarding";

const Block = ({ title, desc, children, testId }) => (
  <section className="grid gap-4 border-b border-[#ececee] py-8 md:grid-cols-[240px_1fr]" data-testid={testId}>
    <div><h2 className="text-[15px] font-semibold">{title}</h2>{desc && <p className="mt-1 text-xs leading-relaxed text-[#71717a]">{desc}</p>}</div>
    <div>{children}</div>
  </section>
);

function NewWorkspace() {
  const { switchWorkspace, isAdmin } = useWorkspace();
  const refresh = useRefresh();
  const [name, setName] = useState("");
  const [sample, setSample] = useState(false);
  const create = useMutation({
    mutationFn: () => api.post("/workspaces", { name, with_sample: sample }).then((r) => r.data),
    onSuccess: (ws) => { toast.success(`${ws.name} created`); refresh("workspaces"); switchWorkspace(ws.id); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Block title="New workspace" desc={isAdmin ? "A separate brand or client. Admin access includes unlimited workspaces." : "A separate brand or client. Starter, Pro and Team include 1 workspace — extras need an upgrade."} testId="settings-new-workspace">
      <div className="flex flex-wrap items-center gap-2">
        <input className="field max-w-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="Workspace name" data-testid="settings-new-workspace-input" />
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} data-testid="settings-new-workspace-sample" /> Include sample data</label>
        <button className="btn-primary" disabled={!name.trim() || create.isPending} onClick={() => create.mutate()} data-testid="settings-new-workspace-button"><Plus className="h-3.5 w-3.5" /> Create</button>
      </div>
    </Block>
  );
}

export default function Settings() {
  const [params] = useSearchParams();
  const { isOwner, me, isAdmin } = useWorkspace();
  const refresh = useRefresh();
  const { data: ws, isLoading } = useQuery({ queryKey: ["workspace"], queryFn: () => api.get("/workspace").then((r) => r.data) });
  const { data: ai } = useAIStatus();
  const { data: billing } = useBilling();
  const { data: onboarding } = useQuery({ queryKey: ["onboarding"], queryFn: () => api.get("/onboarding").then((r) => r.data) });
  const { data: auditLog = [] } = useQuery({ queryKey: ["audit"], queryFn: () => api.get("/audit").then((r) => r.data), enabled: isOwner });
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [googleKey, setGoogleKey] = useState("");
  useEffect(() => { if (ws) { setName(ws.name); setTimezone(ws.timezone); } }, [ws]);
  const all = () => refresh("workspace", "workspaces", "audit", "billing");
  const everything = () => refresh("workspace", "channels", "posts", "overview", "conversations", "comments", "media", "folders", "notifications", "audit");
  const onErr = (e) => toast.error(errorMessage(e));

  const save = useMutation({ mutationFn: () => api.patch("/workspace", { name, timezone }), onSuccess: () => { toast.success("Workspace updated"); all(); }, onError: onErr });
  const saveGoogleKey = useMutation({
    mutationFn: (api_key) => api.put("/workspace/google-ai-key", { api_key }).then((r) => r.data),
    onSuccess: (d) => {
      toast.success(d.google_ai_connected ? "Google AI key connected — hosted meters off" : "Google AI key removed");
      setGoogleKey("");
      all();
      refresh("ai-status", "billing");
    },
    onError: onErr,
  });
  const toggleApprovals = useMutation({
    mutationFn: (on) => api.patch("/workspace", { approvals_required: on }).then((r) => r.data),
    onSuccess: (_, on) => { toast.success(on ? "Editors now submit posts for approval" : "Approvals turned off"); all(); refresh("me", "overview"); },
    onError: onErr,
  });
  const invite = useMutation({ mutationFn: () => api.post("/workspace/invites", { email, role }).then((r) => r.data), onSuccess: (d) => { toast.success(d.status === "added" ? "Member added" : "Invite saved — they join when they sign up with this email"); setEmail(""); all(); }, onError: onErr });
  const setMemberRole = useMutation({ mutationFn: ({ id, r }) => api.patch(`/workspace/members/${id}`, { role: r }), onSuccess: all, onError: onErr });
  const removeMember = useMutation({ mutationFn: (id) => api.delete(`/workspace/members/${id}`), onSuccess: all, onError: onErr });
  const cancelInvite = useMutation({ mutationFn: (id) => api.delete(`/workspace/invites/${id}`), onSuccess: all });
  const sample = useMutation({ mutationFn: (load) => (load ? api.post("/workspace/sample") : api.delete("/workspace/sample")), onSuccess: (_, load) => { toast.success(load ? "Sample data loaded" : "Sample data removed"); everything(); }, onError: onErr });

  if (isLoading) return <div className="p-8"><LoadingRows /></div>;
  const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : ["UTC"];
  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8" data-testid="settings-page">
      <PageHeader eyebrow="Workspace" title="Settings" description={`You're signed in as ${me?.email} · ${ws.role}`} />
      {params.get("new") && <NewWorkspace />}
      <Block title="General" desc="Name and default publishing timezone." testId="settings-general">
        <div className="grid max-w-lg gap-3">
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} disabled={!isOwner} data-testid="settings-name-input" />
          <select className="field" value={timezone} onChange={(e) => setTimezone(e.target.value)} disabled={!isOwner} data-testid="settings-timezone-select">{zones.map((z) => <option key={z}>{z}</option>)}</select>
          {isOwner && <button className="btn-primary w-fit" onClick={() => save.mutate()} disabled={save.isPending} data-testid="settings-save-button">Save changes</button>}
        </div>
      </Block>
      <Block title="Your interests" desc="Role, topics, platforms, and goals saved from onboarding. Update them anytime." testId="settings-onboarding">
        {onboarding?.onboarding_completed ? (
          <div className="max-w-2xl space-y-3 text-[13px] text-[#18181b]">
            <p><span className="text-[#71717a]">Role · </span>{labelFor(ONBOARDING_ROLES, onboarding.preferences?.role) || "Not set"}</p>
            <p><span className="text-[#71717a]">Topics · </span>{(onboarding.preferences?.interests || []).map((id) => labelFor(ONBOARDING_INTERESTS, id)).join(", ") || "None yet"}</p>
            <p><span className="text-[#71717a]">Platforms · </span>{(onboarding.preferences?.platforms || []).map((id) => labelFor(ONBOARDING_PLATFORMS, id)).join(", ") || "None yet"}</p>
            <p><span className="text-[#71717a]">Goals · </span>{(onboarding.preferences?.goals || []).map((id) => labelFor(ONBOARDING_GOALS, id)).join(", ") || "None yet"}</p>
            <p><span className="text-[#71717a]">Cadence · </span>{labelFor(ONBOARDING_CADENCES, onboarding.preferences?.cadence) || "Not set"}</p>
            <p><span className="text-[#71717a]">Tone · </span>{labelFor(ONBOARDING_TONES, onboarding.preferences?.tone) || "Not set"}</p>
            <Link to="/onboarding" className="btn-secondary inline-flex" data-testid="settings-onboarding-edit">Update interests</Link>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-[#71717a]">You have not saved onboarding details yet.</p>
            <Link to="/onboarding" className="btn-secondary inline-flex" data-testid="settings-onboarding-start">Open onboarding</Link>
          </div>
        )}
      </Block>
      <Block title="Approvals" desc="When this is on, editors submit posts for an owner to approve before they are scheduled or published. Owners still publish directly." testId="settings-approvals">
        <div className="flex items-center gap-3">
          <Switch checked={!!ws.approvals_required} onCheckedChange={(v) => toggleApprovals.mutate(v)} disabled={!isOwner || toggleApprovals.isPending} data-testid="settings-approvals-toggle" />
          <span className="text-sm text-[#18181b]">{ws.approvals_required ? "Required before a post goes live" : "Off — posts publish as soon as they’re scheduled"}</span>
        </div>
      </Block>
      <Block title="Members" desc="Owners manage members and settings. Editors create and publish. Viewers can read everything but change nothing." testId="settings-members">
        <ul className="mb-4 divide-y divide-[#f4f4f5] rounded-xl border border-[#ececee] bg-white/70">
          {ws.members.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13px]" data-testid={`settings-member-${m.user_id}`}>
              <div className="min-w-0 flex-1"><div className="font-medium">{m.name}{m.user_id === me?.user_id && " (you)"}</div><div className="text-xs text-[#71717a]">{m.email}</div></div>
              <select className="field w-28 py-1 text-xs" value={m.role} disabled={!isOwner} onChange={(e) => setMemberRole.mutate({ id: m.user_id, r: e.target.value })} data-testid={`settings-member-role-${m.user_id}`}>
                {ws.roles.map((r) => <option key={r}>{r}</option>)}</select>
              {isOwner && m.user_id !== me?.user_id && <button className="btn-ghost text-[#18181b]" onClick={() => removeMember.mutate(m.user_id)} data-testid={`settings-member-remove-${m.user_id}`}><Trash2 className="h-3.5 w-3.5" /></button>}
            </li>
          ))}
          {ws.invites.map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-4 py-3 text-[13px] text-[#71717a]">
              <span className="flex-1">{i.email} · invited as {i.role}</span>
              {isOwner && <button className="btn-ghost" onClick={() => cancelInvite.mutate(i.id)} data-testid={`settings-invite-cancel-${i.id}`}>Cancel</button>}
            </li>
          ))}
        </ul>
        {isOwner && (
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); invite.mutate(); }}>
            <input type="email" required className="field max-w-xs" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="settings-invite-email-input" />
            <select className="field w-28" value={role} onChange={(e) => setRole(e.target.value)} data-testid="settings-invite-role-select"><option>editor</option><option>viewer</option></select>
            <button className="btn-secondary" disabled={invite.isPending || !email.trim()} data-testid="settings-invite-button"><UserPlus className="h-3.5 w-3.5" /> Invite</button>
          </form>
        )}
      </Block>
      <Block title="AI" desc={isAdmin || billing?.is_admin ? "Admin access includes hosted AI and your own Google AI key, with no plan meter." : "Hosted Gemini is capped by your plan (unlimited on Team). Pro and up can connect their own Google AI key to skip Postry meters."} testId="settings-ai">
        {ai && (
          <div className="space-y-2 text-[13px]">
            <div>
              <span className={ai.configured || ws.google_ai_connected ? "text-[#1f6b45]" : "text-[#18181b]"}>
                {ws.google_ai_connected ? "Using your Google AI key" : ai.configured ? "Using Postry hosted AI" : "Not configured"}
              </span>
              {" · "}{ai.provider} / <span className="font-mono text-xs">{ai.model}</span>
              {billing && !ws.google_ai_connected && (
                <> · plan {billing.name}: {billing.ai_used}/{billing.hosted_ai_limit ?? "∞"} AI · {billing.images_used}/{billing.hosted_image_limit ?? 0} images</>
              )}
            </div>
            {ai.capabilities && (
              <ul className="flex flex-wrap gap-1.5 text-[11px]" data-testid="settings-ai-capabilities">
                {Object.entries(ai.capabilities).filter(([, v]) => typeof v === "boolean").map(([k, v]) => (
                  <li key={k} className={`rounded-md border px-2 py-1 ${v ? "border-[#d7ebe0] bg-[#f3faf6] text-[#1f6b45]" : "border-[#ececee] text-[#a1a1aa]"}`}>
                    {k.replace(/_/g, " ")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {isOwner && (isAdmin || billing?.is_admin || planByKey(billing?.plan).byo_ai) && (
          <div className="mt-4 max-w-lg space-y-2" data-testid="settings-byo-ai">
            <p className="text-[12px] text-[#71717a]">
              Paste a key from <span className="font-medium text-[#18181b]">Google AI Studio</span>. Stored encrypted. Clear the field and save to remove it.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                className="field min-w-[220px] flex-1 font-mono text-xs"
                type="password"
                autoComplete="off"
                placeholder={ws.google_ai_connected ? "•••• new key to replace" : "AIza…"}
                value={googleKey}
                onChange={(e) => setGoogleKey(e.target.value)}
                data-testid="settings-google-ai-key-input"
              />
              <button
                className="btn-primary"
                disabled={saveGoogleKey.isPending || (!googleKey.trim() && !ws.google_ai_connected)}
                onClick={() => saveGoogleKey.mutate(googleKey.trim())}
                data-testid="settings-google-ai-key-save"
              >
                {ws.google_ai_connected && !googleKey.trim() ? "Remove key" : "Save key"}
              </button>
            </div>
          </div>
        )}
        {isOwner && !(isAdmin || billing?.is_admin) && !planByKey(billing?.plan).byo_ai && (
          <p className="mt-3 text-[12px] text-[#71717a]">Upgrade to Pro or Team to connect your own Google AI key for uncapped usage.</p>
        )}
      </Block>
      <Block title="Sample data" desc="Demo channels, conversations, comments and posts, always labelled Sample. Nothing in it is sent to any platform." testId="settings-sample">
        {isOwner ? (
          ws.has_sample
            ? <button className="btn-secondary" onClick={() => sample.mutate(false)} disabled={sample.isPending} data-testid="settings-remove-sample">{sample.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Remove sample data</button>
            : <button className="btn-secondary" onClick={() => sample.mutate(true)} disabled={sample.isPending} data-testid="settings-load-sample">{sample.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Load sample data</button>
        ) : <p className="text-xs text-[#71717a]">Only owners can change this.</p>}
      </Block>
      {isOwner && (
        <Block title="Audit log" desc="Recent changes in this workspace." testId="settings-audit">
          <ul className="max-h-80 divide-y divide-[#f4f4f5] overflow-y-auto rounded-xl border border-[#ececee] bg-white/70 text-xs">
            {!auditLog.length && <li className="p-4 text-[#71717a]">No activity yet.</li>}
            {auditLog.map((a) => <li key={a.id} className="flex gap-3 px-4 py-2"><span className="font-mono text-[#a1a1aa]">{fmtAgo(a.created_at)}</span><span className="font-medium">{a.actor}</span><span className="text-[#52525b]">{a.action}</span></li>)}
          </ul>
        </Block>
      )}
    </div>
  );
}
