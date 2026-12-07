#!/usr/bin/env python3
import json
import os
import re
import pathlib
import zipfile
from email.message import Message
from urllib.parse import urlparse, unquote

import requests

GAME_ID = os.environ.get("GAME_ID", "488610")
ROOT = pathlib.Path("dist")
DOWNLOADS = ROOT / "downloads"
DOWNLOADS.mkdir(parents=True, exist_ok=True)

session = requests.Session()
session.headers.update({
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Referer": f"https://gamejolt.com/games/FnafWorldUpdate3/{GAME_ID}",
})

def flatten(value):
    if isinstance(value, dict):
        for key, item in value.items():
            yield str(key)
            yield from flatten(item)
    elif isinstance(value, list):
        for item in value:
            yield from flatten(item)
    elif value is not None:
        yield str(value)

def filename_from_response(response, fallback):
    disposition = response.headers.get("Content-Disposition", "")
    msg = Message()
    msg["content-disposition"] = disposition
    name = msg.get_filename()
    if name:
        return unquote(name)
    name = pathlib.Path(urlparse(response.url).path).name
    return unquote(name) if name else fallback

def main():
    overview_url = f"https://gamejolt.com/site-api/web/discover/games/overview/{GAME_ID}?ignore"
    overview_resp = session.get(overview_url, timeout=45)
    overview_resp.raise_for_status()
    overview = overview_resp.json()
    payload = overview.get("payload") or {}
    builds = payload.get("builds") or []
    if not isinstance(builds, list) or not builds:
        (ROOT / "overview.json").write_text(json.dumps(overview, indent=2), encoding="utf-8")
        raise RuntimeError("Game Jolt returned no builds; overview.json was saved for inspection.")

    manifest = {
        "game_id": GAME_ID,
        "source": f"https://gamejolt.com/games/FnafWorldUpdate3/{GAME_ID}",
        "retrieved_from": overview_url,
        "builds": [],
        "part1_identified": False,
    }
    downloaded = []
    part1 = False

    for index, build in enumerate(builds):
        if not isinstance(build, dict) or not build.get("id"):
            continue
        build_id = str(build["id"])
        info = " ".join(flatten(build))
        low = info.lower()
        item = {"id": build_id, "metadata": build, "status": "pending"}

        if any(term in low for term in (
            "thumbnail render pack", "thumbnail renders", "full demo", "demo build"
        )):
            item["status"] = "excluded_demo_or_artwork"
            manifest["builds"].append(item)
            continue

        try:
            endpoint = f"https://gamejolt.com/site-api/web/discover/games/builds/get-download-url/{build_id}"
            link_resp = session.post(
                endpoint,
                data="forceDownload:true",
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                timeout=45,
            )
            link_resp.raise_for_status()
            link_data = link_resp.json()
            file_url = (link_data.get("payload") or {}).get("url")
            if not file_url:
                item["status"] = "no_download_url"
                item["response"] = link_data
                manifest["builds"].append(item)
                continue

            # Compatibility with older tokenized Game Jolt responses.
            token_match = re.search(r"token=([^&]+)", file_url)
            if token_match:
                server_resp = session.get(
                    f"https://gamejolt.net/site-api/gameserver/{token_match.group(1)}",
                    timeout=45,
                )
                server_resp.raise_for_status()
                file_url = (server_resp.json().get("payload") or {}).get("url") or ""

            if not file_url.startswith(("https://", "http://")):
                item["status"] = "invalid_download_url"
                manifest["builds"].append(item)
                continue

            file_resp = session.get(file_url, stream=True, timeout=(30, 240), allow_redirects=True)
            file_resp.raise_for_status()
            fallback = f"gamejolt-build-{build_id}.bin"
            filename = filename_from_response(file_resp, fallback)
            filename = re.sub(r"[^A-Za-z0-9._() -]", "_", filename).strip(" .")
            if not filename:
                filename = fallback
            destination = DOWNLOADS / f"{index + 1:02d}-{filename}"
            size = 0
            with destination.open("wb") as out:
                for chunk in file_resp.iter_content(1024 * 1024):
                    if chunk:
                        out.write(chunk)
                        size += len(chunk)

            if size < 1024:
                destination.unlink(missing_ok=True)
                item["status"] = "download_too_small"
                manifest["builds"].append(item)
                continue

            item.update({
                "status": "downloaded",
                "filename": str(destination.relative_to(ROOT)),
                "size_bytes": size,
                "download_host": urlparse(file_resp.url).netloc,
            })
            downloaded.append(destination)

            if re.search(
                r"full\s*game.{0,30}part\s*1|part\s*1.{0,30}full\s*game|update\s*1.{0,25}story|story.{0,25}update\s*1",
                low,
            ):
                part1 = True

        except Exception as exc:
            item["status"] = "download_error"
            item["error"] = str(exc)

        manifest["builds"].append(item)

    manifest["downloaded_count"] = len(downloaded)
    manifest["part1_identified"] = part1
    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    # Emit a factual inventory of the downloaded builds so a name-matching
    # failure cannot be mistaken for proof that no game build exists.
    import hashlib
    import zipfile as zipfile_module

    report_lines = []
    for item in manifest["builds"]:
        metadata = item.get("metadata") or {}
        selected = {
            key: metadata.get(key)
            for key in ("id", "title", "name", "description", "version", "version_number",
                        "platform", "type", "created_on", "updated_on", "files")
            if key in metadata
        }
        report_lines.append("BUILD_METADATA " + json.dumps(
            {"id": item.get("id"), "status": item.get("status"),
             "fields": selected}, ensure_ascii=False
        ))
        if item.get("status") != "downloaded":
            continue
        file_path = ROOT / item["filename"]
        sha256 = hashlib.sha256()
        with file_path.open("rb") as source_file:
            header = source_file.read(32)
            sha256.update(header)
            for chunk in iter(lambda: source_file.read(1024 * 1024), b""):
                sha256.update(chunk)
        kind = "unknown"
        inner_entries = []
        if header.startswith(b"MZ"):
            kind = "Windows executable (PE)"
        elif header.startswith(b"PK\\x03\\x04"):
            kind = "ZIP archive"
            try:
                with zipfile_module.ZipFile(file_path) as inner:
                    inner_entries = inner.namelist()[:40]
                    bad = inner.testzip()
                    if bad:
                        kind += f" (CRC ERROR: {bad})"
            except Exception as exc:
                kind += f" (unreadable: {exc})"
        elif header.startswith(b"7z\\xbc\\xaf\\x27\\x1c"):
            kind = "7-Zip archive"
        elif header.startswith(b"Rar!"):
            kind = "RAR archive"
        elif header.startswith(b"\\x1f\\x8b"):
            kind = "GZIP archive"
        elif header.startswith(b"\\x89PNG"):
            kind = "PNG image"
        elif header.startswith(b"UnityFS"):
            kind = "Unity asset bundle"
        report_lines.append("DOWNLOADED_FILE " + json.dumps(
            {"filename": item["filename"], "size_bytes": item["size_bytes"],
             "kind": kind, "sha256": sha256.hexdigest(),
             "inner_entries_preview": inner_entries},
            ensure_ascii=False
        ))
    (ROOT / "build-report.txt").write_text("\\n".join(report_lines) + "\\n", encoding="utf-8")
    for line in report_lines:
        print(line)

    if not downloaded:
        raise RuntimeError("No downloadable build files were obtained. See manifest.json.")

    archive_name = (
        "FNaF-World-Update-3-Reimagined-Part-1-latest.zip"
        if part1 else "GameJolt-builds-unverified-not-confirmed-as-full-game.zip"
    )
    archive = ROOT / archive_name
    readme = (
        "FNaF World Update 3 (Reimagined) - public Game Jolt build downloads.\n"
        f"Source: https://gamejolt.com/games/FnafWorldUpdate3/{GAME_ID}\n"
        "The archive contains only current downloadable build entries returned by Game Jolt.\n"
        + (
            "Build metadata identifies Full Game Part 1 / Update 1 Story.\n"
            if part1 else
            "WARNING: Build metadata did not identify Full Game Part 1 / Update 1 Story. "
            "This archive is NOT confirmed as the full playable game.\n"
        )
    )
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        zf.write(ROOT / "manifest.json", "manifest.json")
        for file in downloaded:
            zf.write(file, f"GameJolt-downloads/{file.name}")
        zf.writestr("README.txt", readme)
    with zipfile.ZipFile(archive) as zf:
        corrupt = zf.testzip()
        if corrupt:
            raise RuntimeError(f"ZIP integrity test failed: {corrupt}")

    print(f"Downloaded build files: {len(downloaded)}")
    print(f"Part 1 identified: {part1}")
    print(f"Archive: {archive}")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write(f"part1={'true' if part1 else 'false'}\n")
        output.write(f"archive={archive.as_posix()}\n")
        for index, file in enumerate(downloaded, start=1):
            output.write(f"file_{index}={file.as_posix()}\\n")

if __name__ == "__main__":
    main()
