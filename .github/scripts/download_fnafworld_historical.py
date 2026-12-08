#!/usr/bin/env python3
import hashlib
import json
import os
import re
import pathlib
import zipfile
from email.message import Message
from urllib.parse import urlparse, unquote

import requests

GAME_ID = "488610"
ROOT = pathlib.Path("dist/historical-probe")
FILES = ROOT / "downloads"
ROOT.mkdir(parents=True, exist_ok=True)
FILES.mkdir(parents=True, exist_ok=True)
KNOWN_CURRENT_BUILD_IDS = {"1664357", "1730230", "1754595", "2069701"}
TARGET_VERSIONS = ("1.0.1", "1.1.1", "1.1.2", "1.2.4", "1.2.8")
ARCHIVED_PACKAGE_ID = "1060306"

session = requests.Session()
session.headers.update({
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Referer": f"https://gamejolt.com/games/FnafWorldUpdate3/{GAME_ID}",
})

def save_json(name, data):
    path = ROOT / name
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return path

def json_request(method, url, **kwargs):
    response = session.request(method, url, timeout=(30, 90), **kwargs)
    result = {"status_code": response.status_code, "url": response.url}
    try:
        result["json"] = response.json()
    except Exception:
        result["text_preview"] = response.text[:4000]
    return result

def flatten(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield str(k)
            yield from flatten(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from flatten(v)
    elif obj is not None:
        yield str(obj)

def walk_dicts(obj):
    if isinstance(obj, dict):
        yield obj
        for value in obj.values():
            yield from walk_dicts(value)
    elif isinstance(obj, list):
        for value in obj:
            yield from walk_dicts(value)

def clean_filename(name, fallback):
    name = re.sub(r"[^A-Za-z0-9._() -]", "_", str(name)).strip(" .")
    return name or fallback

def file_name_from_response(response, fallback):
    disposition = response.headers.get("Content-Disposition", "")
    msg = Message()
    msg["content-disposition"] = disposition
    name = msg.get_filename()
    if name:
        return unquote(name)
    parsed = pathlib.Path(urlparse(response.url).path).name
    return unquote(parsed) if parsed else fallback

def resolve_download_url(build_id):
    url = f"https://gamejolt.com/site-api/web/discover/games/builds/get-download-url/{build_id}"
    response = session.post(
        url,
        data="forceDownload:true",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        timeout=(30, 90),
    )
    try:
        data = response.json()
    except Exception:
        return None, {"status_code": response.status_code, "text": response.text[:1000]}
    file_url = (data.get("payload") or {}).get("url")
    if not file_url:
        return None, {"status_code": response.status_code, "response": data}
    token_match = re.search(r"token=([^&]+)", file_url)
    if token_match:
        server_resp = session.get(
            f"https://gamejolt.net/site-api/gameserver/{token_match.group(1)}",
            timeout=(30, 90),
        )
        server_resp.raise_for_status()
        file_url = (server_resp.json().get("payload") or {}).get("url") or ""
    if not file_url.startswith(("https://", "http://")):
        return None, {"status_code": response.status_code, "invalid_url": file_url}
    return file_url, {"status_code": response.status_code}

def download_build(build_id, label, metadata):
    file_url, info = resolve_download_url(build_id)
    if not file_url:
        return {"id": str(build_id), "label": label, "status": "no_download_url", "detail": info}
    response = session.get(file_url, stream=True, timeout=(30, 300), allow_redirects=True)
    response.raise_for_status()
    fallback = f"gamejolt-build-{build_id}.bin"
    filename = clean_filename(file_name_from_response(response, fallback), fallback)
    destination = FILES / f"{build_id}-{filename}"
    sha = hashlib.sha256()
    size = 0
    with destination.open("wb") as out:
        for chunk in response.iter_content(1024 * 1024):
            if chunk:
                out.write(chunk)
                sha.update(chunk)
                size += len(chunk)
    if size < 1024:
        destination.unlink(missing_ok=True)
        return {"id": str(build_id), "label": label, "status": "too_small", "size": size}
    return {
        "id": str(build_id), "label": label, "status": "downloaded",
        "filename": str(destination.relative_to(ROOT)), "size_bytes": size,
        "sha256": sha.hexdigest(), "download_host": urlparse(response.url).netloc,
        "metadata": metadata,
    }

def main():
    diagnostics = []
    overview = json_request("GET", f"https://gamejolt.com/site-api/web/discover/games/overview/{GAME_ID}?ignore")
    save_json("overview-response.json", overview)
    diagnostics.append(f"overview HTTP {overview['status_code']}")

    packages = json_request("GET", f"https://gamejolt.com/site-api/web/discover/games/packages/{GAME_ID}")
    save_json("packages-response.json", packages)
    diagnostics.append(f"packages HTTP {packages['status_code']}")

    feed = json_request("GET", f"https://gamejolt.com/site-api/web/posts/fetch/game/{GAME_ID}?ignore")
    save_json("feed-response.json", feed)
    diagnostics.append(f"feed HTTP {feed['status_code']}")

    build_records = {}
    package_names = {}
    release_names = {}

    roots = []
    for label, result in (("overview", overview), ("packages", packages)):
        root = result.get("json")
        if root is not None:
            roots.append((label, root))
            for item in walk_dicts(root):
                if item.get("id") is not None and any(k in item for k in ("title", "name", "game_id")):
                    # Build records have the foreign keys that associate them with package/release.
                    if "game_package_id" in item and "game_release_id" in item:
                        build_records[str(item["id"])] = item
                    if "game_id" in item and ("title" in item or "name" in item):
                        package_names[str(item["id"])] = str(item.get("title") or item.get("name"))
                    if "game_package_id" in item and "version" in item:
                        release_names[str(item["id"])] = str(item.get("version") or item.get("title") or "")

    # The public package payload associates builds with package and release metadata.
    package_by_id = {}
    release_by_id = {}
    for _, root in roots:
        payload = root.get("payload") or {}
        if isinstance(payload, dict):
            for pkg in payload.get("packages") or []:
                if isinstance(pkg, dict) and pkg.get("id") is not None:
                    package_by_id[str(pkg["id"])] = pkg
            for rel in payload.get("releases") or []:
                if isinstance(rel, dict) and rel.get("id") is not None:
                    release_by_id[str(rel["id"])] = rel
            for build in payload.get("builds") or []:
                if isinstance(build, dict) and build.get("id") is not None:
                    build_records[str(build["id"])] = build

    reports = []
    candidate_ids = set()
    for build_id, build in build_records.items():
        pkg = package_by_id.get(str(build.get("game_package_id")), {})
        rel = release_by_id.get(str(build.get("game_release_id")), {})
        combined = {"build": build, "package": pkg, "release": rel}
        txt = " ".join(flatten(combined)).lower()
        version_match = next((v for v in TARGET_VERSIONS if v in txt), None)
        label = " ".join(str(x) for x in (
            pkg.get("title") or pkg.get("name") or "",
            rel.get("version") or rel.get("title") or "",
            build.get("version") or build.get("title") or "",
        )).strip()
        reports.append({
            "id": build_id, "label": label, "version_match": version_match,
            "game_package_id": build.get("game_package_id"),
            "game_release_id": build.get("game_release_id"),
            "type": build.get("type"), "status": build.get("status"),
        })
        if version_match and build_id not in KNOWN_CURRENT_BUILD_IDS:
            candidate_ids.add(build_id)

    # The archived page exposed package id 1060306. Test it as a build ID too;
    # this is only a probe, not an assumption that package IDs are build IDs.
    direct_probe_url, direct_probe = resolve_download_url(ARCHIVED_PACKAGE_ID)
    diagnostics.append("direct ID 1060306 probe: " + json.dumps(direct_probe, ensure_ascii=False))
    if direct_probe_url:
        candidate_ids.add(ARCHIVED_PACKAGE_ID)

    save_json("build-inventory.json", reports)

    results = []
    for build_id in sorted(candidate_ids):
        build = build_records.get(build_id, {})
        pkg = package_by_id.get(str(build.get("game_package_id")), {})
        rel = release_by_id.get(str(build.get("game_release_id")), {})
        label = " / ".join(str(x) for x in (
            pkg.get("title") or pkg.get("name") or "",
            rel.get("version") or rel.get("title") or "",
        ) if x)
        results.append(download_build(build_id, label or "historical candidate", {
            "build": build, "package": pkg, "release": rel
        }))

    report = {
        "source": f"https://gamejolt.com/games/FnafWorldUpdate3/{GAME_ID}",
        "retrieved_at_utc": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "archived_package_id_tested": ARCHIVED_PACKAGE_ID,
        "diagnostics": diagnostics,
        "build_inventory": reports,
        "downloads": results,
        "downloaded_count": sum(1 for x in results if x.get("status") == "downloaded"),
        "note": "Only binary builds returned by public Game Jolt endpoints are downloaded; announcement posts are not treated as downloadable files.",
    }
    save_json("historical-download-report.json", report)

    report_md = [
        "# FNaF World Update 3 — Historical patch retrieval",
        "",
        "Source: https://gamejolt.com/games/FnafWorldUpdate3/488610",
        "",
        "## API checks",
        *[f"- {x}" for x in diagnostics],
        "",
        "## Build inventory",
        "| Build ID | Package/release label | Version match |",
        "|---|---|---|",
    ]
    for item in reports:
        report_md.append(f"| {item['id']} | {item['label'] or '—'} | {item['version_match'] or '—'} |")
    report_md += ["", "## Download attempts"]
    if results:
        for item in results:
            report_md.append(f"- **{item['id']} — {item['label']}**: {item['status']}; {item.get('size_bytes', item.get('detail', ''))}")
    else:
        report_md.append("- No historical build IDs surfaced in the public package/build responses.")
    (ROOT / "historical-download-report.md").write_text("\n".join(report_md) + "\n", encoding="utf-8")

    archives = [p for p in FILES.iterdir() if p.is_file()]
    if archives:
        archive = ROOT / "fnaf-world-update3-historical-patches.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            zf.write(ROOT / "historical-download-report.md", "historical-download-report.md")
            zf.write(ROOT / "historical-download-report.json", "historical-download-report.json")
            for path in archives:
                zf.write(path, f"downloads/{path.name}")
        with zipfile.ZipFile(archive) as zf:
            bad = zf.testzip()
            if bad:
                raise RuntimeError(f"ZIP integrity error: {bad}")
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            out.write(f"archive={archive.as_posix()}\n")
            out.write(f"downloaded_count={report['downloaded_count']}\n")
    else:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            out.write("archive=\n")
            out.write("downloaded_count=0\n")

    print((ROOT / "historical-download-report.md").read_text(encoding="utf-8"))
    print("RESULTS_JSON " + json.dumps(report, ensure_ascii=False))

if __name__ == "__main__":
    main()
