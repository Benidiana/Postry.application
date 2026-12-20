"""Public Facebook, LinkedIn, and TikTok discovery with mocked HTTP."""
import json
import os

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.setdefault("DB_NAME", "postry_public_discover_test")

from starlette.testclient import TestClient  # noqa: E402

from core import db, encrypt, new_id  # noqa: E402
from public_discover import (  # noqa: E402
    canonical_facebook_url,
    canonical_linkedin_url,
    canonical_tiktok_url,
    clear_cache,
    dedupe_public_posts,
    discover_facebook_public,
    discover_linkedin_public,
    discover_public,
    discover_tiktok_public,
    facebook_external_id,
    fetch_tiktok_oembed,
    linkedin_external_id,
    looks_like_facebook_post,
    looks_like_linkedin_post,
    looks_like_tiktok_post,
    merge_official_and_public,
    normalize_public_post,
    search_with_fallback,
    tiktok_external_id,
)
from server import app  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}

FB_POST = "https://www.facebook.com/OpenViewVenture/posts/kyle-poyark-shares-pricing/10165577282695405/"
LI_POST = "https://www.linkedin.com/posts/naman07gupta_ai-saas-pricing-activity-7527008041259626497-HcB7"
LI_PULSE = "https://www.linkedin.com/pulse/per-seat-pricing-collapsing-heres-what-replaces-robbie-cluett-tyacc"
TT_VIDEO = "https://www.tiktok.com/@ahormozi/video/7703709587253349645"
TT_VIDEO_2 = "https://www.tiktok.com/@marcinteodoru/video/7700076915679415582"
TT_THUMB = "https://p16-common-sign.tiktokcdn-us.com/tos/cover.image"
TT_AVATAR = "https://p16-common-sign.tiktokcdn-us.com/tos/avatar.jpeg"


def _rss(items: list[dict]) -> str:
    body = []
    for item in items:
        body.append(
            "<item>"
            f"<title>{item['title']}</title>"
            f"<link>{item['link']}</link>"
            f"<guid>{item.get('guid') or item['link']}</guid>"
            f"<pubDate>{item.get('pubDate') or 'Sat, 19 Dec 2026 12:00:00 GMT'}</pubDate>"
            f"<description>{item.get('description') or item['title']}</description>"
            f"<source url=\"{item.get('source') or 'https://www.facebook.com'}\">{item.get('source_name') or 'Facebook'}</source>"
            "</item>"
        )
    return "<?xml version=\"1.0\"?><rss version=\"2.0\"><channel>" + "".join(body) + "</channel></rss>"


class FakeResp:
    def __init__(self, status_code=200, text="", url=""):
        self.status_code = status_code
        self.text = text
        self.content = text.encode("utf-8")
        self.url = url or ""

    def json(self):
        try:
            return json.loads(self.text or "{}")
        except Exception:
            return {}


def _gnews_article_page(article_id: str) -> str:
    return (
        f'<html><body data-n-a-sg="sig-{article_id}" data-n-a-ts="1797784482">'
        f"{article_id}</body></html>"
    )


def _batch_body(url: str) -> str:
    return f')]}}\'\n\n[["wrb.fr","Fbv4je","[\\"garturlres\\",\\"{url}\\",1]",null,null,null,"generic"]]'


def setup_function():
    clear_cache()


def test_url_normalisation_and_ids():
    assert canonical_facebook_url("https://m.facebook.com/OpenViewVenture/posts/kyle/10165577282695405/?ref=share") == (
        "https://www.facebook.com/OpenViewVenture/posts/kyle/10165577282695405"
    )
    assert looks_like_facebook_post(FB_POST) is True
    assert looks_like_facebook_post("https://www.facebook.com/login") is False
    assert facebook_external_id(FB_POST) == "10165577282695405"
    assert canonical_linkedin_url(LI_POST + "?trk=public") == LI_POST
    assert looks_like_linkedin_post(LI_POST) is True
    assert looks_like_linkedin_post(LI_PULSE) is True
    assert looks_like_linkedin_post("https://www.linkedin.com/company/linkedin") is False
    assert linkedin_external_id(LI_POST) == "li-7527008041259626497"
    assert canonical_tiktok_url(TT_VIDEO + "?lang=en") == TT_VIDEO
    assert looks_like_tiktok_post(TT_VIDEO) is True
    assert looks_like_tiktok_post("https://www.tiktok.com/@ahormozi") is False
    assert looks_like_tiktok_post("https://www.tiktok.com/tag/saas") is False
    assert tiktok_external_id(TT_VIDEO) == "7703709587253349645"


def test_normalize_public_post_schema_and_engagement():
    post = normalize_public_post(
        platform="facebook",
        url=FB_POST,
        title="Kyle Poyark shares usage-based pricing - Facebook",
        snippet="1.2K likes · 40 comments · 12 shares",
        published="2026-12-19T12:00:00+00:00",
        source="facebook_public",
    )
    assert post["platform"] == "facebook"
    assert post["external_id"] == "10165577282695405"
    assert post["url"].startswith("https://www.facebook.com/OpenViewVenture/posts/")
    assert post["likes"] == 1200
    assert post["replies"] == 40
    assert post["reposts"] == 12
    assert post["views"] >= 1200
    assert post["remote_engage"] is False
    assert post["source"] == "facebook_public"
    assert "usage-based pricing" in post["text"]
    leftover = normalize_public_post(
        platform="facebook",
        url=FB_POST,
        title="Simple, predictable pricing Facebook",
        snippet="Simple, predictable pricing Facebook",
        source="facebook_public",
    )
    assert leftover["text"] == "Simple, predictable pricing"

    li = normalize_public_post(
        platform="linkedin",
        url=LI_POST,
        title="#ai #saas #pricing | Naman Gupta",
        snippet="Nvidia’s CEO said pricing pages are getting creative.",
        source="linkedin_public",
        likes=6,
        replies=1,
    )
    assert li["platform"] == "linkedin"
    assert li["author_handle"] == "naman07gupta"
    assert li["likes"] == 6
    assert li["remote_engage"] is False

    tt = normalize_public_post(
        platform="tiktok",
        url=TT_VIDEO,
        title="Don’t stop trying because it didn’t work - TikTok",
        snippet="Don’t stop trying because it didn’t work",
        source="tiktok_public",
        likes=230,
        replies=12,
        views=10300,
        author_name="Alex Hormozi",
        author_handle="ahormozi",
        media=[{"kind": "video", "url": "https://www.tiktok.com/player/v1/7703709587253349645", "poster": TT_THUMB}],
    )
    assert tt["platform"] == "tiktok"
    assert tt["external_id"] == "7703709587253349645"
    assert tt["author_handle"] == "ahormozi"
    assert tt["source"] == "tiktok_public"
    assert tt["remote_engage"] is False
    assert tt["media"][0]["kind"] == "video"
    assert "didn’t work" in tt["text"] or "didn't work" in tt["text"]


def test_dedupe_and_merge_prefers_official():
    official = [{
        "platform": "facebook",
        "external_id": "10165577282695405",
        "url": FB_POST.rstrip("/"),
        "text": "Official Graph copy",
        "source": "facebook_search",
    }]
    public = [
        normalize_public_post(platform="facebook", url=FB_POST, title="Public copy", snippet="Public copy", source="facebook_public"),
        normalize_public_post(platform="facebook", url=FB_POST, title="Public copy again", snippet="Public copy again", source="facebook_public"),
        normalize_public_post(
            platform="facebook",
            url="https://www.facebook.com/natgeo/posts/wildlife/10150353677428951/",
            title="Wildlife",
            snippet="Wildlife",
            source="facebook_public",
        ),
    ]
    deduped = dedupe_public_posts(public)
    assert len(deduped) == 2
    tiktok_dupes = dedupe_public_posts([
        normalize_public_post(platform="tiktok", url=TT_VIDEO, title="Pricing clip", snippet="Pricing clip", source="tiktok_public"),
        normalize_public_post(platform="tiktok", url=TT_VIDEO + "?lang=en", title="Pricing clip again", snippet="Pricing clip again", source="tiktok_public"),
    ])
    assert len(tiktok_dupes) == 1
    merged = merge_official_and_public(official, public)
    assert merged[0]["text"] == "Official Graph copy"
    assert len(merged) == 2
    assert merged[1]["external_id"] == "10150353677428951"


def test_facebook_public_discovery_from_google_news(monkeypatch):
    rss = _rss([{
        "title": "Kyle Poyark shares usage-based pricing - Facebook",
        "link": "https://news.google.com/rss/articles/ARTFB1",
        "guid": "ARTFB1",
        "description": "A public Page post about SaaS pricing",
    }])

    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "news.google.com/rss/search" in url:
            return FakeResp(200, rss, url)
        if "news.google.com/rss/articles/ARTFB1" in url or "news.google.com/articles/ARTFB1" in url:
            return FakeResp(200, _gnews_article_page("ARTFB1"), url)
        raise AssertionError(f"unexpected GET {url}")

    def fake_post(url, data=None, headers=None, timeout=8, allow_redirects=True):
        assert "batchexecute" in url
        return FakeResp(200, _batch_body(FB_POST), url)

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    monkeypatch.setattr("public_discover.requests.post", fake_post)
    posts = discover_facebook_public(mode="topic", topic="SaaS pricing", limit=5)
    assert posts
    assert posts[0]["platform"] == "facebook"
    assert posts[0]["external_id"] == "10165577282695405"
    assert posts[0]["url"].startswith("https://www.facebook.com/")
    assert posts[0]["source"] == "facebook_public"
    assert "pricing" in posts[0]["text"].lower()


def test_linkedin_public_discovery_enriches_metadata(monkeypatch):
    rss = _rss([{
        "title": "Nvidia pricing pages are getting creative - LinkedIn",
        "link": "https://news.google.com/rss/articles/ARTLI1",
        "guid": "ARTLI1",
        "description": "Short snippet",
        "source": "https://www.linkedin.com",
        "source_name": "LinkedIn",
    }])
    li_html = """
    <html><head>
    <meta property="og:title" content="#ai #saas #pricing | Naman Gupta" />
    <meta property="og:description" content="Nvidia’s CEO said pricing pages are getting creative." />
    <meta property="og:image" content="https://media.licdn.com/dms/image/cover.jpg" />
    <script type="application/ld+json">
    {"@type":"SocialMediaPosting","articleBody":"Nvidia’s CEO said pricing pages are getting creative.","datePublished":"2026-11-13T14:02:42.082Z","author":{"name":"Naman Gupta"},"commentCount":1,"interactionStatistic":[{"interactionType":"http://schema.org/LikeAction","userInteractionCount":6}]}
    </script>
    </head></html>
    """

    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "news.google.com/rss/search" in url:
            return FakeResp(200, rss, url)
        if "news.google.com/rss/articles/ARTLI1" in url or "news.google.com/articles/ARTLI1" in url:
            return FakeResp(200, _gnews_article_page("ARTLI1"), url)
        if "linkedin.com/posts/" in url:
            return FakeResp(200, li_html, LI_POST)
        raise AssertionError(f"unexpected GET {url}")

    def fake_post(url, data=None, headers=None, timeout=8, allow_redirects=True):
        return FakeResp(200, _batch_body(LI_POST), url)

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    monkeypatch.setattr("public_discover.requests.post", fake_post)
    posts = discover_linkedin_public(mode="topic", topic="SaaS pricing", limit=5)
    assert posts
    assert posts[0]["platform"] == "linkedin"
    assert posts[0]["external_id"] == "li-7527008041259626497"
    assert posts[0]["author_name"] == "Naman Gupta"
    assert posts[0]["likes"] == 6
    assert posts[0]["replies"] == 1
    assert posts[0]["media"][0]["url"].startswith("https://media.licdn.com/")
    assert posts[0]["posted_at"].startswith("2026-11-13")


def test_search_falls_back_when_google_news_rate_limits(monkeypatch):
    bing = _rss([{
        "title": "Public pricing post",
        "link": FB_POST,
        "description": "Bing fallback snippet about pricing",
    }])
    calls = {"gnews": 0, "bing": 0, "ddg": 0}

    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "r.jina.ai/" in url:
            return FakeResp(429, "rate limited", url)
        if "news.google.com/rss/search" in url:
            calls["gnews"] += 1
            return FakeResp(429, "rate limited", url)
        if "bing.com/search" in url:
            calls["bing"] += 1
            return FakeResp(200, bing, url)
        if "duckduckgo.com" in url:
            calls["ddg"] += 1
            return FakeResp(403, "blocked", url)
        raise AssertionError(f"unexpected GET {url}")

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    hits = search_with_fallback("site:facebook.com SaaS pricing", limit=5)
    assert calls["gnews"] == 1
    assert calls["bing"] == 1
    assert hits[0]["url"] == FB_POST
    posts = discover_facebook_public(mode="topic", topic="SaaS pricing", limit=5)
    assert posts[0]["external_id"] == "10165577282695405"


def test_search_falls_back_to_ddg_when_bing_empty(monkeypatch):
    ddg_html = f'<html><a class="result__a" href="{LI_POST}">Naman Gupta on SaaS pricing</a></html>'

    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "news.google.com/rss/search" in url:
            return FakeResp(200, _rss([]), url)
        if "bing.com/search" in url:
            return FakeResp(200, _rss([]), url)
        if "duckduckgo.com" in url:
            return FakeResp(200, ddg_html, url)
        if "linkedin.com/posts/" in url:
            return FakeResp(200, "<html></html>", LI_POST)
        raise AssertionError(f"unexpected GET {url}")

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    posts = discover_linkedin_public(mode="topic", topic="SaaS pricing", limit=5)
    assert posts
    assert posts[0]["url"] == LI_POST
    assert posts[0]["platform"] == "linkedin"


def test_google_rate_limit_resolves_via_jina(monkeypatch):
    rss = _rss([{
        "title": "Kyle Poyark shares usage-based pricing - Facebook",
        "link": "https://news.google.com/rss/articles/ARTFB429",
        "guid": "ARTFB429",
        "description": "A public Page post about SaaS pricing",
    }])

    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "r.jina.ai/" in url:
            return FakeResp(200, f"Title: OpenView\nFinal URL: {FB_POST}\n", url)
        if "news.google.com/rss/search" in url:
            return FakeResp(200, rss, url)
        if "news.google.com/rss/articles/ARTFB429" in url or "news.google.com/articles/ARTFB429" in url:
            resp = FakeResp(429, "sorry", "https://www.google.com/sorry/index")
            return resp
        raise AssertionError(f"unexpected GET {url}")

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    posts = discover_facebook_public(mode="topic", topic="SaaS pricing", limit=5)
    assert posts
    assert posts[0]["external_id"] == "10165577282695405"
    assert posts[0]["url"].startswith("https://www.facebook.com/OpenViewVenture/posts/")


def test_empty_search_returns_no_fabricated_posts(monkeypatch):
    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "news.google.com" in url or "bing.com" in url or "duckduckgo.com" in url:
            return FakeResp(200, _rss([]) if "rss" in url or "bing.com" in url else "<html></html>", url)
        raise AssertionError(f"unexpected GET {url}")

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    assert discover_public("facebook", mode="topic", topic="zzzxxyy-no-such-topic", limit=5) == []
    assert discover_public("linkedin", mode="topic", topic="zzzxxyy-no-such-topic", limit=5) == []
    assert discover_public("tiktok", mode="topic", topic="zzzxxyy-no-such-topic", limit=5) == []


def test_discover_endpoint_merges_public_facebook_posts(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "facebook",
            "display_name": "Studio Page", "handle": "Studio Page", "external_id": "page1",
            "status": "connected", "is_sample": False, "credentials": encrypt("fb-token"),
        })

    import asyncio
    asyncio.run(plant())

    async def fake_discover(channel, **kwargs):
        return [], None, "Facebook Page Public Content Access is required to read other Pages’ posts."

    public_post = normalize_public_post(
        platform="facebook",
        url=FB_POST,
        title="Public SaaS pricing post",
        snippet="Public SaaS pricing post",
        source="facebook_public",
    )

    monkeypatch.setattr("routes.viral.fetch_discover", fake_discover)
    monkeypatch.setattr("routes.viral.discover_public", lambda platform, **k: [public_post] if platform == "facebook" else [])
    r = client.get("/api/viral/discover", headers=OWNER, params={"platform": "facebook", "topic": "SaaS pricing", "min_likes": 0})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["posts"]
    assert body["posts"][0]["platform"] == "facebook"
    assert body["posts"][0]["external_id"] == "10165577282695405"
    assert body["posts"][0]["source"] == "facebook_public"
    assert body["posts"][0]["remote_engage"] is False
    assert "Public Content Access" not in (body.get("warning") or "")

    like = client.post("/api/viral/engage/like", headers=OWNER, json={
        "external_id": "10165577282695405", "liked": True, "platform": "facebook",
    })
    assert like.status_code == 409, like.text
    assert "Open this post on Facebook" in like.json()["detail"]


def test_discover_endpoint_returns_public_linkedin_without_channel(monkeypatch):
    public_post = normalize_public_post(
        platform="linkedin",
        url=LI_POST,
        title="Public LinkedIn pricing post",
        snippet="Public LinkedIn pricing post",
        source="linkedin_public",
        likes=6,
    )
    monkeypatch.setattr("routes.viral.discover_public", lambda platform, **k: [public_post] if platform == "linkedin" else [])
    r = client.get("/api/viral/discover", headers=OWNER, params={"platform": "linkedin", "topic": "SaaS pricing", "min_likes": 0})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["posts"]
    assert body["posts"][0]["platform"] == "linkedin"
    assert body["source"] == "linkedin"


def _tiktok_oembed(url: str = TT_VIDEO) -> str:
    video_id = url.rstrip("/").split("/")[-1]
    handle = "ahormozi" if "ahormozi" in url else "marcinteodoru"
    name = "Alex Hormozi" if handle == "ahormozi" else "Marcin AI"
    title = "Don’t stop trying because it didn’t work" if handle == "ahormozi" else "I built an entire SaaS platform in 25 minutes"
    return json.dumps({
        "version": "1.0",
        "type": "video",
        "title": title,
        "author_name": name,
        "author_url": f"https://www.tiktok.com/@{handle}",
        "thumbnail_url": TT_THUMB,
        "embed_product_id": video_id,
        "provider_name": "TikTok",
    })


def _tiktok_page(url: str = TT_VIDEO) -> str:
    video_id = url.rstrip("/").split("/")[-1]
    handle = "ahormozi" if "ahormozi" in url else "marcinteodoru"
    name = "Alex Hormozi" if handle == "ahormozi" else "Marcin AI"
    desc = "Don’t stop trying because it didn’t work #saas #pricing" if handle == "ahormozi" else "I built an entire SaaS platform #saas"
    payload = {
        "__DEFAULT_SCOPE__": {
            "webapp.video-detail": {
                "itemInfo": {
                    "itemStruct": {
                        "id": video_id,
                        "desc": desc,
                        "createTime": 1793659681,
                        "author": {
                            "uniqueId": handle,
                            "nickname": name,
                            "avatarThumb": TT_AVATAR,
                        },
                        "stats": {"diggCount": 230, "shareCount": 4, "commentCount": 12, "playCount": 10300},
                        "video": {"cover": TT_THUMB, "originCover": TT_THUMB},
                    }
                }
            }
        }
    }
    return (
        "<html><head></head><body>"
        f'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">{json.dumps(payload)}</script>'
        "</body></html>"
    )


def test_tiktok_oembed_enrichment(monkeypatch):
    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "tiktok.com/oembed" in url:
            assert (params or {}).get("url") == TT_VIDEO
            return FakeResp(200, _tiktok_oembed(), url)
        raise AssertionError(f"unexpected GET {url}")

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    meta = fetch_tiktok_oembed(TT_VIDEO)
    assert meta["title"].startswith("Don’t stop trying")
    assert meta["author_name"] == "Alex Hormozi"
    assert meta["author_handle"] == "ahormozi"
    assert meta["media"][0]["poster"] == TT_THUMB
    assert meta["media"][0]["kind"] == "video"


def test_tiktok_public_discovery_from_google_news(monkeypatch):
    rss = _rss([{
        "title": "Don’t stop trying because it didn’t work - TikTok",
        "link": "https://news.google.com/rss/articles/ARTTT1",
        "guid": "ARTTT1",
        "description": "A public TikTok about persistence and pricing",
        "source": "https://www.tiktok.com",
        "source_name": "TikTok",
    }])

    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "news.google.com/rss/search" in url:
            return FakeResp(200, rss, url)
        if "news.google.com/rss/articles/ARTTT1" in url or "news.google.com/articles/ARTTT1" in url:
            return FakeResp(200, _gnews_article_page("ARTTT1"), url)
        if "tiktok.com/oembed" in url:
            return FakeResp(200, _tiktok_oembed(), url)
        if "tiktok.com/@ahormozi/video/" in url or url.rstrip("/").endswith("/video/7703709587253349645"):
            return FakeResp(200, _tiktok_page(), TT_VIDEO)
        raise AssertionError(f"unexpected GET {url}")

    def fake_post(url, data=None, headers=None, timeout=8, allow_redirects=True):
        return FakeResp(200, _batch_body(TT_VIDEO), url)

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    monkeypatch.setattr("public_discover.requests.post", fake_post)
    posts = discover_tiktok_public(mode="topic", topic="SaaS pricing", limit=5)
    assert posts
    assert posts[0]["platform"] == "tiktok"
    assert posts[0]["external_id"] == "7703709587253349645"
    assert posts[0]["author_name"] == "Alex Hormozi"
    assert posts[0]["author_handle"] == "ahormozi"
    assert posts[0]["likes"] == 230
    assert posts[0]["views"] == 10300
    assert posts[0]["media"][0]["poster"] == TT_THUMB
    assert posts[0]["source"] == "tiktok_public"
    assert posts[0]["url"] == TT_VIDEO


def test_tiktok_url_handle_and_hashtag_queries(monkeypatch):
    seen = {"queries": []}

    def fake_get(url, params=None, headers=None, timeout=8, allow_redirects=True):
        if "tiktok.com/oembed" in url:
            target = (params or {}).get("url") or TT_VIDEO
            return FakeResp(200, _tiktok_oembed(target), url)
        if "tiktok.com/@" in url and "/video/" in url:
            return FakeResp(200, _tiktok_page(url.split("?")[0]), url)
        if "news.google.com/rss/search" in url:
            query = (params or {}).get("q") or ""
            seen["queries"].append(query)
            link = TT_VIDEO if "@ahormozi" in query else TT_VIDEO_2
            article = "ARTTTURL" if link == TT_VIDEO else "ARTTTHASH"
            return FakeResp(200, _rss([{
                "title": "Public TikTok - TikTok",
                "link": f"https://news.google.com/rss/articles/{article}",
                "guid": article,
                "source": "https://www.tiktok.com",
                "source_name": "TikTok",
            }]), url)
        if "news.google.com/rss/articles/ARTTTURL" in url or "news.google.com/articles/ARTTTURL" in url:
            return FakeResp(200, _gnews_article_page("ARTTTURL"), url)
        if "news.google.com/rss/articles/ARTTTHASH" in url or "news.google.com/articles/ARTTTHASH" in url:
            return FakeResp(200, _gnews_article_page("ARTTTHASH"), url)
        if "r.jina.ai/" in url:
            return FakeResp(200, f"[SaaS clip]({TT_VIDEO_2})", url)
        raise AssertionError(f"unexpected GET {url} params={params}")

    def fake_post(url, data=None, headers=None, timeout=8, allow_redirects=True):
        body = data.get("f.req") if isinstance(data, dict) else ""
        resolved = TT_VIDEO_2 if "ARTTTHASH" in str(body) else TT_VIDEO
        return FakeResp(200, _batch_body(resolved), url)

    monkeypatch.setattr("public_discover.requests.get", fake_get)
    monkeypatch.setattr("public_discover.requests.post", fake_post)

    by_url = discover_tiktok_public(mode="topic", topic=TT_VIDEO, limit=3)
    assert len(by_url) == 1
    assert by_url[0]["external_id"] == "7703709587253349645"
    assert by_url[0]["author_handle"] == "ahormozi"

    by_handle = discover_tiktok_public(mode="author", author="@ahormozi", limit=3)
    assert by_handle
    assert by_handle[0]["platform"] == "tiktok"
    assert any("site:tiktok.com/@ahormozi" in q for q in seen["queries"])

    by_tag = discover_tiktok_public(mode="topic", topic="#saas", limit=3)
    assert by_tag
    assert by_tag[0]["external_id"] == "7700076915679415582"
    assert any("#saas" in q or "/tag/saas" in q for q in seen["queries"])


def test_tiktok_dedupes_official_and_public():
    official = [{
        "platform": "tiktok",
        "external_id": "7703709587253349645",
        "url": TT_VIDEO,
        "text": "Official Display API copy",
        "source": "tiktok_following",
    }]
    public = [
        normalize_public_post(platform="tiktok", url=TT_VIDEO, title="Public copy", snippet="Public copy", source="tiktok_public"),
        normalize_public_post(platform="tiktok", url=TT_VIDEO_2, title="Another public clip", snippet="Another public clip", source="tiktok_public"),
    ]
    merged = merge_official_and_public(official, public)
    assert merged[0]["text"] == "Official Display API copy"
    assert len(merged) == 2
    assert merged[1]["external_id"] == "7700076915679415582"


def test_discover_endpoint_returns_public_tiktok_without_channel(monkeypatch):
    public_post = normalize_public_post(
        platform="tiktok",
        url=TT_VIDEO,
        title="Public TikTok pricing clip",
        snippet="Public TikTok pricing clip",
        source="tiktok_public",
        media=[{"kind": "video", "url": "https://www.tiktok.com/player/v1/7703709587253349645", "poster": TT_THUMB}],
    )
    monkeypatch.setattr("routes.viral.discover_public", lambda platform, **k: [public_post] if platform == "tiktok" else [])
    r = client.get("/api/viral/discover", headers=OWNER, params={"platform": "tiktok", "topic": "SaaS pricing", "min_likes": 0})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["posts"]
    assert body["posts"][0]["platform"] == "tiktok"
    assert body["posts"][0]["source"] == "tiktok_public"
    assert body["posts"][0]["remote_engage"] is False
    assert body["source"] == "tiktok"

    like = client.post("/api/viral/engage/like", headers=OWNER, json={
        "external_id": "7703709587253349645", "liked": True, "platform": "tiktok",
    })
    assert like.status_code == 409, like.text


def test_tiktok_site_verification_file():
    r = client.get("/tiktokusW5kGzypIOXkprNgUmm62CHGVKJCftO.txt")
    assert r.status_code == 200, r.text
    assert r.text == "tiktok-developers-site-verification=usW5kGzypIOXkprNgUmm62CHGVKJCftO"
    assert r.headers["content-type"].startswith("text/plain")
