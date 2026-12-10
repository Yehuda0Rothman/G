#!/usr/bin/env python3
"""Mirror all non-expired desktop-tutorial Actions artifacts into a G Release.

The source run/job/artifact metadata is exported separately. This script copies
the actual downloadable artifact ZIPs, verifies byte counts and SHA-256 hashes,
and splits archives larger than the per-Release-asset size limit.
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
MAX_ASSET_BYTES = 1_400_000_000
RELEASE_TAG = "desktop-tutorial-full-actions-artifacts"


def api_request(method: str, url: str, headers: dict, **kwargs):
    last_error = None
    for attempt in range(8):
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
            if response.status_code >= 500 and attempt < 7:
                response.close()
                time.sleep(min(90, 5 * (attempt + 1)))
                continue
            return response
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(min(90, 5 * (attempt + 1)))
    raise RuntimeError(f"{method} failed after retries: {url}: {last_error}")


def pages(url: str, headers: dict) -> list[dict]:
    results = []
    while url:
        response = api_request("GET", url, headers)
        if response.status_code >= 400:
            raise RuntimeError(f"HTTP {response.status_code} from {url}: {response.text[:500]}")
        payload = response.json()
        if isinstance(payload, list):
            results.extend(payload)
        else:
            raise RuntimeError(f"Expected list from {url}")
        link = response.links.get("next")
        url = link["url"] if link else None
    return results


def file_sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(4 * 1024 * 1024), b""):
            h.update(block)
    return "sha256:" + h.hexdigest()


def safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._")[:100] or "artifact"


def download_artifact(artifact: dict, path: Path) -> str:
    url = f"{SOURCE_BASE}/actions/artifacts/{artifact['id']}/zip"
    response = api_request("GET", url, SOURCE_HEADERS, stream=True)
    if response.status_code >= 400:
        raise RuntimeError(f"Artifact download HTTP {response.status_code}: {response.text[:500]}")
    with path.open("wb") as target:
        for block in response.iter_content(chunk_size=4 * 1024 * 1024):
            if block:
                target.write(block)
    actual_size = path.stat().st_size
    expected_size = int(artifact.get("size_in_bytes") or 0)
    if expected_size and actual_size != expected_size:
        raise RuntimeError(
            f"Artifact size mismatch for {artifact.get('name')}: "
            f"API says {expected_size}, download is {actual_size}"
        )
    return file_sha(path)


def release_asset_list(release_id: int) -> list[dict]:
    return pages(f"{DEST_BASE}/releases/{release_id}/assets?per_page=100", DEST_HEADERS)


def upload(release_id: int, name: str, path: Path, digest: str) -> dict:
    url = (
        f"https://uploads.github.com/repos/{OWNER}/{DEST_REPO}/releases/{release_id}/assets"
        f"?name={quote(name, safe='')}"
    )
    with path.open("rb") as source:
        response = requests.post(
            url,
            headers={
                "Authorization": f"Bearer {DEST_TOKEN}",
                "Accept": "application/vnd.github+json",
                "Content-Type": "application/octet-stream",
                "Content-Length": str(path.stat().st_size),
                "User-Agent": "desktop-tutorial-full-mirror",
            },
            data=source,
            timeout=(60, 900),
        )
    if response.status_code not in (200, 201):
        raise RuntimeError(f"Upload {name} failed: HTTP {response.status_code}: {response.text[:1000]}")
    data = response.json()
    if int(data.get("size", -1)) != path.stat().st_size:
        raise RuntimeError(f"Uploaded size mismatch for {name}")
    if data.get("digest") and data["digest"].lower() != digest.lower():
        raise RuntimeError(f"Uploaded SHA-256 mismatch for {name}")
    return data


def ensure_asset(release_id: int, asset_name: str, path: Path, digest: str, assets: dict) -> str:
    existing = assets.get(asset_name)
    if (
        existing
        and int(existing.get("size", -1)) == path.stat().st_size
        and existing.get("digest")
        and existing["digest"].lower() == digest.lower()
    ):
        return "verified-existing"
    if existing:
        response = api_request(
            "DELETE", f"{DEST_BASE}/releases/assets/{existing['id']}", DEST_HEADERS
        )
        if response.status_code not in (204, 404):
            raise RuntimeError(
                f"Could not replace destination asset {asset_name}: "
                f"HTTP {response.status_code}: {response.text[:500]}"
            )
    uploaded = upload(release_id, asset_name, path, digest)
    assets[asset_name] = uploaded
    return "uploaded"


def create_or_get_release() -> dict:
    response = api_request(
        "GET", f"{DEST_BASE}/releases/tags/{RELEASE_TAG}", DEST_HEADERS
    )
    if response.status_code == 200:
        return response.json()
    if response.status_code != 404:
        raise RuntimeError(f"Could not inspect artifact Release: {response.status_code}: {response.text[:500]}")
    response = requests.post(
        f"{DEST_BASE}/releases",
        headers=DEST_HEADERS,
        json={
            "tag_name": RELEASE_TAG,
            "target_commitish": "main",
            "name": "desktop-tutorial — GitHub Actions artifacts archive",
            "body": (
                "All still-available GitHub Actions artifacts exported from the original "
                "desktop-tutorial repository. Asset names begin with their original run ID "
                "and artifact ID. Expired artifacts are listed in the metadata archive."
            ),
            "draft": False,
            "prerelease": False,
            "make_latest": "false",
        },
    )
    if response.status_code not in (200, 201):
        raise RuntimeError(f"Could not create artifact Release: {response.status_code}: {response.text[:1000]}")
    return response.json()


def iter_artifacts(metadata_root: Path):
    for run_file in sorted((metadata_root / "actions" / "runs").glob("*.json")):
        try:
            run_data = json.loads(run_file.read_text(encoding="utf-8"))
        except Exception:
            continue
        run_id = run_data.get("run_id") or run_file.stem
        for artifact in run_data.get("artifacts") or []:
            yield int(run_id), artifact


def main() -> None:
    metadata_root = Path("Projects/desktop-tutorial/.github-migration")
    artifacts = list(iter_artifacts(metadata_root))
    release = create_or_get_release()
    release_id = int(release["id"])
    existing_assets = {
        item["name"]: item for item in release_asset_list(release_id)
    }
    report = {
        "release_tag": RELEASE_TAG,
        "metadata_artifact_records": len(artifacts),
        "copied": 0,
        "already_verified": 0,
        "expired": 0,
        "failed": [],
        "bytes_downloaded": 0,
        "bytes_uploaded": 0,
    }

    for index, (run_id, artifact) in enumerate(artifacts, 1):
        artifact_id = int(artifact["id"])
        if artifact.get("expired"):
            report["expired"] += 1
            continue
        name = (
            f"run-{run_id}-artifact-{artifact_id}-"
            f"{safe_name(str(artifact.get('name') or 'artifact'))}.zip"
        )
        temp = Path(tempfile.gettempdir()) / f"desktop-tutorial-artifact-{artifact_id}.zip"
        try:
            digest = download_artifact(artifact, temp)
            report["bytes_downloaded"] += temp.stat().st_size

            if temp.stat().st_size <= MAX_ASSET_BYTES:
                status = ensure_asset(release_id, name, temp, digest, existing_assets)
                if status == "verified-existing":
                    report["already_verified"] += 1
                else:
                    report["copied"] += 1
                    report["bytes_uploaded"] += temp.stat().st_size
            else:
                parts_dir = Path(tempfile.mkdtemp(prefix=f"artifact-{artifact_id}-"))
                try:
                    part_names = []
                    with temp.open("rb") as source:
                        part_index = 0
                        while True:
                            part_path = parts_dir / f"part-{part_index:03d}"
                            count = 0
                            with part_path.open("wb") as output:
                                while count < MAX_ASSET_BYTES:
                                    block = source.read(min(4 * 1024 * 1024, MAX_ASSET_BYTES - count))
                                    if not block:
                                        break
                                    output.write(block)
                                    count += len(block)
                            if count == 0:
                                part_path.unlink(missing_ok=True)
                                break
                            part_digest = file_sha(part_path)
                            part_name = f"{name}.part-{part_index:03d}"
                            status = ensure_asset(release_id, part_name, part_path, part_digest, existing_assets)
                            if status == "uploaded":
                                report["bytes_uploaded"] += count
                            part_names.append({
                                "name": part_name,
                                "bytes": count,
                                "sha256": part_digest,
                            })
                            part_index += 1
                    manifest_path = parts_dir / "parts-manifest.json"
                    manifest_path.write_text(json.dumps({
                        "source_artifact": artifact,
                        "run_id": run_id,
                        "parts": part_names,
                        "whole_sha256": digest,
                    }, ensure_ascii=False, indent=2), encoding="utf-8")
                    manifest_name = name + ".parts-manifest.json"
                    manifest_digest = file_sha(manifest_path)
                    ensure_asset(release_id, manifest_name, manifest_path, manifest_digest, existing_assets)
                finally:
                    for item in parts_dir.iterdir():
                        item.unlink(missing_ok=True)
                    parts_dir.rmdir()
                report["copied"] += 1
        except Exception as exc:
            report["failed"].append({
                "run_id": run_id,
                "artifact_id": artifact_id,
                "name": artifact.get("name"),
                "error": str(exc)[:2000],
            })
            print(f"FAILED run={run_id} artifact={artifact_id}: {exc}", flush=True)
            continue
        finally:
            temp.unlink(missing_ok=True)

        print(
            f"[{index}/{len(artifacts)}] run={run_id} artifact={artifact_id} "
            f"{artifact.get('name')}: copied={report['copied']} verified={report['already_verified']}",
            flush=True,
        )

    report_path = Path(tempfile.gettempdir()) / "desktop-tutorial-actions-artifacts-report.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    report_digest = file_sha(report_path)
    ensure_asset(release_id, "desktop-tutorial-actions-artifacts-report.json", report_path, report_digest, existing_assets)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
