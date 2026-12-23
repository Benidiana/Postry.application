import os

from youtube_api import SCOPES as YOUTUBE_SCOPES
from youtube_api import TEXT_POST_NOTE, configured as youtube_configured
from youtube_api import redirect_uri as youtube_redirect_uri

# Capabilities reflect what Postry implements through each platform's official API.
PLATFORMS = {
    "linkedin": {"name": "LinkedIn", "limit": 3000, "media_required": False, "video_only": False, "connect": "oauth",
                 "env": ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
                 "auth_url": "https://www.linkedin.com/oauth/v2/authorization",
                 "token_url": "https://www.linkedin.com/oauth/v2/accessToken",
                 "scope": "openid profile email w_member_social",
                 "can_publish": True, "can_reply": False,
                 "reply_note": "LinkedIn comment replies need Community Management API partner access, which standard member scopes do not include."},
    "x": {"name": "X", "limit": 280, "media_required": False, "video_only": False, "connect": "oauth",
          "env": ["X_CLIENT_ID", "X_CLIENT_SECRET"],
          "auth_url": "https://twitter.com/i/oauth2/authorize",
          "token_url": "https://api.x.com/2/oauth2/token",
          "scope": "tweet.read tweet.write users.read offline.access media.write bookmark.read like.read like.write",
          "can_publish": True, "can_reply": True, "reply_note": ""},
    "instagram": {"name": "Instagram", "limit": 2200, "media_required": True, "video_only": False, "connect": "oauth",
                  "env": ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"],
                  "auth_url": "https://www.instagram.com/oauth/authorize",
                  "token_url": "https://api.instagram.com/oauth/access_token",
                  "scope": "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments",
                  "can_publish": True, "can_reply": True, "reply_note": ""},
    "facebook": {"name": "Facebook", "limit": 63206, "media_required": False, "video_only": False, "connect": "oauth",
                 "env": ["META_APP_ID", "META_APP_SECRET"],
                 "auth_url": "https://www.facebook.com/v19.0/dialog/oauth",
                 "token_url": "https://graph.facebook.com/v19.0/oauth/access_token",
                 "scope": "pages_manage_posts,pages_read_engagement,pages_show_list,pages_manage_engagement,business_management",
                 "can_publish": True, "can_reply": True, "reply_note": ""},
    "threads": {"name": "Threads", "limit": 500, "media_required": False, "video_only": False, "connect": "oauth",
                "env": ["THREADS_APP_ID", "THREADS_APP_SECRET"],
                "auth_url": "https://threads.net/oauth/authorize",
                "token_url": "https://graph.threads.net/oauth/access_token",
                "scope": "threads_basic,threads_content_publish,threads_manage_replies,threads_read_replies,threads_keyword_search",
                "can_publish": True, "can_reply": True, "reply_note": ""},
    "bluesky": {"name": "Bluesky", "limit": 300, "media_required": False, "video_only": False, "connect": "app_password", "env": [],
                "can_publish": True, "can_reply": True, "reply_note": ""},
    "mastodon": {"name": "Mastodon", "limit": 500, "media_required": False, "video_only": False, "connect": "mastodon", "env": [],
                 "can_publish": True, "can_reply": True, "reply_note": ""},
    "tiktok": {"name": "TikTok", "limit": 2200, "media_required": True, "video_only": False, "connect": "oauth",
               "env": ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
               "auth_url": "https://www.tiktok.com/v2/auth/authorize/",
               "token_url": "https://open.tiktokapis.com/v2/oauth/token/",
               "scope": "user.info.basic,video.publish,video.upload",
               "can_publish": True, "can_reply": False,
               "reply_note": "TikTok comment replies need extra partner approval beyond the standard posting scopes."},
    "youtube": {"name": "YouTube", "limit": 5000, "media_required": True, "video_only": True, "connect": "oauth",
                "env": ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
                "auth_url": "https://accounts.google.com/o/oauth2/v2/auth",
                "token_url": "https://oauth2.googleapis.com/token",
                "scope": YOUTUBE_SCOPES,
                "can_publish": True, "can_reply": True, "reply_note": ""},
}

PUBLISHING = frozenset(k for k, p in PLATFORMS.items() if p.get("can_publish"))
REPLYING = frozenset(k for k, p in PLATFORMS.items() if p.get("can_reply"))


def is_configured(key: str) -> bool:
    if key == "youtube":
        return youtube_configured()
    return all((os.environ.get(v) or "").strip() for v in PLATFORMS[key]["env"])


def public_platforms(redirect_origin: str = "") -> list[dict]:
    origin = (redirect_origin or "").rstrip("/")
    out = []
    for k, p in PLATFORMS.items():
        oauth_like = p["connect"] in ("oauth", "mastodon")
        out.append({
            "key": k,
            "name": p["name"],
            "limit": p["limit"],
            "media_required": p["media_required"],
            "video_only": p["video_only"],
            "connect": p["connect"],
            "configured": is_configured(k) if p["env"] else True,
            "required_env": p["env"],
            "redirect_uri": (
                youtube_redirect_uri(origin) if k == "youtube" and origin
                else ((os.environ.get({"linkedin": "LINKEDIN_REDIRECT_URI", "instagram": "INSTAGRAM_REDIRECT_URI", "tiktok": "TIKTOK_REDIRECT_URI"}.get(k, ""), "") or "").strip()
                      or (f"{origin}/api/oauth/{k}/callback" if origin and oauth_like else ""))
            ),
            "publishing_supported": bool(p.get("can_publish")),
            "can_publish": bool(p.get("can_publish")),
            "can_reply": bool(p.get("can_reply")),
            "reply_note": p.get("reply_note") or "",
        })
    return out


def validate_post(post: dict, channels: list[dict], media: list[dict]) -> list[str]:
    errors = []
    if not channels:
        errors.append("Select at least one channel.")
    for ch in channels:
        p = PLATFORMS[ch["platform"]]
        text = (post.get("platform_captions") or {}).get(ch["platform"]) or post.get("caption", "")
        if not text.strip() and not media:
            errors.append(f"{p['name']}: caption is empty.")
        if len(text) > p["limit"]:
            errors.append(f"{p['name']}: caption is {len(text)} characters, limit is {p['limit']}.")
        if ch["platform"] == "youtube" and not any(m.get("kind") == "video" for m in media):
            errors.append(TEXT_POST_NOTE)
            continue
        if ch["platform"] == "instagram" and not media:
            errors.append("Instagram: an image or video is required.")
        elif ch["platform"] == "tiktok" and not media:
            errors.append("TikTok requires a video or photo media attachment.")
        elif p["media_required"] and not media:
            errors.append(f"{p['name']}: a media attachment is required.")
        if p["video_only"] and media and not any(m["kind"] == "video" for m in media):
            errors.append(f"{p['name']}: a video attachment is required.")
        if ch.get("status") == "paused":
            errors.append(f"{ch['display_name']}: channel is paused.")
    return errors
