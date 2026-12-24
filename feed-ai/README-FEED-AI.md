# Postry Feed — Muse Feed concept by default, filters kept, image/video news

Not deployed. Parent: browser upload → PR → merge → Render deploy.
Base: main after PR #45 (instagram-connect). Apply PATCH-server.md edits
to backend/server.py in the same PR (2 lines + optional index).

## What Beni asked, what was built
- Free AI inside Postry checks info daily according to interests entered
  at onboarding → Feed tab "Today": morning briefing + units per field
  (headline, why it matters, ready post idea, source link).
- Default (no filter) = Muse Feed concept: one personal stream written
  from onboarding interests + the user's own Feed prompt (editable in
  the Feed, stored in db.feed_prefs, reshapes the stream on save).
  Save / dismiss on every card. Lead story is a big hero card, fields
  mixed like a newspaper front page.
- Image/video like daily news: every card carries the story's own media
  — RSS image/video when present, else the article's og:image/og:video
  fetched server-side (public URLs only, capped, best-effort).
  YouTube/Vimeo stories embed and play in the card; direct video files
  play natively with poster. Weekly trend cards carry media too.
- Filter for main fields inside: AI, Automobile Industry, Medicine, etc.
  → 20 fields (AI, Automobile, Medicine, Business, Marketing, Finance,
  Education, Design, E-commerce, Engineering, Energy & Climate, Science &
  Space, Real Estate, Law & Policy, Agriculture, Wellness, Entertainment,
  Travel & Food, Fitness & Sports, News). Onboarding interests expanded
  to the same fields (old ids kept, tech_ai now labelled "AI").
  Feed keeps "My Feed" (no filter, the default stream) + every field
  as filter chips; tapping a field filters, tapping again clears.
- Filters professionally organised AND tiny (Beni, 24 Dec): collapsed
  by default into one slim bar — "Filter · My Feed (or chosen field) ·
  20 fields ⌄" — so the Feed stories are visible as soon as the page
  opens, no scrolling past filters. Tapping the bar opens the grouped
  panel: "My Feed" on its own row, then all 20 fields under five
  labelled groups in fixed order: Technology & Science / Business &
  Money / Health & Life / Industry & World / Creative & Culture (two
  columns, one on mobile, aria-pressed on every chip, aria-expanded on
  the bar). Picking a field / My Feed / Clear filter closes the bar
  again. Feed prompt row and morning briefing compacted too, header
  description shortened. Groups defined once in backend
  feed_ai.FIELD_GROUPS (all_fields carries group), mirrored in
  Feed.jsx FIELD_GROUPS and onboarding ONBOARDING_INTEREST_GROUPS.
  Screenshots: feed-today.png (collapsed, stories on screen),
  feed-filters-open.png (grouped panel open), feed-weekly.png,
  feed-career.png.
- Weekly report of newest trends → tab "Weekly trends": trend, signal,
  opportunity per field.
- Career upgrade / keep-up plan with relevant courses → tab "Career
  plan": keep-up habits, upgrade skills in order, courses (title,
  provider to search, why now, time/week), next-30-days actions.
- Your own posts stay below (existing Social Feed content kept).

## Where the info is fetched (free)
- Headlines: public_discover.search_with_fallback already in Postry —
  Google News RSS → Bing RSS → DuckDuckGo, no key, no cost.
- AI writing: existing Google AI key (ai.google_key_for), called WITHOUT
  credit reservation — free for the user, no ledger debit.
- Cost control: cached in db.feed_reports — 1 AI call/user/day,
  1/user/week. Regenerate forces a fresh one.
- No AI key / AI fails: units built directly from headlines, Feed works.
- Daily = generated on first open each day + cached (v1). Background
  worker pre-generation is a later step, noted in PATCH-server.md.
- AI is instructed: only use given headlines, never invent facts/sources;
  courses are suggestions to search, no invented prices/links.

## Upload files (6 + server patch)
- frontend/src/pages/Feed.jsx (rewritten)
- frontend/src/lib/onboarding.js (fields expanded, logic preserved)
- backend/feed_ai.py (new)
- backend/routes/feed.py (new: /api/feed/today?field=, /weekly, regenerate, GET/PUT /api/feed/prompt)
- backend/onboarding.py (fields expanded, logic preserved)
- backend/approval_tests/test_feed_ai.py (new)
- backend/server.py: apply PATCH-server.md (import feed, register router)

## Verified
- 9/9 approval tests pass (run directly), py_compile OK on all backend files.
- Screenshots: real Chromium renders of preview HTML mirroring Feed.jsx
  (local preview, sample data, labelled not deployed), visually checked.
- Caveats: JSX not full-built locally (Render build is the check);
  ai._google_complete is a private helper — works today, rename-safe
  wrapper can be added later; headline quality depends on RSS results.
