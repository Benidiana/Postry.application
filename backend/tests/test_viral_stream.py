from viral_stream import allowed_media_url, proxy_path, rewrite_m3u8


def test_allowed_media_hosts():
    assert allowed_media_url("https://video.bsky.app/watch/x/playlist.m3u8")
    assert allowed_media_url("https://video.twimg.com/ext_tw_video/1.mp4")
    assert allowed_media_url("https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4")
    assert allowed_media_url("https://i.ytimg.com/vi/dQw4w9wgGcQ/hqdefault.jpg")
    assert allowed_media_url("https://scontent.xx.fbcdn.net/v/t1.jpg")
    assert allowed_media_url("https://p16-common-sign.tiktokcdn-us.com/tos/cover.image")
    assert not allowed_media_url("http://video.bsky.app/watch/x/playlist.m3u8")
    assert not allowed_media_url("https://evil.example/steal")


def test_rewrite_m3u8_relative_and_uri():
    base = "https://video.bsky.app/watch/did%3Aplc%3Ax/cid/playlist.m3u8"
    body = """#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1000
360p/video.m3u8?session_id=abc
#EXT-X-KEY:METHOD=AES-128,URI="key.bin"
"""
    out = rewrite_m3u8(body, base)
    assert proxy_path("https://video.bsky.app/watch/did%3Aplc%3Ax/cid/360p/video.m3u8?session_id=abc") in out
    assert 'URI="' + proxy_path("https://video.bsky.app/watch/did%3Aplc%3Ax/cid/key.bin") + '"' in out
