# Postry

Postry is a social workspace for writing, reviewing, scheduling, and publishing. The signed-in app covers a home overview, public replies, community, channels, an AI writer, brand voice, a viral library, a calendar, a publishing studio, and a queue.

Bluesky can publish for real once a channel is connected with an app password. X can publish text and media. LinkedIn, Instagram, Facebook, Threads, TikTok, and Mastodon can also publish once the account is connected. Mastodon needs no developer keys. YouTube can publish videos and Shorts, and can read and reply to comments, once `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` are set. YouTube text and photo posts cannot be auto-published through YouTube's API yet. The Viral Library loads live trending posts from every connected channel the platform API allows (X, Bluesky, YouTube, Threads, Facebook, Mastodon, and Instagram; TikTok falls back honestly when partner scopes are missing). Facebook, LinkedIn, and TikTok also search public Pages, posts, articles, and videos by topic, hashtag, handle, or URL, without Page Public Content Access, LinkedIn Community Management, or TikTok Display API. Search by topic or publisher/@handle, filter by network and media type including videos, and play videos in-app (click a video to expand; network CDNs are proxied same-origin when needed). Like or reply from the card once the matching channel is connected and the API supports that action. Import from a connected channel once it is live. Public replies are sent on X, Bluesky, YouTube, Mastodon, Instagram, Facebook, and Threads. LinkedIn and TikTok cannot reply with standard public scopes. Private messages are not available. Sample threads stay inside Postry. AI writing uses free Google Gemini when `GOOGLE_AI_API_KEY` is set (from [Google AI Studio](https://aistudio.google.com/apikey)). Billing needs Stripe.

## Run it locally

From the repo root:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp env.example .env
uvicorn server:app --host 0.0.0.0 --port 8841
```

In another terminal:

```bash
cd frontend
yarn install
yarn start
```

The frontend dev server listens on port 4173 and proxies `/api` to the backend. Open the app and you are signed in as Alex Rivera on a local session, with sample channels and posts already loaded. That session is the default whenever `CLERK_SECRET_KEY` is empty. Set `POSTRY_DEV_AUTH=0` to turn it off. Keep a public deploy on Clerk, or private, until then: the local session is one shared workspace.

Use the avatar menu to act as owner, editor, or viewer. That switch only exists on the local session.

Set `MONGO_URL` when you want a real database. Without it, the local session keeps data in memory for the life of the process.

## Approvals

Owners turn this on under Settings → Approvals.

- Editors who schedule or publish send the post to Approvals. It does not enter the queue until an owner approves it.
- An owner can approve it, or send it back with a note. The note shows in the Publishing Studio.
- Owners still schedule and publish directly.
- Posts waiting for review show on the calendar and on Home.

## Deploy on Render

The site and the API ship as one Python web service. Render installs the app with `scripts/render-build.sh`.

1. Create a free MongoDB Atlas cluster and a database user. Under Network Access, allow `0.0.0.0/0` so Render can connect. Copy the `mongodb+srv://` connection string.
2. Generate an encryption key and keep it. Rotating it later makes saved channel tokens unreadable.

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

3. Open the blueprint: [Deploy Postry on Render](https://render.com/deploy?repo=https://github.com/Benidiana/Postry.application).
4. When Render asks, set `MONGO_URL` to the Atlas string and `TOKEN_ENCRYPTION_KEY` to the key from step 2. Leave the other keys empty until you are ready to turn those features on. The service is in Frankfurt and stays on so scheduled posts can publish.
5. After the first deploy, Render prints a URL like `https://postry.onrender.com`. OAuth uses that host automatically.

### Connect channels

| Network | Render secrets | Callback URL |
| --- | --- | --- |
| Bluesky | none (app password in Channels) | — |
| Mastodon | none (instance URL in Channels) | `/api/oauth/mastodon/callback` |
| X | `X_CLIENT_ID`, `X_CLIENT_SECRET` | `/api/oauth/x/callback` |
| LinkedIn | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` (optional `LINKEDIN_REDIRECT_URI`) | `/api/oauth/linkedin/callback` |
| Instagram | `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET` (optional `INSTAGRAM_REDIRECT_URI`) | `/api/oauth/instagram/callback` |
| Facebook | `META_APP_ID`, `META_APP_SECRET` | `/api/oauth/facebook/callback` |
| Threads | `THREADS_APP_ID`, `THREADS_APP_SECRET` | `/api/oauth/threads/callback` |
| YouTube | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` (optional `YOUTUBE_REDIRECT_URI`) | `/api/oauth/youtube/callback` |
| TikTok | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` (optional `TIKTOK_REDIRECT_URI`) | `/api/oauth/tiktok/callback` |

Prefix every callback with your service origin, e.g. `https://postry.onrender.com/api/oauth/linkedin/callback`. For YouTube, add `https://postry.onrender.com/api/oauth/youtube/callback` as an authorized redirect URI in Google Cloud Console. Add the secrets in the Render dashboard, redeploy, then use **Channels → Connect**. Bluesky works immediately with an app password. Mastodon works immediately after you enter an instance. Publishing is live for every connected network, including YouTube videos and Shorts. If YouTube credentials are missing, Channels shows that OAuth is not configured yet instead of failing. Instagram and Threads fetch attachments from signed public media URLs, so set `PUBLIC_APP_URL` on a custom domain.

Viral → Import can pull Following/search (and X bookmarks/likes) from each connected channel. YouTube uses Data API search, most-popular, likes, and comments. Threads can list the connected account’s threads and reply; keyword search uses `threads_keyword_search` after reconnecting, and likes have no public API. Facebook loads the connected Page’s posts and also discovers public Page posts by topic, handle, or URL. Facebook likes and comments use the Page token on posts the Page can manage; other public posts open on Facebook. LinkedIn discovers public posts and Pulse articles the same way. LinkedIn likes and comments still need Community Management API partner access, so those cards open on LinkedIn. TikTok discovers public videos by topic, hashtag, @handle, or URL, and merges those with Display API results when a connected account has video.list. Mastodon uses the home/public timelines, search, favourites, and replies. Like and reply from Viral cards use the matching connected channel. Sample channels never call a network.

The public site does not use the shared local session. Add `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` before anyone can sign in to a workspace. `GOOGLE_AI_API_KEY` turns on Gemini for Ask Postry and writing: chat, vision, Google Search, code execution, artifacts, and image generation (optional `GOOGLE_AI_MODEL` / `GOOGLE_AI_IMAGE_MODEL`). Automated Accounts is the hub for every connected account. Its chat uses `GROK_API_KEY` (optional `GROK_MODEL`). Without that key the panel explains that it is off. With the key, Assist drafts and waits for approval; Co-pilot can schedule or publish only when the saved rules pass. Full hand-over stays off unless the workspace is entitled. Gemini still runs Ask Postry and the writer. `STRIPE_SECRET_KEY` turns on billing. A custom domain needs `PUBLIC_APP_URL` set to that exact `https://` origin.

## Admin access

These emails are admins, matched case-insensitively after trim:

- `beni.diana@ymail.com`
- `benidiana4@gmail.com`
- `Info.tualainfinity@yahoo.com`

They work on Render with no extra env. Optional `ADMIN_EMAILS` can add more comma-separated addresses. Admins bypass plan, trial, quota, and feature gates, and can open `/admin`. Everyone else stays on the normal plan gates. `/api/admin/*` returns 401 when signed out and 403 for non-admins.

## Tests

```bash
cd backend
POSTRY_DEV_AUTH=1 python -m pytest approval_tests -q
```
