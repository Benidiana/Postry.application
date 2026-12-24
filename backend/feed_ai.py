"""Free AI Feed: Muse Feed concept by default, field filters on top.

With no filter set, the Feed is one personal stream like Muse Feed: the
interests picked at onboarding plus the user's Feed prompt decide what
shows — a morning briefing, then image/video news cards like daily news,
weekly trends and a career upgrade plan. Tapping a field chip filters
the stream to that one field; clearing it returns to the default stream.

Free for the user: no AI credits are debited. Sources are the public news
RSS search already in Postry (public_discover, no key, no cost); card
images/video come from the story itself (RSS media, else the article's
og:image / og:video). One AI call per user per day (cached in
db.feed_reports), one per week. If no AI key is configured, units are
built directly from the headlines so the Feed still works.
"""
from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import json
import re
from urllib.parse import urlparse
from datetime import date, timedelta

from core import db, new_id, now_iso

# Main fields. Ids match onboarding interests; old ids kept, new fields added.
FIELDS = [
    {"id": "tech_ai", "label": "AI", "group": "Technology & Science", "query": "artificial intelligence AI models tools"},
    {"id": "automobile", "label": "Automobile Industry", "group": "Industry & World", "query": "automobile industry electric vehicles cars"},
    {"id": "medicine", "label": "Medicine", "group": "Health & Life", "query": "medicine medical research health treatment"},
    {"id": "business_startups", "label": "Business & Startups", "group": "Business & Money", "query": "startups business founders funding"},
    {"id": "marketing_growth", "label": "Marketing & Growth", "group": "Business & Money", "query": "marketing social media growth trends"},
    {"id": "finance_investing", "label": "Finance & Investing", "group": "Business & Money", "query": "finance investing markets economy"},
    {"id": "education", "label": "Education", "group": "Creative & Culture", "query": "education learning courses skills"},
    {"id": "design_creativity", "label": "Design & Creativity", "group": "Creative & Culture", "query": "design creativity UX product design"},
    {"id": "ecommerce_products", "label": "E-commerce & Products", "group": "Business & Money", "query": "ecommerce online shopping products"},
    {"id": "lifestyle_wellness", "label": "Lifestyle & Wellness", "group": "Health & Life", "query": "wellness lifestyle health habits"},
    {"id": "entertainment_culture", "label": "Entertainment & Culture", "group": "Creative & Culture", "query": "entertainment culture film music creators"},
    {"id": "travel_food", "label": "Travel & Food", "group": "Creative & Culture", "query": "travel food restaurants tourism"},
    {"id": "fitness_sports", "label": "Fitness & Sports", "group": "Health & Life", "query": "fitness sports training athletes"},
    {"id": "news_commentary", "label": "News & Commentary", "group": "Industry & World", "query": "world news today headlines"},
    {"id": "engineering", "label": "Engineering", "group": "Technology & Science", "query": "engineering technology manufacturing robotics"},
    {"id": "energy_climate", "label": "Energy & Climate", "group": "Technology & Science", "query": "energy climate renewable solar batteries"},
    {"id": "real_estate", "label": "Real Estate", "group": "Business & Money", "query": "real estate housing property market"},
    {"id": "law_policy", "label": "Law & Policy", "group": "Industry & World", "query": "law regulation policy government"},
    {"id": "agriculture", "label": "Agriculture & Food Tech", "group": "Industry & World", "query": "agriculture farming food technology"},
    {"id": "science", "label": "Science & Space", "group": "Technology & Science", "query": "science research space discovery"},
]
FIELD_BY_ID = {f["id"]: f for f in FIELDS}
# Professional filter organisation: five labelled groups, fixed order.
FIELD_GROUPS = ["Technology & Science", "Business & Money", "Health & Life",
                "Industry & World", "Creative & Culture"]


def fields_for(interests):
    picked = [FIELD_BY_ID[i] for i in (interests or []) if i in FIELD_BY_ID]
    return picked or [FIELD_BY_ID["tech_ai"], FIELD_BY_ID["marketing_growth"]]


def _embed_url(url):
    """YouTube/Vimeo story -> embeddable player URL, else ''."""
    m = re.search(r"(?:youtube\.com/watch\?v=|youtu\.be/|youtube\.com/shorts/)([\w-]{6,})", url or "")
    if m:
        return "https://www.youtube-nocookie.com/embed/" + m.group(1)
    m = re.search(r"vimeo\.com/(\d+)", url or "")
    return "https://player.vimeo.com/video/" + m.group(1) if m else ""


def _media_from_hit(h, url):
    image = next((str(h[k]) for k in ("image", "image_url", "thumbnail", "thumbnail_url",
                                       "og_image", "media_url", "enclosure_url")
                  if h.get(k) and str(h[k]).startswith("http")), "")
    video = next((str(h[k]) for k in ("video", "video_url", "og_video")
                  if h.get(k) and str(h[k]).startswith("http")), "")
    return image, video, _embed_url(url)


async def _headlines(field, limit=6):
    from public_discover import search_with_fallback
    try:
        hits = await asyncio.to_thread(search_with_fallback, field["query"], limit)
    except Exception:
        hits = []
    out = []
    for h in hits or []:
        title = str(h.get("title") or h.get("text") or "").strip()
        if title:
            url = h.get("url") or h.get("link") or ""
            image, video, embed = _media_from_hit(h, url)
            out.append({"title": title[:220], "url": url,
                        "source": h.get("source") or h.get("provider") or "News",
                        "image_url": image, "video_url": video, "embed_url": embed})
    return out[:limit]


def _public_url(url):
    try:
        u = urlparse(url or "")
        if u.scheme not in ("http", "https") or not u.hostname:
            return False
        if u.hostname in ("localhost",) or u.hostname.endswith(".local"):
            return False
        try:
            return ipaddress.ip_address(u.hostname).is_global
        except ValueError:
            return True  # a hostname, not an IP literal
    except Exception:
        return False


async def _og_media(url):
    """Article's own og:image / og:video, so cards look like daily news."""
    if not _public_url(url):
        return "", ""
    try:
        import httpx
        async with httpx.AsyncClient(timeout=4, follow_redirects=True,
                                     headers={"User-Agent": "PostryFeed/1.0"}) as client:
            r = await client.get(url)
        html = (r.text or "")[:200_000]
        def meta(prop):
            m = re.search(r'<meta[^>]+(?:property|name)=["\']' + prop +
                          r'["\'][^>]+content=["\']([^"\']+)', html, re.I) or \
                re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']' +
                          prop + r'["\']', html, re.I)
            return m.group(1).strip() if m else ""
        image = meta("og:image") or meta("twitter:image")
        video = meta("og:video:secure_url") or meta("og:video:url") or meta("og:video")
        return (image if image.startswith("http") else "",
                video if video.startswith("http") else "")
    except Exception:
        return "", ""


async def _enrich_media(per_field, cap=10):
    """Fill missing card images from the articles themselves (best effort)."""
    todo = [h for hits in per_field.values() for h in hits
            if not h.get("image_url") and h.get("url")][:cap]
    if not todo:
        return
    sem = asyncio.Semaphore(5)
    async def fill(h):
        async with sem:
            image, video = await _og_media(h["url"])
        h["image_url"] = h.get("image_url") or image
        h["video_url"] = h.get("video_url") or video
    await asyncio.gather(*(fill(h) for h in todo), return_exceptions=True)


def _unit_media(headline):
    if headline.get("embed_url"):
        return {"type": "video", "embed_url": headline["embed_url"],
                "image_url": headline.get("image_url", ""), "video_url": ""}
    if headline.get("video_url"):
        return {"type": "video", "video_url": headline["video_url"],
                "image_url": headline.get("image_url", ""), "embed_url": ""}
    if headline.get("image_url"):
        return {"type": "image", "image_url": headline["image_url"],
                "video_url": "", "embed_url": ""}
    return {"type": "none", "image_url": "", "video_url": "", "embed_url": ""}


def _match_headline(unit_headline, headlines, used):
    """Best unused source headline for an AI unit (for source + media)."""
    words = set(re.findall(r"[a-z0-9]{4,}", (unit_headline or "").lower()))
    best, best_score = None, -1
    for i, h in enumerate(headlines):
        if i in used:
            continue
        score = len(words & set(re.findall(r"[a-z0-9]{4,}", h["title"].lower())))
        if score > best_score:
            best, best_score = i, score
    if best is None and headlines:
        best = 0
    if best is not None:
        used.add(best)
        return headlines[best]
    return {"source": "News", "url": "", "image_url": "", "video_url": "", "embed_url": ""}


async def _ai_json(ctx, system, prompt):
    """One free AI call, no credit reservation. Returns dict or None."""
    try:
        import ai
        key = await ai.google_key_for(ctx.get("workspace_id"))
        if not key:
            return None
        out = await ai._google_complete(system, prompt + "\n\nRespond with valid JSON only, no code fences.", api_key=key)
        match = re.search(r"(\{.*\}|\[.*\])", out or "", re.S)
        return json.loads(match.group(1)) if match else None
    except Exception:
        return None


def _fallback_units(field, headlines):
    return [{"field": field["id"], "field_label": field["label"],
             "headline": h["title"], "why_it_matters": "Latest in " + field["label"] + " — open the source for detail.",
             "post_idea": "Share your take: what does this mean for " + field["label"] + "?",
             "source": h["source"], "url": h["url"], "media": _unit_media(h)}
            for h in headlines[:3]]


async def get_feed_prompt(user_id):
    doc = await db.feed_prefs.find_one({"user_id": user_id}, {"_id": 0})
    return (doc or {}).get("prompt", "")


async def set_feed_prompt(user_id, prompt):
    prompt = str(prompt or "").strip()[:600]
    await db.feed_prefs.update_one({"user_id": user_id},
                                   {"$set": {"user_id": user_id, "prompt": prompt}},
                                   upsert=True)
    return prompt


async def daily_feed(ctx, interests, field_id="", force=False):
    """No filter = Muse Feed stream (interests + prompt). Filter = one field."""
    fields = fields_for(interests)
    if field_id and field_id in FIELD_BY_ID:
        fields = [FIELD_BY_ID[field_id]]
    prompt = await get_feed_prompt(ctx["user_id"])
    today = date.today().isoformat()
    cache_key = {"user_id": ctx["user_id"], "kind": "daily", "day": today,
                 "fields": ",".join(f["id"] for f in fields),
                 "prompt": hashlib.sha1(prompt.encode()).hexdigest()[:12]}
    if not force:
        cached = await db.feed_reports.find_one(cache_key, {"_id": 0})
        if cached:
            return cached["report"]
    per_field = {}
    for f in fields[:6]:
        per_field[f["id"]] = await _headlines(f)
    await _enrich_media(per_field)
    briefing = ""
    units = []
    data = await _ai_json(ctx,
        "You write a personal daily Feed, like a morning newspaper for one "
        "creator. Only use the headlines given. Never invent facts, numbers "
        "or sources. Mix the fields into one stream, most important first.",
        ("The user's Feed prompt: " + prompt + "\n" if prompt else "") +
        "Their fields and today's headlines:\n" + json.dumps(
            {FIELD_BY_ID[k]["label"]: [h["title"] for h in v] for k, v in per_field.items()}) +
        '\nReturn {"briefing":"2-3 sentence morning briefing",'
        '"units":[{"field_label":"...","headline":"...","why_it_matters":"one sentence",'
        '"post_idea":"one ready-to-post angle"}]} with max 2 units per field, '
        'most important first, fields mixed like a newspaper front page.')
    if isinstance(data, dict) and data.get("units"):
        briefing = str(data.get("briefing") or "")
        label_to_field = {f["label"]: f for f in fields}
        used = {f["id"]: set() for f in fields}
        for u in data["units"][:12]:
            f = label_to_field.get(str(u.get("field_label") or ""), fields[0])
            src = _match_headline(u.get("headline"), per_field.get(f["id"]) or [], used[f["id"]])
            units.append({"field": f["id"], "field_label": f["label"],
                          "headline": str(u.get("headline") or "")[:220],
                          "why_it_matters": str(u.get("why_it_matters") or ""),
                          "post_idea": str(u.get("post_idea") or ""),
                          "source": src.get("source", "News"), "url": src.get("url", ""),
                          "media": _unit_media(src)})
    if not units:
        for f in fields[:6]:
            units += _fallback_units(f, per_field.get(f["id"]) or [])
        briefing = briefing or "Your daily check across " + ", ".join(f["label"] for f in fields[:6]) + "."
    for i, u in enumerate(units):
        u["kind"] = "lead" if i == 0 else ("video" if u["media"]["type"] == "video" else "story")
    report = {"kind": "daily", "day": today, "free": True, "briefing": briefing,
              "prompt": prompt,
              "fields": [{"id": f["id"], "label": f["label"]} for f in fields],
              "all_fields": [{"id": f["id"], "label": f["label"], "group": f["group"]} for f in FIELDS],
              "field_groups": FIELD_GROUPS,
              "filtered": bool(field_id),
              "units": units, "generated_at": now_iso()}
    await db.feed_reports.update_one(cache_key, {"$set": {**cache_key, "id": new_id(), "report": report}}, upsert=True)
    return report


async def weekly_report(ctx, interests, force=False):
    fields = fields_for(interests)
    week = (date.today() - timedelta(days=date.today().weekday())).isoformat()
    cache_key = {"user_id": ctx["user_id"], "kind": "weekly", "day": week,
                 "fields": ",".join(f["id"] for f in fields)}
    if not force:
        cached = await db.feed_reports.find_one(cache_key, {"_id": 0})
        if cached:
            return cached["report"]
    per_field = {}
    for f in fields[:6]:
        per_field[f["id"]] = await _headlines(f, limit=8)
    await _enrich_media(per_field)
    data = await _ai_json(ctx,
        "You are a career and trends analyst. Only use the headlines given for trends. Courses: name real, well-known course topics/providers only as suggestions to search, no invented prices or links.",
        "User fields: " + ", ".join(f["label"] for f in fields) +
        "\nThis week's headlines:\n" + json.dumps(
            {FIELD_BY_ID[k]["label"]: [h["title"] for h in v] for k, v in per_field.items()}) +
        '\nReturn {"trends":[{"field_label":"...","trend":"...","signal":"why it is moving","opportunity":"content or career opportunity"}],'
        '"career_plan":{"keep_up":["weekly habits to stay current"],"upgrade":["skills to learn next, in order"],'
        '"courses":[{"title":"course topic","provider":"provider to search","why":"why now","time":"hours per week"}],'
        '"next_30_days":["week 1..4 actions"]}}')
    if not isinstance(data, dict) or not data.get("trends"):
        data = {"trends": [{"field_label": f["label"], "trend": (per_field.get(f["id"]) or [{}])[0].get("title", "Quiet week"),
                            "signal": "Top headline this week.", "opportunity": "Post your take and ask your audience."}
                           for f in fields[:6]],
                "career_plan": {"keep_up": ["Read your daily Feed briefing", "Post one take per field each week"],
                                "upgrade": ["Deepen your strongest field", "Learn the AI tools of your field"],
                                "courses": [{"title": f["label"] + " fundamentals refresher", "provider": "Coursera / edX / YouTube",
                                             "why": "Stay current in " + f["label"], "time": "2h/week"} for f in fields[:3]],
                                "next_30_days": ["Week 1: pick one trend", "Week 2: publish 3 posts on it",
                                                 "Week 3: start one course", "Week 4: review results, repeat"]}}
    label_to_field = {f["label"]: f for f in fields}
    for t in (data.get("trends") or []):
        f = label_to_field.get(str(t.get("field_label") or ""))
        top = (per_field.get(f["id"]) or [{}])[0] if f else {}
        t["media"] = _unit_media(top)
        t["url"] = top.get("url", "")
    report = {"kind": "weekly", "week_of": week, "free": True,
              "fields": [{"id": f["id"], "label": f["label"]} for f in fields],
              "trends": data.get("trends") or [], "career_plan": data.get("career_plan") or {},
              "generated_at": now_iso()}
    await db.feed_reports.update_one(cache_key, {"$set": {**cache_key, "id": new_id(), "report": report}}, upsert=True)
    return report
