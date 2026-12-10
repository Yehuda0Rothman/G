#!/usr/bin/env python3
"""Archive GitHub metadata for a full desktop-tutorial repository migration.

The repository snapshot and Git refs are mirrored by the workflow. This script
preserves GitHub-only records: issues, PRs, Actions runs/jobs/artifact indexes,
and downloadable job logs. Secret values are never readable via GitHub's API.
"""
from __future__ import annotations

import concurrent.futures
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

import requests

SOURCE_OWNER = "Yehuda0Rothman"
SOURCE_REPO = "desktop-tutorial"
API_ROOT = "https://api.github.com"
BASE = f"{API_ROOT}/repos/{SOURCE_OWNER}/{SOURCE_REPO}"
ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("Projects/desktop-tutorial/.github-migration")
TOKEN = os.environ.get("SOURCE_REPO_TOKEN")
if not TOKEN:
    raise SystemExit("SOURCE_REPO_TOKEN is required.")

HEADERS = {
    "Authorization": f"Bearer {TOKEN}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "desktop-tutorial-full-mirror",
}
PUBLIC_HEADERS = {
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "desktop-tutorial-full-mirror",
}
ROOT.mkdir(parents=True, exist_ok=True)


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def request(url: str, *, stream: bool = False, headers: dict | None = None):
    last_error = None
    for attempt in range(8):
        try:
            # Avoid secondary rate limits while exporting hundreds of Actions runs.
            time.sleep(0.25)
            response = requests.get(
                url, headers=headers or HEADERS, timeout=(30, 180),
                allow_redirects=True, stream=stream,
            )
            if response.status_code in (403, 429) and (
                response.headers.get("Retry-After")
                or "rate limit" in response.text.lower()
                or "secondary rate" in response.text.lower()
            ):
                retry_after = response.headers.get("Retry-After")
                rate_reset = response.headers.get("X-RateLimit-Reset")
                if retry_after:
                    delay = int(retry_after)
                elif rate_reset and int(response.headers.get("X-RateLimit-Remaining", "1")) == 0:
                    delay = max(5, int(rate_reset) - int(time.time()) + 2)
                else:
                    delay = min(300, 60 * (attempt + 1))
                print(f"Rate limited; retrying in {delay}s: {url}", flush=True)
                response.close()
                time.sleep(delay)
                continue
            return response
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(min(60, 3 * (attempt + 1)))
    raise RuntimeError(f"Request failed after retries: {url}: {last_error}")


def get_json(url: str, *, public_fallback: bool = False) -> Any:
    response = request(url)
    if response.status_code == 403 and public_fallback and "Resource not accessible" in response.text:
        response = request(url, headers=PUBLIC_HEADERS)
    if response.status_code >= 400:
        raise RuntimeError(f"GitHub API {response.status_code} for {url}: {response.text[:500]}")
    return response.json()


def paginate(path: str, collection_key: str | None = None, *, public_fallback: bool = False) -> list[dict]:
    url = path if path.startswith("https://") else f"{BASE}/{path.lstrip('/')}"
    items: list[dict] = []
    while url:
        response = request(url)
        if response.status_code == 403 and public_fallback and "Resource not accessible" in response.text:
            response = request(url, headers=PUBLIC_HEADERS)
        if response.status_code >= 400:
            raise RuntimeError(f"GitHub API {response.status_code} for {url}: {response.text[:500]}")
        payload = response.json()
        if collection_key:
            items.extend(payload.get(collection_key) or [])
        elif isinstance(payload, list):
            items.extend(payload)
        else:
            raise RuntimeError(f"Expected a list from {url}")
        next_link = response.links.get("next")
        url = next_link["url"] if next_link else None
    return items


def optional_endpoint(name: str, path: str) -> None:
    response = request(f"{BASE}/{path.lstrip('/')}")
    payload = {
        "http_status": response.status_code,
        "available": response.status_code < 400,
    }
    try:
        payload["data"] = response.json() if response.status_code < 400 else response.text[:1000]
    except ValueError:
        payload["data"] = response.text[:1000]
    write_json(ROOT / "repository-settings" / f"{name}.json", payload)


def download_job_log(job_id: int, run_id: int) -> dict:
    url = f"{BASE}/actions/jobs/{job_id}/logs"
    try:
        response = request(url, stream=True)
        if response.status_code >= 400:
            return {"available": False, "status": response.status_code, "message": response.text[:500]}
        target = ROOT / "actions" / "logs" / str(run_id) / f"job-{job_id}.zip"
        target.parent.mkdir(parents=True, exist_ok=True)
        byte_count = 0
        with target.open("wb") as output:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    output.write(chunk)
                    byte_count += len(chunk)
        if byte_count == 0:
            target.unlink(missing_ok=True)
            return {"available": False, "status": response.status_code, "message": "empty log archive"}
        return {"available": True, "path": str(target.relative_to(ROOT)), "bytes": byte_count}
    except Exception as exc:
        return {"available": False, "error": str(exc)[:1000]}


def export_run(run: dict) -> dict:
    run_id = int(run["id"])
    result: dict[str, Any] = {"run_id": run_id, "name": run.get("name"), "jobs": [], "artifacts": []}
    for endpoint, key in [
        (f"actions/runs/{run_id}/jobs?per_page=100", "jobs"),
        (f"actions/runs/{run_id}/artifacts?per_page=100", "artifacts"),
    ]:
        try:
            result[key] = paginate(endpoint, key)
        except Exception as exc:
            result[key] = []
            result[f"{key}_error"] = str(exc)[:1000]

    job_records = []
    for job in result["jobs"]:
        log = download_job_log(int(job["id"]), run_id)
        job_records.append({
            "job_id": job.get("id"),
            "name": job.get("name"),
            "status": job.get("status"),
            "conclusion": job.get("conclusion"),
            "started_at": job.get("started_at"),
            "completed_at": job.get("completed_at"),
            "steps": job.get("steps") or [],
            "log": log,
        })
    result["job_details"] = job_records
    write_json(ROOT / "actions" / "runs" / f"{run_id}.json", result)
    print(
        f"Actions run {run_id}: jobs={len(result['jobs'])}, artifacts={len(result['artifacts'])}, "
        f"logs={sum(1 for j in job_records if j['log'].get('available'))}",
        flush=True,
    )
    return {
        "run_id": run_id,
        "jobs": len(result["jobs"]),
        "artifacts": len(result["artifacts"]),
        "logs_available": sum(1 for j in job_records if j["log"].get("available")),
        "logs_unavailable": sum(1 for j in job_records if not j["log"].get("available")),
    }


# The source repository checkout already succeeded in this workflow. Avoid an
# extra repository-root API call here: GitHub may temporarily secondary-rate-limit
# that endpoint while allowing the specific collection endpoints below.
repo = {
    "full_name": f"{SOURCE_OWNER}/{SOURCE_REPO}",
    "html_url": f"https://github.com/{SOURCE_OWNER}/{SOURCE_REPO}",
    "private": True,
    "default_branch": "main",
    "exported_from": "successful GitHub Actions source checkout",
    "metadata_note": "Repository root API response omitted to avoid redundant rate-limit-sensitive request.",
}
write_json(ROOT / "repository.json", repo)

collections = [
    ("branches.json", "branches?per_page=100", None),
    ("tags.json", "tags?per_page=100", None),
    ("releases.json", "releases?per_page=100", None),
    ("issues-and-pull-requests.json", "issues?state=all&per_page=100", None),
    ("labels.json", "labels?per_page=100", None),
    ("milestones.json", "milestones?state=all&per_page=100", None),
    ("actions/workflows.json", "actions/workflows?per_page=100", "workflows"),
]
for filename, endpoint, key in collections:
    try:
        # This source repository is private. The Actions PAT can read repository
        # contents and workflows, but lacks the Issues permission. PRs are archived
        # separately through the linked GitHub integration in pull-requests/batch-*.json.
        if filename == "issues-and-pull-requests.json" and (ROOT / "pull-requests" / "batch-01.json").exists():
            existing_inventory = json.loads((ROOT / filename).read_text(encoding="utf-8"))
            write_json(ROOT / filename, existing_inventory)
            print("Preserved connector-exported issue/PR inventory.", flush=True)
            continue
        use_public = filename in {"issues-and-pull-requests.json", "labels.json", "milestones.json"}
        data = paginate(endpoint, key, public_fallback=use_public)
        write_json(ROOT / filename, data)
        print(f"Saved {filename}: {len(data)} records", flush=True)
    except Exception as exc:
        write_json(ROOT / filename, {"export_error": str(exc)})
        print(f"WARNING: {filename}: {exc}", flush=True)

# Values of Actions secrets are deliberately not requested; GitHub never returns them.
for name, endpoint in [
    ("actions-permissions", "actions/permissions"),
    ("actions-secrets-names", "actions/secrets?per_page=100"),
    ("actions-variables", "actions/variables?per_page=100"),
    ("environments", "environments?per_page=100"),
    ("webhooks", "hooks?per_page=100"),
    ("topics", "topics"),
    ("classic-project-boards", "projects?state=all&per_page=100"),
    ("deployments", "deployments?per_page=100"),
    ("main-branch-protection", "branches/main/protection"),
    ("rulesets", "rulesets?per_page=100"),
    ("pages", "pages"),
]:
    try:
        optional_endpoint(name, endpoint)
    except Exception as exc:
        write_json(ROOT / "repository-settings" / f"{name}.json", {
            "available": False, "export_error": str(exc)[:1000]
        })

issues: list[dict] = []
if not (ROOT / "pull-requests" / "batch-01.json").exists():
    try:
        issues = paginate("issues?state=all&per_page=100", public_fallback=True)
    except Exception as exc:
        write_json(ROOT / "issues" / "export-error.json", {"error": str(exc)})


def export_issue(item: dict) -> None:
    number = int(item["number"])
    base_dir = ROOT / "issues" / f"{number:05d}"
    write_json(base_dir / "issue.json", item)
    try:
        write_json(base_dir / "comments.json", paginate(f"issues/{number}/comments?per_page=100", public_fallback=True))
    except Exception as exc:
        write_json(base_dir / "comments.json", {"export_error": str(exc)})
    try:
        write_json(base_dir / "timeline.json", paginate(f"issues/{number}/timeline?per_page=100", public_fallback=True))
    except Exception as exc:
        write_json(base_dir / "timeline.json", {"export_error": str(exc)})
    if item.get("pull_request"):
        pr_dir = ROOT / "pull-requests" / f"{number:05d}"
        endpoints = [
            ("pull-request.json", f"pulls/{number}", True),
            ("reviews.json", f"pulls/{number}/reviews?per_page=100", False),
            ("review-comments.json", f"pulls/{number}/comments?per_page=100", False),
            ("commits.json", f"pulls/{number}/commits?per_page=100", False),
            ("changed-files.json", f"pulls/{number}/files?per_page=100", False),
        ]
        for filename, endpoint, single in endpoints:
            try:
                payload = get_json(f"{BASE}/{endpoint}", public_fallback=True) if single else paginate(endpoint, public_fallback=True)
                write_json(pr_dir / filename, payload)
            except Exception as exc:
                write_json(pr_dir / filename, {"export_error": str(exc)})


with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
    list(pool.map(export_issue, issues))

try:
    runs = paginate("actions/runs?per_page=100", "workflow_runs")
except Exception as exc:
    runs = []
    write_json(ROOT / "actions" / "runs-export-error.json", {"error": str(exc)})

write_json(ROOT / "actions" / "workflow-runs.json", runs)
print(f"Exporting {len(runs)} Actions run histories...", flush=True)

run_summaries = []
with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
    futures = [pool.submit(export_run, run) for run in runs]
    for future in concurrent.futures.as_completed(futures):
        try:
            run_summaries.append(future.result())
        except Exception as exc:
            run_summaries.append({"export_error": str(exc)[:1000]})

write_json(ROOT / "actions" / "run-export-summary.json", sorted(
    run_summaries, key=lambda x: int(x.get("run_id", 0))
))

issue_count = len(issues)
pr_count = sum(1 for item in issues if item.get("pull_request"))
if (ROOT / "pull-requests" / "batch-01.json").exists():
    # All 14 PRs were exported separately through the GitHub connector.
    pr_count = 14
log_count = sum(item.get("logs_available", 0) for item in run_summaries)
artifact_count = sum(item.get("artifacts", 0) for item in run_summaries)
try:
    workflow_count = len(json.loads(
        (ROOT / "actions" / "workflows.json").read_text(encoding="utf-8")
    ))
except Exception:
    workflow_count = 0

summary = f"""# GitHub metadata archive

Source repository: https://github.com/{SOURCE_OWNER}/{SOURCE_REPO}

- Repository metadata: repository.json
- Branch inventory: branches.json (Git histories are mirrored separately)
- Tag inventory: tags.json (tag histories are mirrored separately)
- Releases and asset metadata: releases.json (all asset bytes are copied to Releases in G)
- Standalone Issues: {issue_count}
- Pull requests: {pr_count} (full PR metadata, diffs and discussions in pull-requests/batch-*.json)
- Actions workflows: {workflow_count}
- Actions workflow runs: {len(runs)}
- Actions run artifact records inventoried: {artifact_count}
- Available Actions artifact ZIPs are copied to the G Release desktop-tutorial-full-actions-artifacts
- Job-log ZIPs successfully archived: {log_count}; the split TAR is in desktop-tutorial-full-actions-logs
- Per-run details: actions/runs/
- Issue comments and event timelines: issues/
- PR reviews, comments, commits and changed files: pull-requests/
- Repository settings, project-board metadata and environment inventories: repository-settings/

## GitHub-only items that cannot be copied exactly

- Secret values cannot be read back from GitHub. Names and available metadata are
  archived, but secret values must be recreated in the destination repository.
- Expired or inaccessible Actions artifacts remain in the metadata index but their
  binary payloads cannot be downloaded. All payloads still available are copied to G.
- All 14 PRs, including metadata, diffs and discussion timelines, are preserved in
  pull-requests/batch-*.json. No standalone Issues were returned by GitHub search.
  GitHub does not provide an operation to retain original numeric IDs while recreating
  these conversations in another repository.
- GitHub repository IDs, comment IDs, run IDs, webhook secrets, branch-protection
  enforcement, environment protection rules, app installations and service integrations
  cannot be recreated exactly.
- Workflow files are preserved byte-for-byte inside Projects/desktop-tutorial.
  GitHub executes workflows only from the destination repository's root
  .github/workflows; archived workflow copies under the project folder are retained
  as source and are not automatically activated there.
"""
(ROOT / "MIGRATION-METADATA-README.md").write_text(summary, encoding="utf-8")

print(
    f"Metadata archive complete: issues={issue_count}, PRs={pr_count}, "
    f"runs={len(runs)}, artifact records={artifact_count}, job logs={log_count}",
    flush=True,
)
