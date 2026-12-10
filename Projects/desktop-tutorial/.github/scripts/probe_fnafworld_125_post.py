import json
import requests

BASE = "https://gamejolt.com"
ENDPOINTS = {
    "patch_announcement": f"{BASE}/site-api/web/posts/view/gfk9rx2k",
    "game_packages": f"{BASE}/site-api/web/discover/games/packages/488610",
    "game_overview": f"{BASE}/site-api/web/discover/games/overview/488610?ignore",
}
headers = {
    "User-Agent": "Mozilla/5.0",
    "Accept": "application/json, text/plain, */*",
    "Referer": f"{BASE}/p/fnaf-world-update-3-reimagined-a-new-1-2-5-patch-has-been-rele-gfk9rx2k",
}
for label, url in ENDPOINTS.items():
    try:
        response = requests.get(url, headers=headers, timeout=(20, 45))
        print(f"===== {label}: HTTP {response.status_code} =====")
        try:
            data = response.json()
            print(json.dumps(data, ensure_ascii=False)[:18000])
        except Exception:
            print(response.text[:5000])
    except Exception as exc:
        print(f"===== {label}: ERROR {type(exc).__name__}: {exc} =====")
