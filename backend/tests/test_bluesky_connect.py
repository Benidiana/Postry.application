from publisher import normalize_bluesky_app_password, normalize_bluesky_handle


def test_normalize_bluesky_handle():
    assert normalize_bluesky_handle("@Ada.bsky.social") == "Ada.bsky.social"
    assert normalize_bluesky_handle("ada") == "ada.bsky.social"
    assert normalize_bluesky_handle("https://bsky.app/profile/ada.bsky.social") == "ada.bsky.social"
    assert normalize_bluesky_handle("ada@example.com") == "ada@example.com"


def test_normalize_bluesky_app_password():
    assert normalize_bluesky_app_password(" abcd-efgh-ijkl-mnop ") == "abcd-efgh-ijkl-mnop"
    assert normalize_bluesky_app_password("abcd efgh ijkl mnop") == "abcd-efgh-ijkl-mnop"
    assert normalize_bluesky_app_password("abcdefghijklmnop") == "abcd-efgh-ijkl-mnop"
