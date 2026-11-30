# Postry

Postry is a social workspace for writing, reviewing, scheduling, and publishing. The signed-in app covers a home overview, inbox, community, channels, an AI writer, brand voice, a viral library, a calendar, a publishing studio, and a queue.

Bluesky can publish for real once a channel is connected with an app password. Other networks, the inbox, and the viral library use labelled sample data until their APIs are connected. AI writing needs an Emergent LLM key. Billing needs Stripe.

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

## Tests

```bash
cd backend
POSTRY_DEV_AUTH=1 python -m pytest approval_tests -q
```
