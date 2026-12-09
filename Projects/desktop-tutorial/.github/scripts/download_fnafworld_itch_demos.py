#!/usr/bin/env python3
import hashlib, json, os, pathlib, re, zipfile
from urllib.parse import urljoin, urlparse
import requests
from bs4 import BeautifulSoup

PAGE = "https://toychicaentertainment.itch.io/fnaf-world-update-3-reimagined"
OUT = pathlib.Path("dist/fnafworld-itch-demos")
OUT.mkdir(parents=True, exist_ok=True)
TARGETS = {
    "0.8.8": "Fnaf World Update 3 (Reimagined) Demo 0.8.8.exe",
    "0.8.9": "Demo 0.8.9 8-bit illlusion.exe",
}
session = requests.Session()
session.headers.update({
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Accept": "text/html,application/json,*/*",
    "Referer": PAGE,
})

def csrf_from(html):
    for pattern in (
        r'name=["\']csrf_token["\']\s+value=["\']([^"\']+)["\']',
        r'value=["\']([^"\']+)["\']\s+name=["\']csrf_token["\']',
        r'csrf_token["\']?\s*[:=]\s*["\']([^"\']+)["\']',
    ):
        m = re.search(pattern, html, re.I)
        if m:
            return m.group(1)
    return None

def find_uploads(html):
    soup = BeautifulSoup(html, "html.parser")
    found = {}
    for tag in soup.select("[data-upload_id], [data-upload-id]"):
        upload_id = tag.get("data-upload_id") or tag.get("data-upload-id")
        if not upload_id:
            continue
        node = tag
        for _ in range(9):
            if node is None:
                break
            attrs = " ".join(str(v) for v in getattr(node, "attrs", {}).values())
            text = (node.get_text(" ", strip=True) + " " + attrs).lower()
            versions = [v for v in TARGETS if v in text]
            if len(versions) == 1:
                found[versions[0]] = str(upload_id)
                break
            node = node.parent
    for version in TARGETS:
        if version in found:
            continue
        for m in re.finditer(re.escape(version), html, re.I):
            window = html[max(0, m.start()-2500):min(len(html), m.end()+2500)]
            ids = re.findall(r'data-upload[_-]id=["\'](\d+)["\']', window, re.I)
            if len(set(ids)) == 1:
                found[version] = ids[0]
                break
    return found

def get_signed_url(upload_id, csrf):
    endpoint = f"{PAGE}/file/{upload_id}"
    response = session.post(
        endpoint, data={"csrf_token": csrf},
        headers={"Content-Type": "application/x-www-form-urlencoded",
                 "X-Requested-With": "XMLHttpRequest", "Origin": "https://itch.io",
                 "Referer": PAGE},
        allow_redirects=False, timeout=(30, 90),
    )
    if response.is_redirect or response.is_permanent_redirect:
        location = response.headers.get("Location")
        if location:
            return urljoin(endpoint, location), {"status": response.status_code, "redirect": location}
    try:
        payload = response.json()
    except Exception:
        payload = None
    if isinstance(payload, dict):
        target = payload.get("url") or (payload.get("download") or {}).get("url")
        if target:
            return target, {"status": response.status_code, "json_keys": list(payload.keys())}
    return None, {"status": response.status_code, "content_type": response.headers.get("Content-Type"),
                  "text": response.text[:600]}

def main():
    page_response = session.get(PAGE, timeout=(30, 90))
    page_response.raise_for_status()
    page_html = page_response.text
    csrf = csrf_from(page_html)
    ids = find_uploads(page_html)
    landing_loaded = False

    if csrf:
        response = session.post(
            PAGE + "/download_url", data={"csrf_token": csrf},
            headers={"Content-Type": "application/x-www-form-urlencoded", "Referer": PAGE},
            timeout=(30, 90),
        )
        try:
            landing_url = response.json().get("url")
        except Exception:
            landing_url = None
        if landing_url:
            landing = session.get(landing_url, timeout=(30, 90))
            landing.raise_for_status()
            landing_loaded = True
            landing_html = landing.text
            ids.update(find_uploads(landing_html))
            csrf = csrf_from(landing_html) or csrf

    diagnostics = {"page_http": page_response.status_code, "page_bytes": len(page_html),
                   "csrf_found": bool(csrf), "upload_ids": ids,
                   "download_page_loaded": landing_loaded, "attempts": []}
    if not csrf:
        raise RuntimeError("Could not obtain an itch.io CSRF token.")
    downloaded = []
    for version, filename in TARGETS.items():
        upload_id = ids.get(version)
        if not upload_id:
            diagnostics["attempts"].append({"version": version, "status": "upload_id_not_found"})
            continue
        try:
            target, details = get_signed_url(upload_id, csrf)
            if not target:
                diagnostics["attempts"].append({"version": version, "upload_id": upload_id,
                                                "status": "no_signed_url", "detail": details})
                continue
            response = session.get(target, stream=True, allow_redirects=True, timeout=(30, 300))
            response.raise_for_status()
            path = OUT / filename
            digest, size, first = hashlib.sha256(), 0, b""
            with path.open("wb") as handle:
                for chunk in response.iter_content(1024 * 1024):
                    if not chunk:
                        continue
                    if len(first) < 8:
                        first += chunk[:8-len(first)]
                    handle.write(chunk)
                    digest.update(chunk)
                    size += len(chunk)
            if size < 120 * 1024 * 1024 or not first.startswith(b"MZ"):
                path.unlink(missing_ok=True)
                diagnostics["attempts"].append({"version": version, "upload_id": upload_id,
                                                "status": "rejected_not_expected_exe",
                                                "bytes": size, "first_bytes_hex": first.hex(),
                                                "detail": details})
                continue
            item = {"version": version, "upload_id": upload_id, "filename": filename,
                    "size_bytes": size, "sha256": digest.hexdigest(),
                    "download_host": urlparse(response.url).netloc, "source": PAGE}
            downloaded.append(item)
            diagnostics["attempts"].append({"status": "downloaded", **item})
        except Exception as exc:
            diagnostics["attempts"].append({"version": version, "upload_id": upload_id,
                                            "status": "error",
                                            "detail": f"{type(exc).__name__}: {exc}"})

    report = {"source": PAGE, "retrieved_versions": downloaded,
              "downloaded_count": len(downloaded), "diagnostics": diagnostics,
              "note": "These are separate historical demo builds, not patch installers and not a merged game."}
    (OUT / "download-report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    md = ["# FNaF World Update 3 (Reimagined) — older itch.io demos", "",
          f"Source: {PAGE}", "",
          "> These are separate historical demo builds, not patch installers and not a merged game.", "",
          "## Download results"]
    if downloaded:
        for item in downloaded:
            md.append(f"- **Demo {item['version']}** — {item['filename']} — {item['size_bytes']:,} bytes — SHA-256 " + item["sha256"])
    else:
        md.append("- No executable was downloaded and validated.")
    md += ["", "## Diagnostics", json.dumps(diagnostics, indent=2, ensure_ascii=False)]
    (OUT / "download-report.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    archive = ""
    if downloaded:
        zip_path = OUT / "fnaf-world-update3-older-demos.zip"
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as zf:
            for item in downloaded:
                zf.write(OUT / item["filename"], item["filename"])
            zf.write(OUT / "download-report.json", "download-report.json")
            zf.write(OUT / "download-report.md", "download-report.md")
        with zipfile.ZipFile(zip_path) as zf:
            if zf.testzip():
                raise RuntimeError("ZIP integrity check failed")
        archive = zip_path.as_posix()
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(f"downloaded_count={len(downloaded)}\n")
        out.write(f"archive={archive}\n")
    print(json.dumps(report, ensure_ascii=False))
if __name__ == "__main__":
    main()
