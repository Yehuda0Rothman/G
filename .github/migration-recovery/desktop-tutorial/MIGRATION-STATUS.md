# desktop-tutorial → G migration status

Verified source files and Git refs, plus pending GitHub-only payloads.

```json
{
  "source_repository": "Yehuda0Rothman/desktop-tutorial",
  "destination_repository": "Yehuda0Rothman/G",
  "checked_at": "2026-12-10",
  "verified": {
    "main_working_tree_files": {
      "source": 87,
      "destination": 87,
      "identical_blob_sha": true
    },
    "git_branches": {
      "source": 55,
      "destination": 55,
      "identical_commit_sha": true
    },
    "pull_requests": {
      "archived": 14,
      "archive_files": 4,
      "includes_metadata_diffs_and_discussions": true
    },
    "standalone_issues": {
      "found": 0
    },
    "actions_history": {
      "runs": 672,
      "jobs": 715,
      "artifact_records": 22,
      "logs_originally_available": 681,
      "logs_unavailable_or_expired": 34
    }
  },
  "pending": {
    "git_tags": {
      "source": 20,
      "destination_namespaced": 0
    },
    "releases": {
      "source_releases": 21,
      "assets": 29,
      "total_asset_bytes": 30161389967
    },
    "actions_job_log_payloads": {
      "expected_downloads": 681,
      "status": "currently being downloaded and packaged into Release assets"
    },
    "actions_artifact_payloads": {
      "expected_artifact_records": 22,
      "status": "not yet copied"
    },
    "releases_assets": {
      "status": "not yet completed"
    }
  },
  "current_workflow_run": {
    "id": 48443073307,
    "url": "https://github.com/Yehuda0Rothman/G/actions/runs/48443073307",
    "status": "in_progress",
    "active_step": "Package available Actions job logs for the destination Release"
  },
  "limitations": {
    "secret_values": "GitHub does not expose existing secret values. Secret names and metadata are archived; values must be recreated in G.",
    "original_issue_pr_numeric_ids": "GitHub does not let another repository recreate original numeric issue/PR IDs. Full PR records, diffs and discussions are archived as JSON.",
    "workflows": "Original workflows are preserved byte-for-byte under Projects/desktop-tutorial/.github. They are not automatically activated because GitHub only runs workflow files placed in G's root .github/workflows."
  }
}
```
