# One-off: verify media move/remove via API and archive TEST_ data created during UI testing (by id, owner workspace only)
import subprocess
import requests

U = "https://postry-social--8hcf3yns.preview.emergentagent.com/api"
tok = subprocess.run(["python", "/app/scripts/clerk_token.py", "owner+clerk_test@example.com"], capture_output=True, text=True).stdout.strip().splitlines()[-1]
s = requests.Session(); s.headers["Authorization"] = f"Bearer {tok}"

media = [m for m in s.get(f"{U}/media").json() if m["filename"] == "test_upload.png" and not m["is_sample"]]
folders = [f for f in s.get(f"{U}/folders").json() if f["name"] == "TEST_folder"]
print("test media:", [m["id"] for m in media], "test folders:", [f["id"] for f in folders])
if media and folders:
    r = s.patch(f"{U}/media/{media[0]['id']}", json={"folder_id": folders[0]["id"]})
    print("move:", r.status_code, r.json().get("folder_id") == folders[0]["id"])
    print("folder count:", [f["count"] for f in s.get(f"{U}/folders").json() if f["id"] == folders[0]["id"]])
    f = s.get(f"{U}/media/{media[0]['id']}/file")
    print("file:", f.status_code, f.headers.get("content-type"), len(f.content))
for m in media:
    print("remove media:", s.delete(f"{U}/media/{m['id']}").status_code)
for fo in folders:
    print("delete folder:", s.delete(f"{U}/folders/{fo['id']}").status_code)
posts = s.get(f"{U}/posts").json()
mine = [p for p in posts if not p["is_sample"] and p["status"] != "archived"]
for p in mine:
    print("post", p["id"][:8], p["status"], p["scheduled_at"], p["caption"][:40].replace("\n", " "))
