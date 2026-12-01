# Postry — PRD

## Original problem statement
Build Postry, a premium AI-first social media management SaaS. Use Postel.app as the product/UX reference (but not a clone) and the "Lumen Glass" look (warm ivory, dusty rose, charcoal, editorial serif, controlled glass layers). Flow: Create → Refine → Organize → Schedule → Publish → Engage. Modules: Home; Social Studio (Unified Inbox, Community, Channels, Social Feed); Content (AI Writer, Brand Voice, Repurpose, Content Library); Publishing (Calendar, Publishing Studio, Queue); shared AI assistant, notifications, workspace settings, profile, integrations. Backend: auth, workspaces, memberships/permissions, OAuth, social accounts, conversations, comments, posts, media, brand voice, AI usage tracking, scheduling/publishing jobs with retries/idempotency/timezones, notifications, audit events. Permissive licenses only, with an inventory. Never fake activity or AI success.

## User choices
- Email + password login (Clerk)
- AI: Gemini via Google AI Studio (`GOOGLE_AI_API_KEY`) — chat, vision, Google Search, code execution, artifacts, image gen (`GOOGLE_AI_MODEL` / `GOOGLE_AI_IMAGE_MODEL`)
- Social: clearly labelled SAMPLE data + build the full workspace, connect real platforms later
- Lumen Glass reference image: user said they'd upload it, but nothing arrived; built from the written description

## Research notes (postel.app, public marketing site only)
- Observed: voice learned from past posts (line length, openings, banned phrases), weekly drafts placed on the calendar, Keep/Edit/Skip review, "Ask Postel" Cmd+J for in-place edits with undo, publishing to LinkedIn/X/Bluesky/Mastodon/IG/TikTok/YouTube, team approval, built on Next.js (from `/_next/image` asset URLs).
- Not inspected: the signed-in app (no access). Its styling, calendar and editor libraries could not be confirmed.

## Architecture
- FastAPI modular monolith: `core.py` (DB, auth context, workspace isolation, roles, audit, notify, Fernet encryption), `platforms.py` (capabilities + validation), `ai.py` (Google Gemini SSE streaming + usage tracking), `publisher.py` (asyncio background loop: atomic claim, per-channel idempotent delivery, 3 retries, failure notifications, Bluesky real publishing), `seed.py`, `routes/{workspace,social,content,ai_routes,overview}.py`.
- MongoDB (platform DB; PostgreSQL not available). Every query is scoped by `workspace_id`; `X-Workspace-Id` header is checked against membership.
- Media uploads stored in Mongo (`media_blobs`); files served through the authed backend.
- React (CRA) + Tailwind + shadcn/Radix + framer-motion + TanStack Query. Custom calendar built with date-fns; textarea editor with unicode bold/italic.

## Implemented (2026-06)
- Landing, Clerk sign-in/up pages, app shell with grouped sidebar, workspace switcher, Cmd+K palette, notifications popover, Ask Postry drawer (Cmd+J, streaming, page-aware, insert into editor)
- Home overview (counts, issues, up next, unread, recent published, channels, engagement only from real data)
- Inbox (3-column, filters/search, mark read, priority/close, AI reply suggestions, AI summary), Community (tabs, reply, AI reply, hide/flag/resolve, bulk), Channels (Bluesky app-password connect, OAuth start/callback for LinkedIn/X/Meta/Threads/TikTok/YouTube gated by env creds, pause/resume/check/disconnect), Social Feed
- AI Writer (brief/platform/tone/format/voice, streaming generate, rewrite/shorten/expand/hook/polish/custom, versions, hashtags, undo, live preview, save draft, handoff), Brand Voice (fields + "Learn my voice" analysis), Repurpose (multi-platform), Content Library (uploads, folders, move, remove, drafts)
- Calendar (month/week/day, hover previews, drag reschedule, drafts drawer drag to schedule, quick add), Publishing Studio (channels, shared + per-platform captions, previews, validation, media picker, date-time picker, schedule/publish/save/unschedule/archive, delivery log), Queue (drag reorder keeping slots, reschedule, duplicate, unschedule, failed retry)
- Settings (name, timezone, members/roles/invites, AI usage, sample data load/remove, audit log, new workspace), Licenses inventory page
- Tests: iteration_1 (~95%), iteration_2 (100% backend 59/59, frontend flows 100%)
- Viral Library (Postel "Viral Posts" equivalent): search, views/date/followers/viral-score/format filters, active chips + reset, trending + outlier score badges, multi-select bar → Ask Postry with posts as context or "Write my version" in AI Writer, per-user Feed preset, alert preferences, manual "Save a post". Data is labelled SAMPLE (no live X/LinkedIn feed). iteration_3: backend 32/32; UI issues it found (selection bar layout, stale selection, search debounce, input validation, seeding race) have been fixed
- Lumen Glass reference applied to the shell: blush active nav pill, sidebar "next great post" card
- 2026-11 Redesign + monetisation: new competitor landing (live no-signup AI voice demo with IP+global rate limit, how it works, bento, honest comparison, Free/Creator/Studio pricing with yearly toggle, FAQ); Stripe subscriptions via Stripe test mode (Managed Payments): checkout, status polling, webhook (completed/updated/deleted/payment_failed), plan change with immediate prorated invoice + confirm dialog, cancel/resume at period end; plan limits enforced server-side (AI requests/month, seats) with 402 → upgrade dialog; sidebar usage meter + plan badge; Home onboarding checklist; plan intent carried from landing to billing. Tests iteration_4/5 passed after fixes.
- Env: TRUSTED_PROXY_HOPS=2 (number of proxies appended to X-Forwarded-For in front of the app; verify in production)

## MOCKED / limited
- Social data is SAMPLE (labelled). Publishing to sample channels is local-only and labelled "not sent".
- Real publishing works only for Bluesky. OAuth platforms need developer-app env vars and a publishing adapter per platform.
- Inbox/comment replies to real channels are blocked with a clear message (no adapter yet).

## Backlog
- P0: per-platform publishing adapters (LinkedIn, X, Instagram/Facebook via Meta, Threads) after developer credentials are added; fetching real comments/DMs/engagement
- P1 done: approval step. Owners turn it on in Settings. Editors who schedule or publish land in Approvals (`pending_approval`); an owner approves onto the queue or publish job, or requests changes. Owners still publish directly. Weekly drafts already exist.
- P1 still open: best-time suggestions, workspace delete/archive, image/video attachments on Bluesky posts
- P2: Mastodon, link previews, first-comment scheduling, UTM builder
