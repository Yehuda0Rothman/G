# GitHub metadata archive

Source repository: https://github.com/Yehuda0Rothman/desktop-tutorial

- Repository metadata: repository.json
- Branch inventory: branches.json (Git histories are mirrored separately)
- Tag inventory: tags.json (tag histories are mirrored separately)
- Releases and asset metadata: releases.json (all asset bytes are copied to Releases in G)
- Standalone Issues: 0
- Pull requests: 14 (full metadata, diffs and discussion timelines in pull-requests/batch-01.json through batch-04.json)
- Actions workflows: 109
- Actions workflow runs: 672
- Actions run artifact records inventoried: 22
- Available Actions artifact ZIPs are copied to the G Release desktop-tutorial-full-actions-artifacts
- Job-log ZIPs successfully archived: 681; the split TAR is in desktop-tutorial-full-actions-logs
- Per-run details: actions/runs/
- Issue comments and event timelines: issues/
- PR reviews, comments, commits and changed files: pull-requests/
- Repository settings, project-board metadata and environment inventories: repository-settings/

## GitHub-only items that cannot be copied exactly

- The source repository is private. The Actions PAT lacks the Issues REST permission;
  PR information was therefore exported with the linked GitHub integration and stored
  in pull-requests/batch-*.json.
- Secret values cannot be read back from GitHub. Names and available metadata are
  archived, but secret values must be recreated in the destination repository.
- Expired or inaccessible Actions artifacts remain in the metadata index but their
  binary payloads cannot be downloaded. All payloads still available are copied to G.
- All 14 PRs, including metadata, diffs and discussion timelines, are preserved in
  pull-requests/batch-*.json. GitHub search returned no standalone Issues. GitHub does
  not provide an operation to retain original numeric IDs while recreating conversations.
- GitHub repository IDs, comment IDs, run IDs, webhook secrets, branch-protection
  enforcement, environment protection rules, app installations and service integrations
  cannot be recreated exactly.
- Workflow files are preserved byte-for-byte inside Projects/desktop-tutorial.
  GitHub executes workflows only from the destination repository's root
  .github/workflows; archived workflow copies under the project folder are retained
  as source and are not automatically activated there.

## Actions job-log payload

Download the split TAR assets from the G Release:
https://github.com/Yehuda0Rothman/G/releases/tag/desktop-tutorial-full-actions-logs

The metadata JSON records which log archives were available or expired.

## Actions job-log payload

Download the split TAR assets from the G Release:
https://github.com/Yehuda0Rothman/G/releases/tag/desktop-tutorial-full-actions-logs

The metadata archive includes the download report and marks expired logs.
