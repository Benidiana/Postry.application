"""Same-origin proxy for public viral video/image CDN URLs (Bluesky HLS, X mp4, YouTube thumbs, Meta CDNs, samples)."""
from __future__ import annotations

import re
from urllib.parse import quote, urljoin, urlparse

import requests
from fastapi import HTTPException
from fastapi.responses import Response, StreamingResponse

ALLOWED_HOST_SUFFIXES = (
    ".bsky.app",
    ".twimg.com",
    ".twitter.com",
    ".x.com",
    ".ytimg.com",
    ".ggpht.com",
    ".googleusercontent.com",
    ".fbcdn.net",
    ".facebook.com",
    ".cdninstagram.com",
    ".threads.net",
    ".threads.com",
    ".licdn.com",
    ".tiktokcdn.com",
    ".tiktokcdn-us.com",
    ".tiktokcdn-eu.com",
    ".tiktok.com",
    ".mastodon.social",
    ".mstdn.social",
)
ALLOWED_HOSTS = {
    "video.bsky.app",
    "cdn.bsky.app",
    "video.twimg.com",
    "pbs.twimg.com",
    "abs.twimg.com",
    "ton.twitter.com",
    "storage.googleapis.com",
    "i.ytimg.com",
    "img.youtube.com",
}
URI_ATTR = re.compile(r'URI="([^"]+)"')
MAX_BYTES = 80 * 1024 * 1024


def allowed_media_url(url: str) -> bool:
    try:
        parsed = urlparse((url or "").strip())
    except Exception:
        return False
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in ALLOWED_HOSTS:
        return True
    return any(host.endswith(suffix) for suffix in ALLOWED_HOST_SUFFIXES)


def proxy_path(media_url: str) -> str:
    return f"/api/viral/stream?url={quote(media_url, safe='')}"


def rewrite_m3u8(body: str, base_url: str) -> str:
    lines = []
    for raw in (body or "").splitlines():
        line = raw.strip()
        if not line:
            lines.append(raw)
            continue
        if line.startswith("#"):
            def repl(match: re.Match[str]) -> str:
                absolute = urljoin(base_url, match.group(1))
                if not allowed_media_url(absolute):
                    return match.group(0)
                return f'URI="{proxy_path(absolute)}"'

            lines.append(URI_ATTR.sub(repl, raw))
            continue
        absolute = urljoin(base_url, line)
        if not allowed_media_url(absolute):
            lines.append(raw)
            continue
        lines.append(proxy_path(absolute))
    return "\n".join(lines) + ("\n" if body.endswith("\n") else "")


def _is_playlist(url: str, content_type: str) -> bool:
    ctype = (content_type or "").lower()
    lower = (url or "").lower()
    return "mpegurl" in ctype or lower.endswith(".m3u8") or "/playlist" in lower.split("?", 1)[0]


def fetch_media(url: str, range_header: str | None = None) -> Response:
    target = (url or "").strip()
    if not allowed_media_url(target):
        raise HTTPException(status_code=400, detail="Unsupported media host")

    headers = {
        "User-Agent": "PostryViral/1.0",
        "Accept": "*/*",
    }
    if range_header:
        headers["Range"] = range_header

    try:
        upstream = requests.get(target, headers=headers, stream=True, timeout=45, allow_redirects=True)
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail=f"Media fetch failed: {exc}") from exc

    final_url = str(upstream.url or target)
    if not allowed_media_url(final_url):
        upstream.close()
        raise HTTPException(status_code=400, detail="Redirected to unsupported media host")

    content_type = upstream.headers.get("content-type") or "application/octet-stream"
    if upstream.status_code >= 400:
        upstream.close()
        raise HTTPException(status_code=502, detail=f"Media upstream returned {upstream.status_code}")

    if _is_playlist(final_url, content_type):
        text = upstream.content.decode("utf-8", errors="replace")
        upstream.close()
        rewritten = rewrite_m3u8(text, final_url)
        return Response(
            content=rewritten,
            media_type="application/vnd.apple.mpegurl",
            headers={
                "Cache-Control": "public, max-age=60",
                "Access-Control-Allow-Origin": "*",
            },
        )

    def generate():
        total = 0
        try:
            for chunk in upstream.iter_content(64 * 1024):
                if not chunk:
                    continue
                total += len(chunk)
                if total > MAX_BYTES:
                    break
                yield chunk
        finally:
            upstream.close()

    out_headers = {
        "Cache-Control": "public, max-age=3600",
        "Access-Control-Allow-Origin": "*",
        "Accept-Ranges": upstream.headers.get("accept-ranges") or "bytes",
    }
    if upstream.headers.get("content-length"):
        out_headers["Content-Length"] = upstream.headers["content-length"]
    if upstream.headers.get("content-range"):
        out_headers["Content-Range"] = upstream.headers["content-range"]

    return StreamingResponse(
        generate(),
        status_code=upstream.status_code,
        media_type=content_type,
        headers=out_headers,
    )

