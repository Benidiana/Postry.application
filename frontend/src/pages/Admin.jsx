import { useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Shield } from "lucide-react";
import { api } from "@/lib/api";
import { fmtAgo } from "@/lib/constants";
import { EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/common";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";

const Metric = ({ label, value, hint, testId }) => (
  <div className="bg-white px-5 py-4" data-testid={testId}>
    <div className="text-lg font-semibold tracking-tight leading-none">{value ?? "—"}</div>
    <div className="mt-1 text-[11px] text-[#71717a]">{label}</div>
    {hint ? <div className="mt-1 text-[11px] text-[#a1a1aa]">{hint}</div> : null}
  </div>
);

const AdminBadge = () => (
  <span className="inline-flex items-center rounded-full bg-[#f3f0fb] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#4c3f91]" data-testid="admin-badge">
    Admin
  </span>
);

export default function Admin() {
  const { isAdmin, loading } = useWorkspace();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("users");
  const overview = useQuery({ queryKey: ["admin-overview"], queryFn: () => api.get("/admin/overview").then((r) => r.data), enabled: isAdmin });
  const access = useQuery({ queryKey: ["admin-access"], queryFn: () => api.get("/admin/access").then((r) => r.data), enabled: isAdmin });
  const directory = useQuery({
    queryKey: ["admin-directory", q],
    queryFn: () => api.get("/admin/directory", { params: { q } }).then((r) => r.data),
    enabled: isAdmin,
  });

  const plans = overview.data?.plans || {};
  const users = directory.data?.users || [];
  const workspaces = directory.data?.workspaces || [];
  const platforms = useMemo(() => Object.entries(overview.data?.channels_by_platform || {}).sort((a, b) => b[1] - a[1]), [overview.data]);

  if (loading) return <div className="p-8"><LoadingRows rows={6} /></div>;
  if (!isAdmin) return <Navigate to="/home" replace />;
  if (overview.error || access.error) {
    return <div className="p-8"><ErrorState error={overview.error || access.error} onRetry={() => { overview.refetch(); access.refetch(); }} /></div>;
  }
  if (overview.isLoading || access.isLoading) return <div className="p-8"><LoadingRows rows={8} /></div>;

  const o = overview.data;

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="admin-page">
      <PageHeader
        eyebrow="Operations"
        title="Admin"
        description="Users, workspaces, plans, and connected channels. Admins have full-feature access without a paid plan. Stripe still owns paid subscription sync."
      >
        <span className="inline-flex items-center gap-2 rounded-full border border-[#ddd4f5] bg-[#f6f3fd] px-3 py-1.5 text-[12px] font-medium text-[#4c3f91]" data-testid="admin-full-access">
          <Shield className="h-3.5 w-3.5" /> Unlimited access
        </span>
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#ececee] bg-[#ececee] sm:grid-cols-3 lg:grid-cols-6" data-testid="admin-metrics">
        <Metric label="Users" value={o.users} testId="admin-metric-users" />
        <Metric label="Workspaces" value={o.workspaces} testId="admin-metric-workspaces" />
        <Metric label="Free / unpaid" value={plans.free ?? 0} hint={`${plans.starter ?? 0} starter · ${plans.pro ?? 0} pro · ${plans.team ?? 0} team`} testId="admin-metric-plans" />
        <Metric label="On trial" value={plans.trial ?? 0} testId="admin-metric-trial" />
        <Metric label="Connected channels" value={o.channels_connected} hint={`${o.channels} channels${o.sample_channels ? ` · ${o.sample_channels} sample` : ""}`} testId="admin-metric-channels" />
        <Metric label="Posts" value={o.posts} hint={`${o.posts_scheduled} scheduled · ${o.posts_failed} failed`} testId="admin-metric-posts" />
      </div>

      <section className="lumen-card mb-6 p-5" data-testid="admin-access-section">
        <h2 className="text-[13px] font-semibold text-[#18181b]">Admin access</h2>
        <p className="mt-1 text-sm text-[#71717a]">{access.data?.note}</p>
        <ul className="mt-4 space-y-2">
          {(access.data?.emails || []).map((email) => (
            <li key={email} className="flex items-center justify-between rounded-lg border border-[#ececee] bg-[#fafafa] px-3 py-2 text-sm" data-testid={`admin-email-${email}`}>
              <span className="font-mono text-[13px]">{email}</span>
              <AdminBadge />
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] text-[#71717a]">Signed in as {access.data?.signed_in_as}. Full-feature access is on for every allowlisted email, including mixed-case matches.</p>
      </section>

      <section className="lumen-card mb-6 p-5" data-testid="admin-directory">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-full border border-[#ececee] bg-white p-1 text-xs">
            {[["users", "Users"], ["workspaces", "Workspaces"]].map(([id, label]) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={cn("rounded-full px-3 py-1.5", tab === id ? "bg-[#6e56cf] text-white" : "text-[#52525b]")} data-testid={`admin-tab-${id}`}>
                {label}
              </button>
            ))}
          </div>
          <input
            className="field max-w-sm"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search email, name, or workspace"
            data-testid="admin-search"
          />
        </div>
        {directory.isLoading ? <LoadingRows rows={4} /> : directory.error ? (
          <ErrorState error={directory.error} onRetry={directory.refetch} />
        ) : tab === "users" ? (
          users.length ? (
            <Table data-testid="admin-users-table">
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Plan / workspaces</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.user_id} data-testid={`admin-user-${u.user_id}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div>
                          <div className="font-medium text-[#18181b]">{u.name || "Unnamed"}</div>
                          <div className="font-mono text-[12px] text-[#71717a]">{u.email}</div>
                        </div>
                        {u.is_admin ? <AdminBadge /> : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-[13px] text-[#3f3f46]">
                      {u.workspaces.length ? u.workspaces.map((w) => `${w.name} · ${w.plan}${w.on_trial ? " trial" : ""}`).join(", ") : "No workspace"}
                    </TableCell>
                    <TableCell className="font-mono text-[12px] text-[#71717a]">{u.created_at ? fmtAgo(u.created_at) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <EmptyState title="No users match" body="Try another email, name, or workspace." testId="admin-users-empty" />
        ) : workspaces.length ? (
          <Table data-testid="admin-workspaces-table">
            <TableHeader>
              <TableRow>
                <TableHead>Workspace</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Channels</TableHead>
                <TableHead>Activity</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workspaces.map((w) => (
                <TableRow key={w.id} data-testid={`admin-workspace-${w.id}`}>
                  <TableCell>
                    <div className="font-medium text-[#18181b]">{w.name}</div>
                    <div className="font-mono text-[11px] text-[#a1a1aa]">{w.id}</div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="text-[13px]">{w.owner_email || "—"}</span>
                      {w.owner_is_admin ? <AdminBadge /> : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-[13px]">
                    {w.plan_name} · {w.subscription_status}
                    {w.on_trial ? " · trial" : ""}
                  </TableCell>
                  <TableCell className="text-[13px]">{w.channel_count} channels · {w.member_count} members</TableCell>
                  <TableCell className="font-mono text-[12px] text-[#71717a]">{w.last_activity ? fmtAgo(w.last_activity) : "—"} · {w.post_count} posts</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <EmptyState title="No workspaces match" body="Try another name, owner email, or plan." testId="admin-workspaces-empty" />}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="lumen-card p-5" data-testid="admin-activity">
          <h2 className="mb-3 text-[13px] font-semibold">Recent posts</h2>
          {(o.recent_posts || []).length ? (
            <ul className="space-y-2 text-sm">
              {o.recent_posts.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 border-b border-[#f4f4f5] pb-2">
                  <span className="line-clamp-2 text-[#18181b]">{p.caption || "Untitled"}</span>
                  <span className="shrink-0 font-mono text-[11px] uppercase text-[#71717a]">{p.status}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-[#71717a]">No posts yet.</p>}
        </section>
        <section className="lumen-card p-5" data-testid="admin-ops">
          <h2 className="mb-3 text-[13px] font-semibold">Billing and channel snapshot</h2>
          <p className="text-sm text-[#3f3f46]">{o.payments_paid} paid checkouts of {o.payments}. {o.cancelling} workspace{o.cancelling === 1 ? "" : "s"} scheduled to cancel. {o.ai_usage} AI usage rows.</p>
          {platforms.length ? (
            <ul className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
              {platforms.map(([name, count]) => (
                <li key={name} className="rounded-md border border-[#ececee] px-2 py-1 capitalize">{name} · {count}</li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-[#71717a]">No live channels connected yet.</p>}
          {(o.trial_workspaces || []).length ? (
            <div className="mt-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#a1a1aa]">Trials</p>
              <ul className="mt-2 space-y-1 text-sm">
                {o.trial_workspaces.map((w) => (
                  <li key={w.id}>{w.name} · {w.plan}{w.trial_ends_at ? ` · ends ${w.trial_ends_at.slice(0, 10)}` : ""}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {(o.recent_payments || []).length ? (
            <ul className="mt-4 space-y-1 text-[12px] text-[#52525b]">
              {o.recent_payments.slice(0, 6).map((p) => (
                <li key={p.session_id} className="font-mono">{p.lookup_key} · {p.payment_status} · ${p.amount}</li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>
  );
}
