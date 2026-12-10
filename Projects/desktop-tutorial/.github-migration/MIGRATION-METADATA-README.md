# GitHub metadata archive

Source repository: https://github.com/Yehuda0Rothman/desktop-tutorial

- Repository metadata: repository.json
- Branch inventory: branches.json (Git histories are mirrored separately)
- Tag inventory: tags.json (tag histories are mirrored separately)
- Releases and asset metadata: releases.json (all asset bytes are copied to Releases in G)
- Issues and pull requests: 0 records, including 0 PRs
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

- Secret values cannot be read back from GitHub. Names and available metadata are
  archived, but secret values must be recreated in the destination repository.
- Expired or inaccessible Actions artifacts remain in the metadata index but their
  binary payloads cannot be downloaded. All payloads still available are copied to G.
- Issues and PRs, including their conversations, are preserved as complete JSON
  archives; GitHub does not provide an operation to retain their original numeric
  IDs while recreating them in another repository.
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
