#!/usr/bin/env python3
import json, re
from pathlib import Path
import requests

urls = [
    "https://gamejolt.com/games/FnafWorldUpdate3/488610",
    "https://ssr.gamejolt.net/games/FnafWorldUpdate3/488610",
]
headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Accept": "text/html,application/json,*/*",
}
out = {"pages": [], "overview": None}
s = requests.Session()
s.headers.update(headers)
for url in urls:
    try:
        r = s.get(url, timeout=40)
        html = r.text
        snippets = []
        for term in ("Last Seasonal", "1.2.8", "download", "get-download-url"):
            for m in list(re.finditer(re.escape(term), html, re.I))[:8]:
                snippets.append({"term": term, "offset": m.start(), "context": html[max(0,m.start()-800):m.end()+1200]})
        ids = sorted(set(re.findall(r"(?:build_id|game_build_id|buildId|build)\\?["':= ]{1,8}(\\d{5,})", html)))
        out["pages"].append({
            "url": url, "status_code": r.status_code, "final_url": r.url,
            "bytes": len(r.content), "seasonal_mentions": len(re.findall("Last Seasonal", html, re.I)),
            "version_mentions": len(re.findall("1\\.2\\.8", html)),
            "candidate_ids": ids, "snippets": snippets[:20],
        })
    except Exception as e:
        out["pages"].append({"url":url, "error":repr(e)})

api = "https://gamejolt.com/site-api/web/discover/games/overview/488610?ignore"
try:
    r = s.get(api, timeout=40)
    data = r.json()
    payload = data.get("payload") or {}
    out["overview"] = {
        "status_code": r.status_code,
        "top_level_keys": list(data.keys()),
        "payload_keys": list(payload.keys()),
        "builds": payload.get("builds"),
    }
except Exception as e:
    out["overview"] = {"error":repr(e)}

Path("seasonal-probe.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({
    "pages":[{k:v for k,v in p.items() if k not in ("snippets",)} for p in out["pages"]],
    "overview_build_ids":[b.get("id") for b in ((out.get("overview") or {}).get("builds") or [])],
}, ensure_ascii=False, indent=2))
