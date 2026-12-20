from datetime import datetime, timedelta, timezone

from core import db, new_id, now_iso

IMG = [
    "https://images.unsplash.com/photo-1549298222-1c31e8915347?w=1200&q=80",
    "https://images.pexels.com/photos/30384266/pexels-photo-30384266.jpeg?auto=compress&w=1200",
    "https://images.unsplash.com/photo-1601993957728-1e56ab70c5a8?w=1200&q=80",
    "https://images.unsplash.com/photo-1636837955417-2d8a4e49368f?w=1200&q=80",
    "https://images.unsplash.com/photo-1674932668403-33398b81c92f?w=600&q=80",
    "https://images.unsplash.com/photo-1508185140592-283327020902?w=600&q=80",
]

CHANNELS = [
    ("linkedin", "Lumen Atelier", "lumen-atelier"),
    ("x", "Lumen Atelier", "@lumenatelier"),
    ("instagram", "lumen.atelier", "@lumen.atelier"),
    ("bluesky", "Lumen Atelier", "@lumenatelier.bsky.social"),
    ("threads", "lumen.atelier", "@lumen.atelier"),
    ("youtube", "Lumen Atelier", "@lumenatelier"),
]

CONVERSATIONS = [
    ("instagram", "Maya Okafor", "@mayamakes", IMG[4], "high", [
        ("in", "Hi! I saw your ceramics post — do you ship the studio mugs to Lisbon?", 50),
        ("out", "Hi Maya, we do! Shipping to Portugal takes 4–6 days.", 46),
        ("in", "Amazing. Is the blush glaze still available? The site says sold out.", 12)]),
    ("linkedin", "Daniel Reyes", "daniel-reyes", IMG[5], "normal", [
        ("in", "Loved your piece on slow branding. Would your team be open to a podcast conversation next month?", 30)]),
    ("x", "Priya Nair", "@priyawrites", "", "normal", [
        ("in", "Your thread on editorial calendars was so useful. Do you have a template you share?", 200),
        ("out", "Thank you Priya! We're polishing one now, will DM it this week.", 190)]),
    ("instagram", "Studio Fennel", "@studiofennel", "", "high", [
        ("in", "Hey, our order #4471 arrived with a chipped bowl. Can you help?", 5)]),
    ("bluesky", "Tom Lindqvist", "@tomlind.bsky.social", "", "low", [
        ("in", "Quick question — are the workshop dates for July out yet?", 400)]),
    ("youtube", "Riley Chen", "@rileymakes", "", "normal", [
        ("in", "The kiln Short was so calming. Do you sell the speckled cups from that video?", 18)]),
]

COMMENTS = [
    ("instagram", "comment", "Ana Torres", "@anatorres", "The glaze on these is unreal. Which colour is the second one?", "new", 0),
    ("instagram", "comment", "spam_promo99", "@spam_promo99", "Get 10k followers FAST, DM us now!!!", "new", 0),
    ("linkedin", "comment", "Helen Park", "helen-park", "Thoughtful post. Slow branding is underrated in our industry.", "new", 1),
    ("x", "mention", "Jules Martin", "@julesm", "@lumenatelier just got my order and the packaging alone is a work of art", "new", 2),
    ("linkedin", "comment", "Marco Bellini", "marco-b", "Would love to see the behind-the-scenes of the kiln process.", "replied", 1),
    ("bluesky", "mention", "Sana Iqbal", "@sana.bsky.social", "Anyone know if @lumenatelier does wholesale?", "new", 3),
    ("x", "comment", "Leo Grant", "@leog", "Price point feels high for what it is tbh.", "new", 2),
    ("youtube", "comment", "Riley Chen", "@rileymakes", "The kiln Short was so calming. Do you sell the speckled cups from that video?", "new", 0),
]

POSTS = [
    ("published", -6, ["instagram"], "A slow morning in the studio. Six new glazes, each mixed by hand, each a little imperfect on purpose.\n\n#ceramics #slowmade", [0], {"likes": 412, "comments": 38, "shares": 21}),
    ("published", -4, ["linkedin"], "We stopped chasing trends two years ago.\n\nOur revenue didn't drop. Our customers got more loyal.\n\nSlow branding isn't a tactic. It's a decision about who you want to keep.", [], {"likes": 286, "comments": 41, "shares": 17}),
    ("published", -3, ["x", "bluesky"], "Every piece we make starts as a sketch on a coffee-stained notebook. Some ideas take a year to become a mug.", [], {"likes": 94, "comments": 12, "shares": 9}),
    ("published", -1, ["x"], "The question we ask every new stockist: what would make this shelf feel like yours?", [], {"likes": 57, "comments": 6, "shares": 4}),
    ("failed", -0.2, ["instagram"], "Behind the kiln: a 14-hour firing in 40 seconds.", [3], None),
    ("scheduled", 0.4, ["linkedin"], "Three things a ceramicist taught me about patience in business. The third one took me a decade.", [], None),
    ("scheduled", 1.2, ["instagram", "threads"], "The blush collection returns on Friday. Twenty pieces, no restock.", [1], None),
    ("scheduled", 2.6, ["x"], "Your price is a filter. Use it.", [], None),
    ("scheduled", 4.3, ["linkedin", "x"], "We asked 50 customers why they came back. None of them mentioned price.", [], None),
    ("scheduled", 7.1, ["instagram"], "Studio open day — July 12. Bring a friend, leave with a bowl you made.", [2], None),
    ("draft", None, ["linkedin"], "Draft: what running a small studio taught me about saying no.", [], None),
    ("draft", None, ["x"], "Draft: hot take — limited drops respect your customers' time.", [], None),
]


async def seed_workspace(ws_id: str):
    now = datetime.now(timezone.utc)
    ch_ids = {}
    for platform, name, handle in CHANNELS:
        cid = new_id()
        ch_ids[platform] = cid
        await db.channels.insert_one({"id": cid, "workspace_id": ws_id, "platform": platform, "display_name": name,
                                      "handle": handle, "avatar_url": "", "status": "sample", "is_sample": True,
                                      "permissions": ["publish", "read_comments", "read_messages"],
                                      "connected_at": now_iso(), "last_sync_at": now_iso()})
    folders = {}
    for fname in ["Brand photography", "Campaign: Blush", "Videos"]:
        fid = new_id()
        folders[fname] = fid
        await db.folders.insert_one({"id": fid, "workspace_id": ws_id, "name": fname, "is_sample": True, "created_at": now_iso()})
    media_ids = []
    for i, url in enumerate(IMG[:4]):
        mid = new_id()
        media_ids.append(mid)
        await db.media.insert_one({"id": mid, "workspace_id": ws_id, "kind": "image", "external_url": url, "storage_path": "",
                                   "filename": f"sample-{i + 1}.jpg", "content_type": "image/jpeg", "size": 0,
                                   "folder_id": folders["Campaign: Blush"] if i == 1 else folders["Brand photography"],
                                   "tags": ["sample"], "is_sample": True, "is_deleted": False,
                                   "created_at": (now - timedelta(days=i)).isoformat()})
    post_ids = []
    for pos, (status, days, plats, caption, med, eng) in enumerate(POSTS):
        when = (now + timedelta(days=days)).replace(second=0, microsecond=0).isoformat() if days is not None else None
        cids = [ch_ids[p] for p in plats]
        deliveries = []
        if status in ("published", "failed"):
            deliveries = [{"channel_id": c, "status": status, "attempts": 1 if status == "published" else 3,
                           "error": "Instagram requires a reconnect: access token expired" if status == "failed" else "",
                           "published_at": when if status == "published" else None} for c in cids]
        pid = new_id()
        post_ids.append(pid)
        await db.posts.insert_one({"id": pid, "workspace_id": ws_id, "caption": caption, "platform_captions": {},
                                   "channel_ids": cids, "media_ids": [media_ids[m] for m in med], "status": status,
                                   "scheduled_at": when, "timezone": "UTC", "deliveries": deliveries,
                                   "engagement": eng, "source": "sample", "is_sample": True, "created_by": "sample",
                                   "created_at": now_iso(), "updated_at": now_iso()})
    for platform, name, handle, avatar, priority, msgs in CONVERSATIONS:
        cid = new_id()
        last = msgs[-1]
        await db.conversations.insert_one({"id": cid, "workspace_id": ws_id, "channel_id": ch_ids[platform], "platform": platform,
                                           "contact": {"name": name, "handle": handle, "avatar_url": avatar,
                                                       "note": "Returning customer" if priority == "high" else ""},
                                           "status": "open", "priority": priority, "unread": last[0] == "in",
                                           "last_message": last[1], "last_at": (now - timedelta(minutes=last[2])).isoformat(),
                                           "is_sample": True})
        for direction, text, mins in msgs:
            await db.messages.insert_one({"id": new_id(), "workspace_id": ws_id, "conversation_id": cid, "direction": direction,
                                          "text": text, "author": name if direction == "in" else "You",
                                          "delivery": "sample", "created_at": (now - timedelta(minutes=mins)).isoformat()})
    for platform, kind, name, handle, text, status, post_idx in COMMENTS:
        await db.comments.insert_one({"id": new_id(), "workspace_id": ws_id, "channel_id": ch_ids[platform], "platform": platform,
                                      "type": kind, "author": {"name": name, "handle": handle}, "text": text, "status": status,
                                      "post_id": post_ids[post_idx], "replies": [], "is_sample": True,
                                      "created_at": (now - timedelta(hours=len(text) % 30)).isoformat()})
    for kind, title, body, link in [
        ("publishing", "Post failed on Instagram", "Access token expired. Reconnect the channel and retry.", "/queue"),
        ("inbox", "New message from Studio Fennel", "Order #4471 arrived with a chipped bowl.", "/inbox"),
        ("community", "4 new comments need review", "Including 1 likely spam comment.", "/community"),
        ("system", "Sample workspace loaded", "Everything marked Sample is demo data. Remove it in Settings.", "/settings"),
    ]:
        await db.notifications.insert_one({"id": new_id(), "workspace_id": ws_id, "kind": kind, "title": title, "body": body,
                                           "link": link, "read": False, "is_sample": True, "created_at": now_iso()})


async def remove_sample(ws_id: str):
    for col in ["channels", "folders", "media", "posts", "conversations", "comments", "notifications", "viral_posts"]:
        await db[col].delete_many({"workspace_id": ws_id, "is_sample": True})
    await db.messages.delete_many({"workspace_id": ws_id, "delivery": "sample"})
    await db.workspaces.update_one({"id": ws_id}, {"$set": {"viral_seeded": False}})
