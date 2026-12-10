#!/usr/bin/env python3
"""Copy every desktop-tutorial GitHub Release and every asset into G.

Existing game-mirror Releases are reused. Other source Releases are assigned a
separate desktop-tutorial-full-* tag. Asset bytes are SHA-256 verified before
upload; reruns skip already-correct assets and repair mismatches.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import time
from pathlib import Path
from urllib.parse import quote

import requests

OWNER = "Yehuda0Rothman"
SOURCE_REPO = "desktop-tutorial"
DEST_REPO = "G"
API = "https://api.github.com"
SOURCE_BASE = f"{API}/repos/{OWNER}/{SOURCE_REPO}"
DEST_BASE = f"{API}/repos/{OWNER}/{DEST_REPO}"
TOKEN = os.environ.get("SOURCE_REPO_TOKEN")
DEST_TOKEN = os.environ.get("GITHUB_TOKEN")
if not TOKEN or not DEST_TOKEN:
    raise SystemExit("SOURCE_REPO_TOKEN and GITHUB_TOKEN are required.")

SOURCE_HEADERS = {
    "Authorization": f"Bearer {TOKEN}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}
DEST_HEADERS = {
    "Authorization": f"Bearer {DEST_TOKEN}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "desktop-tutorial-full-mirror",
}

# The destination G repository is public. Preserve complete Release/asset
# metadata for audiovisual works, but do not publicly republish their binaries
# without a clear redistribution license/authorization.
MEDIA_METADATA_ONLY_TAGS = {
    "valkaama-2010-1080p-zip",
    "the-lost-world-1925-zip",
    "the-lost-world-1925-self-extracting",
    "the-lost-world-1925-archive",
    "the-lost-world-1925",
    "the-bat-1959-english-subtitles",
    "suddenly-1954-english-with-subtitles",
    "rising-tide-2011-720p-english",
    "pendatang-2023-zip",
    "pendatang-2023-self-extracting",
    "pendatang-2023-private-archive",
    "last-man-on-earth-1964",
    "kansas-city-confidential-1952-english-subtitles",
    "internets-own-boy-2014-english",
    "bloodspell-2007-english",
}



def request(method: str, url: str, *, headers: dict, **kwargs):
    last_error = None
    for attempt in range(7):
        try:
            response = requests.request(
                method, url, headers=headers, timeout=(60, 900),
                allow_redirects=True, **kwargs
            )
            if response.status_code in (403, 429) and (
                response.headers.get("Retry-After")
                or "rate limit" in response.text.lower()
                or "secondary rate" in response.text.lower()
            ):
                delay = int(response.headers.get("Retry-After", min(90, 10 * (attempt + 1))))
                print(f"Rate limited; waiting {delay}s: {url}", flush=True)
                response.close()
                time.sleep(delay)
                continue
            return response
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(min(90, 5 * (attempt + 1)))
    raise RuntimeError(f"{method} failed after retries: {url}: {last_error}")


def get_pages(base_url: str, headers: dict) -> list[dict]:
    url = base_url
    results: list[dict] = []
    while url:
        response = request("GET", url, headers=headers)
        if response.status_code >= 400:
            raise RuntimeError(f"GET {url}: HTTP {response.status_code}: {response.text[:1000]}")
        payload = response.json()
        if isinstance(payload, list):
            results.extend(payload)
        else:
            key = "releases" if "releases" in payload else None
            if key:
                results.extend(payload[key])
            else:
                raise RuntimeError(f"Unexpected collection response from {url}")
        link = response.links.get("next")
        url = link["url"] if link else None
    return results


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        while True:
            block = source.read(4 * 1024 * 1024)
            if not block:
                break
            digest.update(block)
    return "sha256:" + digest.hexdigest()


def download_asset(asset: dict, destination: Path) -> str:
    url = asset["url"]
    last_error = None
    for attempt in range(5):
        try:
            response = request(
                "GET", url,
                headers={
                    **SOURCE_HEADERS,
                    "Accept": "application/octet-stream",
                },
                stream=True,
            )
            if response.status_code >= 400:
                raise RuntimeError(f"Asset API returned HTTP {response.status_code}: {response.text[:500]}")
            content_type = response.headers.get("Content-Type", "")
            if "application/json" in content_type:
                raise RuntimeError(f"Asset API returned JSON instead of bytes: {response.text[:500]}")
            with destination.open("wb") as output:
                for chunk in response.iter_content(chunk_size=4 * 1024 * 1024):
                    if chunk:
                        output.write(chunk)
            if destination.stat().st_size != int(asset["size"]):
                raise RuntimeError(
                    f"Size mismatch for {asset['name']}: expected {asset['size']}, got {destination.stat().st_size}"
                )
            actual = sha256_file(destination)
            expected = asset.get("digest")
            if expected and actual.lower() != str(expected).lower():
                raise RuntimeError(f"SHA-256 mismatch for {asset['name']}: expected {expected}, got {actual}")
            return actual
        except Exception as exc:
            last_error = exc
            destination.unlink(missing_ok=True)
            time.sleep(min(60, 5 * (attempt + 1)))
    raise RuntimeError(f"Could not download {asset['name']}: {last_error}")


def create_destination_release(source_release: dict, target_tag: str) -> dict:
    source_notes = source_release.get("body") or ""
    suffix = (
        "\n\n---\n"
        f"Mirrored from https://github.com/{OWNER}/{SOURCE_REPO}/releases/tag/{source_release['tag_name']}\n"
        f"Original source release created: {source_release.get('created_at')}\n"
        f"Original source release published: {source_release.get('published_at')}\n"
        f"Original source tag: {source_release['tag_name']}\n"
    )
    payload = {
        "tag_name": target_tag,
        "target_commitish": "main",
        "name": source_release.get("name") or source_release["tag_name"],
        "body": source_notes + suffix,
        "draft": bool(source_release.get("draft")),
        "prerelease": bool(source_release.get("prerelease")),
        "make_latest": "false",
    }
    response = request("POST", f"{DEST_BASE}/releases", headers=DEST_HEADERS, json=payload)
    if response.status_code >= 400:
        raise RuntimeError(
            f"Could not create Release {target_tag}: HTTP {response.status_code}: {response.text[:1500]}"
        )
    return response.json()


def refresh_release_assets(release_id: int) -> list[dict]:
    return get_pages(f"{DEST_BASE}/releases/{release_id}/assets?per_page=100", DEST_HEADERS)


def upload_asset(release_id: int, name: str, path: Path, content_type: str) -> dict:
    url = (
        f"https://uploads.github.com/repos/{OWNER}/{DEST_REPO}/releases/{release_id}/assets"
        f"?name={quote(name, safe='')}"
    )
    with path.open("rb") as source:
        response = request(
            "POST", url,
            headers={
                "Authorization": f"Bearer {DEST_TOKEN}",
                "Accept": "application/vnd.github+json",
                "Content-Type": content_type or "application/octet-stream",
                "Content-Length": str(path.stat().st_size),
                "User-Agent": "desktop-tutorial-full-mirror",
            },
            data=source,
        )
    if response.status_code not in (200, 201):
        raise RuntimeError(
            f"Upload failed for {name}: HTTP {response.status_code}: {response.text[:1500]}"
        )
    return response.json()


def main() -> None:
    source_releases = get_pages(f"{SOURCE_BASE}/releases?per_page=100", SOURCE_HEADERS)
    destination_releases = get_pages(f"{DEST_BASE}/releases?per_page=100", DEST_HEADERS)
    destination_by_tag = {release["tag_name"]: release for release in destination_releases}

    total_assets = sum(len(release.get("assets") or []) for release in source_releases)
    total_bytes = sum(
        int(asset["size"])
        for release in source_releases
        for asset in (release.get("assets") or [])
    )
    print(
        f"Found {len(source_releases)} source Releases, {total_assets} assets, "
        f"{total_bytes:,} bytes total.",
        flush=True,
    )

    summary = []
    for release_index, source_release in enumerate(source_releases, 1):
        original_tag = source_release["tag_name"]
        game_tag = "desktop-tutorial-games-" + original_tag
        full_tag = "desktop-tutorial-full-" + original_tag
        target_tag = game_tag if game_tag in destination_by_tag else full_tag
        target = destination_by_tag.get(target_tag)

        if target is None:
            target = create_destination_release(source_release, target_tag)
            destination_by_tag[target_tag] = target
            print(f"Created destination Release {target_tag}", flush=True)

        target_assets = refresh_release_assets(int(target["id"]))
        by_name = {asset["name"]: asset for asset in target_assets}

        if original_tag in MEDIA_METADATA_ONLY_TAGS:
            # Preserve the full Release description and original asset metadata,
            # including filenames, byte sizes, IDs, timestamps, URLs and digests.
            # The actual audiovisual files are deliberately not re-published to
            # this public repository without confirmed redistribution rights.
            metadata = {
                "source_repository": f"https://github.com/{OWNER}/{SOURCE_REPO}",
                "source_release": {
                    key: value for key, value in source_release.items() if key != "assets"
                },
                "assets": source_release.get("assets") or [],
                "binary_policy": "metadata-only; public redistribution rights not established",
            }
            metadata_path = Path(tempfile.gettempdir()) / f"release-metadata-{safe_name(original_tag)}.json"
            metadata_path.write_text(
                json.dumps(metadata, ensure_ascii=False, indent=2) + "\\n",
                encoding="utf-8",
            )
            metadata_name = "SOURCE-RELEASE-METADATA.json"
            existing = by_name.get(metadata_name)
            if existing and int(existing.get("size", -1)) == metadata_path.stat().st_size:
                metadata_status = "already-present"
            else:
                if existing:
                    response = request(
                        "DELETE", f"{DEST_BASE}/releases/assets/{existing['id']}", headers=DEST_HEADERS
                    )
                    if response.status_code not in (204, 404):
                        raise RuntimeError(
                            f"Could not replace metadata asset in {target_tag}: "
                            f"HTTP {response.status_code}: {response.text[:1000]}"
                        )
                upload_asset(int(target["id"]), metadata_name, metadata_path, "application/json")
                metadata_status = "uploaded"
            metadata_path.unlink(missing_ok=True)
            summary.append({
                "source_tag": original_tag,
                "destination_tag": target_tag,
                "source_release_id": source_release["id"],
                "destination_release_id": target["id"],
                "source_asset_count": len(source_release.get("assets") or []),
                "copied": 0,
                "already_verified": 0,
                "replaced": 0,
                "metadata_asset": metadata_status,
                "binary_assets_withheld": len(source_release.get("assets") or []),
            })
            print(
                f"[{release_index}/{len(source_releases)}] {original_tag}: metadata-only; "
                f"withheld {len(source_release.get('assets') or [])} audiovisual binary assets",
                flush=True,
            )
            continue

        copied = 0
        skipped = 0
        replaced = 0
        failed: list[dict] = []

        for asset_index, source_asset in enumerate(source_release.get("assets") or [], 1):
            name = source_asset["name"]
            existing = by_name.get(name)
            expected_digest = source_asset.get("digest")
            if (
                existing
                and expected_digest
                and existing.get("digest")
                and str(existing["digest"]).lower() == str(expected_digest).lower()
                and int(existing.get("size", -1)) == int(source_asset["size"])
            ):
                skipped += 1
                print(f"Already verified: {target_tag}/{name}", flush=True)
                continue

            temp_path = Path(tempfile.gettempdir()) / (
                f"desktop-tutorial-mirror-{source_asset['id']}-{safe_name(name)}"
            )
            try:
                actual_digest = download_asset(source_asset, temp_path)

                # A same-name but different or unverifiable asset is replaced only
                # after the source bytes have been downloaded and verified.
                if existing:
                    delete_response = request(
                        "DELETE",
                        f"{DEST_BASE}/releases/assets/{existing['id']}",
                        headers=DEST_HEADERS,
                    )
                    if delete_response.status_code not in (204, 404):
                        raise RuntimeError(
                            f"Could not replace existing asset {name}: "
                            f"HTTP {delete_response.status_code}: {delete_response.text[:1000]}"
                        )
                    replaced += 1

                uploaded = upload_asset(
                    int(target["id"]),
                    name,
                    temp_path,
                    source_asset.get("content_type") or "application/octet-stream",
                )
                if int(uploaded.get("size", -1)) != int(source_asset["size"]):
                    raise RuntimeError(f"Uploaded asset size mismatch for {name}")
                uploaded_digest = uploaded.get("digest")
                if uploaded_digest and str(uploaded_digest).lower() != actual_digest.lower():
                    raise RuntimeError(f"Uploaded asset digest mismatch for {name}")
                copied += 1
                by_name[name] = uploaded
                print(
                    f"Copied {target_tag}/{name}: {source_asset['size']:,} bytes ({actual_digest})",
                    flush=True,
                )
            except Exception as exc:
                failed.append({"name": name, "error": str(exc)[:2000]})
                print(f"ERROR {target_tag}/{name}: {exc}", flush=True)
                raise
            finally:
                temp_path.unlink(missing_ok=True)

        summary.append({
            "source_tag": original_tag,
            "destination_tag": target_tag,
            "source_release_id": source_release["id"],
            "destination_release_id": target["id"],
            "source_asset_count": len(source_release.get("assets") or []),
            "copied": copied,
            "already_verified": skipped,
            "replaced": replaced,
            "failed": failed,
        })
        print(
            f"[{release_index}/{len(source_releases)}] {original_tag}: "
            f"copied={copied}, already verified={skipped}, replaced={replaced}",
            flush=True,
        )

    print(json.dumps({
        "source_releases": len(source_releases),
        "source_assets": total_assets,
        "source_asset_bytes": total_bytes,
        "results": summary,
    }, ensure_ascii=False, indent=2))


def safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", name)[:80] or "asset.bin"


if __name__ == "__main__":
    main()
