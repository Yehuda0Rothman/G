#!/usr/bin/env python3
"""Re-download the already-inventoried Actions job logs and package them for G.

The full 672-run metadata archive already contains each job ID, availability flag
and original byte count. This avoids repeating the expensive run/jobs/artifacts API
enumeration and only downloads the 681 log archives that were available originally.
"""
from __future__ import annotations

import concurrent.futures
import json
import os
import sys
import tarfile
import time
from pathlib import Path

import requests

OWNER = "Yehuda0Rothman"
REPO = "desktop-tutorial"
BASE = f"https://api.github.com/repos/{OWNER}/{REPO}"
TOKEN = os.environ.get("SOURCE_REPO_TOKEN")
if not TOKEN:
    raise SystemExit("SOURCE_REPO_TOKEN is required.")

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("Projects/desktop-tutorial/.github-migration")
OUTPUT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "actions-log-parts"
OUTPUT.mkdir(parents=True, exist_ok=True)
HEADERS = {
    "Authorization": f"Bearer {TOKEN}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "desktop-tutorial-actions-log-mirror",
}


def download_one(record: dict) -> dict:
    run_id = int(record["run_id"])
    job_id = int(record["job_id"])
    expected = int(record.get("expected_bytes") or 0)
    destination = ROOT / "actions" / "logs" / str(run_id) / f"job-{job_id}.zip"
    destination.parent.mkdir(parents=True, exist_ok=True)

    if destination.exists() and (not expected or destination.stat().st_size == expected):
        return {
            "run_id": run_id, "job_id": job_id, "status": "already-present",
            "bytes": destination.stat().st_size,
        }

    url = f"{BASE}/actions/jobs/{job_id}/logs"
    last_error = None

    for attempt in range(9):
        try:
            time.sleep(0.25)
            response = requests.get(
                url, headers=HEADERS, stream=True, timeout=(30, 180),
                allow_redirects=True,
            )

            if response.status_code in (403, 429) and (
                response.headers.get("Retry-After")
                or "rate limit" in response.text.lower()
                or "secondary rate" in response.text.lower()
            ):
                retry_after = response.headers.get("Retry-After")
                delay = int(retry_after) if retry_after else min(300, 60 * (attempt + 1))
                print(f"Rate limited while downloading job {job_id}; retry in {delay}s", flush=True)
                response.close()
                time.sleep(delay)
                continue

            if response.status_code in (404, 410):
                return {
                    "run_id": run_id, "job_id": job_id, "status": "expired-or-unavailable",
                    "http_status": response.status_code,
                }

            if response.status_code >= 500:
                last_error = f"HTTP {response.status_code}: {response.text[:500]}"
                response.close()
                time.sleep(min(90, 5 * (attempt + 1)))
                continue

            if response.status_code >= 400:
                return {
                    "run_id": run_id, "job_id": job_id, "status": "failed",
                    "http_status": response.status_code, "message": response.text[:1000],
                }

            byte_count = 0
            with destination.open("wb") as output:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    if chunk:
                        output.write(chunk)
                        byte_count += len(chunk)

            if byte_count == 0:
                destination.unlink(missing_ok=True)
                last_error = "empty response body"
                continue

            if expected and byte_count != expected:
                destination.unlink(missing_ok=True)
                last_error = f"byte-count mismatch: expected {expected}, received {byte_count}"
                continue

            return {
                "run_id": run_id, "job_id": job_id, "status": "downloaded",
                "bytes": byte_count,
            }

        except requests.RequestException as exc:
            last_error = str(exc)
            destination.unlink(missing_ok=True)
            time.sleep(min(90, 5 * (attempt + 1)))

    return {
        "run_id": run_id, "job_id": job_id, "status": "failed",
        "error": last_error or "retry limit reached",
    }


def main() -> None:
    run_files = sorted((ROOT / "actions" / "runs").glob("*.json"))
    if len(run_files) != 672:
        raise SystemExit(
            f"Expected the complete 672-run archive; found {len(run_files)} per-run JSON files."
        )

    expected_records: list[dict] = []
    for path in run_files:
        data = json.loads(path.read_text(encoding="utf-8"))
        run_id = int(data.get("run_id") or path.stem)
        for job in data.get("job_details") or []:
            log = job.get("log") or {}
            if log.get("available"):
                expected_records.append({
                    "run_id": run_id,
                    "job_id": int(job["job_id"]),
                    "expected_bytes": int(log.get("bytes") or 0),
                })

    print(
        f"Verified 672 Actions run records; {len(expected_records)} job logs were originally downloadable.",
        flush=True,
    )

    results: list[dict] = []
    # Serial requests avoid the secondary rate limits caused by the previous
    # six-worker export attempt.
    for index, record in enumerate(expected_records, 1):
        result = download_one(record)
        results.append(result)
        if index % 20 == 0 or index == len(expected_records):
            succeeded = sum(1 for x in results if x["status"] in {"downloaded", "already-present"})
            missing = sum(1 for x in results if x["status"] != "downloaded" and x["status"] != "already-present")
            print(
                f"Actions logs: {index}/{len(expected_records)} processed; "
                f"{succeeded} saved, {missing} unavailable/failed.",
                flush=True,
            )

    logs_root = ROOT / "actions" / "logs"
    downloaded_files = sorted(logs_root.glob("**/*.zip")) if logs_root.exists() else []
    report = {
        "source_repository": f"{OWNER}/{REPO}",
        "source_run_records": len(run_files),
        "originally_available_job_logs": len(expected_records),
        "successfully_downloaded_or_present": sum(
            1 for x in results if x["status"] in {"downloaded", "already-present"}
        ),
        "unavailable_or_failed": [x for x in results if x["status"] not in {"downloaded", "already-present"}],
        "log_files": len(downloaded_files),
        "log_bytes": sum(x.stat().st_size for x in downloaded_files),
        "results": results,
    }
    report_path = ROOT / "actions" / "job-log-download-report.json"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    tar_path = OUTPUT / "desktop-tutorial-actions-logs.tar"
    OUTPUT.mkdir(parents=True, exist_ok=True)
    if tar_path.exists():
        tar_path.unlink()
    with tarfile.open(tar_path, "w") as archive:
        if logs_root.exists():
            archive.add(logs_root, arcname="actions/logs")

    part_size = 1_400_000_000
    part_paths: list[Path] = []
    with tar_path.open("rb") as source:
        part_index = 0
        while True:
            part_path = OUTPUT / f"desktop-tutorial-actions-logs.tar.part-{part_index:03d}"
            count = 0
            with part_path.open("wb") as target:
                while count < part_size:
                    block = source.read(min(4 * 1024 * 1024, part_size - count))
                    if not block:
                        break
                    target.write(block)
                    count += len(block)
            if count == 0:
                part_path.unlink(missing_ok=True)
                break
            part_paths.append(part_path)
            part_index += 1

    join_text = [
        "Source repository: https://github.com/Yehuda0Rothman/desktop-tutorial",
        f"Archived Actions run records: {len(run_files)}",
        f"Job log files downloaded: {report['successfully_downloaded_or_present']}",
        f"Job log files unavailable/failed: {len(report['unavailable_or_failed'])}",
        f"Uncompressed TAR bytes: {tar_path.stat().st_size}",
        "",
        "Download every .part file into one Windows folder, then run:",
        'copy /b desktop-tutorial-actions-logs.tar.part-* desktop-tutorial-actions-logs.tar',
        "Extract the resulting TAR with Windows 11, 7-Zip or tar.",
    ]
    (OUTPUT / "JOIN-ACTIONS-LOGS.txt").write_text("\n".join(join_text) + "\n", encoding="utf-8")

    # The actual logs are now packaged as Release assets; keep the repository
    # metadata compact and the download report committed, not 681 separate ZIPs.
    if logs_root.exists():
        for path in sorted(logs_root.glob("**/*"), reverse=True):
            if path.is_file():
                path.unlink()
            elif path.is_dir():
                path.rmdir()

    tar_path.unlink(missing_ok=True)
    print(json.dumps({
        "runs": len(run_files),
        "expected_logs": len(expected_records),
        "saved_logs": report["successfully_downloaded_or_present"],
        "unavailable_logs": len(report["unavailable_or_failed"]),
        "tar_parts": [{"name":x.name,"bytes":x.stat().st_size} for x in part_paths],
        "report": str(report_path),
    }, ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
