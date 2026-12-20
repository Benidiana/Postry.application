"""Fetch Viral Library posts from every connected live channel.

Sample channels never reach this module: callers must pass only live,
connected accounts. Each helper uses the platform API that the granted
OAuth scopes allow, and returns a warning when a partner permission is missing.
"""
from __future__ import annotations

from starlette.concurrency import run_in_threadpool

import facebook_api
import instagram_api
import linkedin_api
import mastodon_api
import threads_api
import tiktok_api
import youtube_api
from bluesky_api import (
    discover_publisher as bsky_discover_publisher,
    list_timeline as bsky_list_timeline,
    list_trending as bsky_list_trending,
    search_posts as bsky_search_posts,
    session_from_channel as bsky_session_from_channel,
)
from channel_tokens import bearer as channel_bearer
from core import decrypt
from publisher import x_bearer, youtube_bearer
from viral_capabilities import LIVE_PLATFORMS
from x_api import (
    discover_publisher as x_discover_publisher,
    list_bookmarks,
    list_following_feed,
    list_liked,
    list_trending as x_list_trending,
    search_recent,
    search_recent_safe,
    user_me,
)


def _filter_topic(posts: list[dict], topic: str) -> list[dict]:
    needle = (topic or "").strip().lower()
    if not needle:
        return posts
    return [p for p in posts if needle in (p.get("text") or "").lower() or needle in (p.get("author_name") or "").lower()]


async def _token_for(channel: dict) -> str:
    platform = channel.get("platform") or ""
    if platform == "x":
        return await x_bearer(channel)
    if platform == "youtube":
        return await youtube_bearer(channel)
    if platform == "bluesky":
        session = await run_in_threadpool(
            bsky_session_from_channel,
            channel.get("handle") or "",
            decrypt(channel["credentials"]),
        )
        return session["accessJwt"]
    return await channel_bearer(channel)


async def fetch_discover(channel: dict, *, mode: str, topic: str, author: str, pages: int) -> tuple[list[dict], dict | None, str | None]:
    """Return (posts, publisher, warning) for one live channel. Never called for sample channels."""
    if channel.get("is_sample"):
        return [], None, None
    platform = channel.get("platform") or ""
    if platform not in LIVE_PLATFORMS:
        return [], None, None
    pages = max(1, min(int(pages or 1), 5))
    try:
        if platform == "x":
            return await _discover_x(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "bluesky":
            return await _discover_bluesky(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "youtube":
            return await _discover_youtube(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "threads":
            return await _discover_threads(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "facebook":
            return await _discover_facebook(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "linkedin":
            return await _discover_linkedin(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "mastodon":
            return await _discover_mastodon(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "instagram":
            return await _discover_instagram(channel, mode=mode, topic=topic, author=author, pages=pages)
        if platform == "tiktok":
            return await _discover_tiktok(channel, mode=mode, topic=topic, author=author, pages=pages)
    except PermissionError as exc:
        return [], None, str(exc)
    except TimeoutError:
        raise
    except Exception as exc:
        name = platform or "network"
        return [], None, f"{name}: {str(exc)[:180]}"
    return [], None, None


async def fetch_import(channel: dict, *, sources: list[str], query: str, pages: int) -> tuple[list[dict], list[str]]:
    if channel.get("is_sample"):
        return [], ["Sample channels stay inside Postry."]
    platform = channel.get("platform") or ""
    warnings: list[str] = []
    fetched: list[dict] = []

    async def _pull(label: str, fn, *args):
        try:
            fetched.extend(await run_in_threadpool(fn, *args))
        except PermissionError as exc:
            warnings.append(f"{label}: {exc}")
        except TimeoutError:
            raise
        except Exception as exc:
            warnings.append(f"{label}: {str(exc)[:180]}")

    try:
        if platform == "x":
            token = await x_bearer(channel)
            profile = await run_in_threadpool(user_me, token)
            user_id = profile["id"]
            if "following" in sources:
                await _pull("following", list_following_feed, token, user_id, pages)
            if "search" in sources:
                await _pull("search", search_recent, token, query, pages)
            if "bookmarks" in sources:
                await _pull("bookmarks", list_bookmarks, token, user_id, pages)
            if "likes" in sources:
                await _pull("likes", list_liked, token, user_id, pages)
        elif platform == "bluesky":
            token = await _token_for(channel)
            if "following" in sources:
                await _pull("following", bsky_list_timeline, token, pages)
            if "search" in sources:
                await _pull("search", bsky_search_posts, token, query, pages)
        elif platform == "youtube":
            token = await youtube_bearer(channel)
            channel_id = channel.get("external_id") or ""
            if "following" in sources:
                await _pull("following", youtube_api.list_channel_videos, token, channel_id, pages, "youtube_following")
            if "search" in sources:
                await _pull("search", youtube_api.search_videos, token, query, pages, "youtube_search")
        elif platform == "threads":
            token = await channel_bearer(channel)
            user_id = channel.get("external_id") or ""
            if "following" in sources:
                await _pull("following", threads_api.list_user_threads, token, user_id, pages, "threads_following")
            if "search" in sources:
                await _pull("search", threads_api.keyword_search, token, query, pages, "threads_search")
        elif platform == "facebook":
            token = await channel_bearer(channel)
            page_id = channel.get("external_id") or ""
            page_name = channel.get("display_name") or channel.get("handle") or ""
            if "following" in sources:
                await _pull("following", facebook_api.list_page_posts, token, page_id, pages, "facebook_following", page_name)
            if "search" in sources:
                try:
                    fetched.extend(await run_in_threadpool(facebook_api.search_page_posts, token, query, pages))
                except PermissionError as exc:
                    warnings.append(f"search: {exc}")
                    own = await run_in_threadpool(
                        facebook_api.list_page_posts, token, page_id, pages, "facebook_search", page_name,
                    )
                    needle = (query or "").strip().lower()
                    fetched.extend([
                        p for p in own
                        if not needle or needle in (p.get("text") or "").lower() or needle in (p.get("author_name") or "").lower()
                    ] or own)
        elif platform == "linkedin":
            token = await channel_bearer(channel)
            if "following" in sources or "search" in sources:
                await _pull(
                    "following",
                    linkedin_api.list_member_posts,
                    token,
                    channel.get("external_id") or "",
                    pages,
                    "linkedin_following",
                    channel.get("display_name") or "",
                )
                if "search" in sources:
                    warnings.append(linkedin_api.COMMUNITY_NOTE)
        elif platform == "mastodon":
            token = await channel_bearer(channel)
            instance = channel.get("instance") or "mastodon.social"
            if "following" in sources:
                await _pull("following", mastodon_api.list_home, instance, token, pages)
            if "search" in sources:
                await _pull("search", mastodon_api.search_statuses, instance, token, query, pages)
        elif platform == "instagram":
            token = await channel_bearer(channel)
            if "following" in sources:
                await _pull(
                    "following",
                    instagram_api.list_media,
                    token,
                    channel.get("external_id") or "",
                    pages,
                    "instagram_following",
                    (channel.get("handle") or "").lstrip("@"),
                )
            if "search" in sources:
                warnings.append(instagram_api.SEARCH_NOTE)
        elif platform == "tiktok":
            token = await channel_bearer(channel)
            await _pull("following", tiktok_api.list_videos, token, pages, "tiktok_following")
        else:
            warnings.append(f"{platform} import is not available.")
    except PermissionError as exc:
        raise
    except TimeoutError:
        raise
    except Exception as exc:
        warnings.append(str(exc)[:180])
    return fetched, warnings


async def _discover_x(channel, *, mode, topic, author, pages):
    token = await x_bearer(channel)
    publisher = None
    if mode == "author":
        posts, publisher = await run_in_threadpool(x_discover_publisher, token, author, pages)
        posts = _filter_topic(posts, topic)
    elif mode == "topic":
        posts = await run_in_threadpool(search_recent_safe, token, topic, pages, "relevancy")
    else:
        profile = await run_in_threadpool(user_me, token)
        posts = await run_in_threadpool(x_list_trending, token, profile["id"], pages)
    return posts, publisher, None


async def _discover_bluesky(channel, *, mode, topic, author, pages):
    session = await run_in_threadpool(
        bsky_session_from_channel,
        channel.get("handle") or "",
        decrypt(channel["credentials"]),
    )
    token = session["accessJwt"]
    publisher = None
    if mode == "author":
        posts, publisher = await run_in_threadpool(bsky_discover_publisher, token, author, pages)
        posts = _filter_topic(posts, topic)
    elif mode == "topic":
        posts = await run_in_threadpool(bsky_search_posts, token, topic, pages)
    else:
        posts = await run_in_threadpool(bsky_list_trending, token, pages)
    return posts, publisher, None


async def _discover_youtube(channel, *, mode, topic, author, pages):
    token = await youtube_bearer(channel)
    publisher = None
    if mode == "author":
        posts, publisher = await run_in_threadpool(youtube_api.discover_publisher, token, author, pages)
        posts = _filter_topic(posts, topic)
    elif mode == "topic":
        posts = await run_in_threadpool(youtube_api.search_videos, token, topic, pages, "youtube_search")
    else:
        posts = await run_in_threadpool(youtube_api.list_trending, token, channel.get("external_id") or "", pages)
    return posts, publisher, None


async def _discover_threads(channel, *, mode, topic, author, pages):
    token = await channel_bearer(channel)
    user_id = channel.get("external_id") or ""
    publisher = None
    warning = None
    if mode == "author":
        try:
            posts, publisher = await run_in_threadpool(threads_api.discover_publisher, token, author, pages, user_id)
        except Exception as exc:
            posts = await run_in_threadpool(threads_api.list_user_threads, token, user_id, pages, "threads_author")
            posts = _filter_topic(posts, author)
            warning = str(exc)[:180]
        posts = _filter_topic(posts, topic)
    elif mode == "topic":
        try:
            posts = await run_in_threadpool(threads_api.keyword_search, token, topic, pages, "threads_search")
        except PermissionError as exc:
            posts = _filter_topic(
                await run_in_threadpool(threads_api.list_user_threads, token, user_id, pages, "threads_search"),
                topic,
            )
            warning = str(exc)
    else:
        posts = await run_in_threadpool(threads_api.list_trending, token, user_id, pages)
        if not any(p.get("source") == "threads_trending" and "search" in str(p) for p in posts):
            warning = None
    return posts, publisher, warning


async def _discover_facebook(channel, *, mode, topic, author, pages):
    token = await channel_bearer(channel)
    page_id = channel.get("external_id") or ""
    page_name = channel.get("display_name") or channel.get("handle") or ""
    publisher = None
    warning = None
    if mode == "author":
        try:
            posts, publisher = await run_in_threadpool(
                facebook_api.discover_publisher, token, author, page_id, pages, page_name,
            )
        except PermissionError as exc:
            posts = await run_in_threadpool(
                facebook_api.list_page_posts, token, page_id, pages, "facebook_author", page_name,
            )
            warning = str(exc)
        posts = _filter_topic(posts, topic)
        if warning is None and publisher and str(publisher.get("id") or "") == str(page_id) and facebook_api.looks_like_page_ref(author):
            ref = facebook_api.parse_page_ref(author).lower()
            if ref and ref not in {(page_id or "").lower(), (page_name or "").lower()}:
                warning = facebook_api.PUBLIC_FEED_NOTE
    elif mode == "topic":
        if facebook_api.looks_like_page_ref(topic):
            try:
                posts, publisher = await run_in_threadpool(
                    facebook_api.fetch_public_page_posts, token, topic, pages, "facebook_search",
                )
                return posts, publisher, None
            except PermissionError as exc:
                warning = str(exc)
        own = await run_in_threadpool(facebook_api.list_page_posts, token, page_id, pages, "facebook_search", page_name)
        posts = _filter_topic(own, topic) or own
        if not facebook_api.looks_like_page_ref(topic):
            try:
                posts.extend(await run_in_threadpool(facebook_api.search_page_posts, token, topic, pages))
            except PermissionError as exc:
                warning = warning or str(exc)
    else:
        posts = await run_in_threadpool(facebook_api.list_trending, token, page_id, pages, page_name)
    return posts, publisher, warning


async def _discover_linkedin(channel, *, mode, topic, author, pages):
    token = await channel_bearer(channel)
    author_id = channel.get("external_id") or ""
    author_name = channel.get("display_name") or ""
    try:
        if mode == "trending":
            posts = await run_in_threadpool(linkedin_api.list_trending, token, author_id, pages, author_name)
        else:
            posts = await run_in_threadpool(
                linkedin_api.list_member_posts, token, author_id, pages, "linkedin_following", author_name,
            )
    except PermissionError as exc:
        return [], None, str(exc)
    if mode == "topic":
        posts = _filter_topic(posts, topic)
    if mode == "author":
        posts = _filter_topic(posts, author)
        if author:
            return posts, None, linkedin_api.COMMUNITY_NOTE if not posts else None
    warning = None if posts else linkedin_api.COMMUNITY_NOTE
    return posts, None, warning


async def _discover_mastodon(channel, *, mode, topic, author, pages):
    token = await channel_bearer(channel)
    instance = channel.get("instance") or "mastodon.social"
    publisher = None
    if mode == "author":
        posts, publisher = await run_in_threadpool(mastodon_api.discover_publisher, instance, token, author, pages)
        posts = _filter_topic(posts, topic)
    elif mode == "topic":
        posts = await run_in_threadpool(mastodon_api.search_statuses, instance, token, topic, pages)
    else:
        posts = await run_in_threadpool(mastodon_api.list_trending, instance, token, pages)
    return posts, publisher, None


async def _discover_instagram(channel, *, mode, topic, author, pages):
    token = await channel_bearer(channel)
    username = (channel.get("handle") or "").lstrip("@")
    user_id = channel.get("external_id") or ""
    if mode == "trending":
        posts = await run_in_threadpool(instagram_api.list_trending, token, user_id, pages, username)
    else:
        posts = await run_in_threadpool(
            instagram_api.list_media, token, user_id, pages, "instagram_following", username,
        )
    warning = None
    if mode == "topic":
        posts = _filter_topic(posts, topic)
        warning = instagram_api.SEARCH_NOTE
    if mode == "author":
        posts = _filter_topic(posts, author)
        warning = instagram_api.SEARCH_NOTE
    return posts, None, warning


async def _discover_tiktok(channel, *, mode, topic, author, pages):
    token = await channel_bearer(channel)
    try:
        posts = await run_in_threadpool(tiktok_api.list_videos, token, pages, "tiktok_trending" if mode == "trending" else "tiktok_following")
    except PermissionError as exc:
        return [], None, str(exc)
    if mode == "topic":
        posts = _filter_topic(posts, topic)
    if mode == "author":
        posts = _filter_topic(posts, author)
    return posts, None, None
