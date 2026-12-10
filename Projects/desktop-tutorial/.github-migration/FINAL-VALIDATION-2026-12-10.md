# Final Migration Validation — 2026-12-10

Source: `Yehuda0Rothman/desktop-tutorial` (private)  
Destination: `Yehuda0Rothman/G` (public)  
Snapshot location: `Projects/desktop-tutorial/`

## Repository files and Git history

- The source `main` working-tree snapshot, including hidden files, code, documentation, tests, scripts, configuration and the original `.github` directory, was committed under `Projects/desktop-tutorial/`.
- All 55 source branches were verified in G under `refs/heads/desktop-tutorial-all/*`. Every mirrored branch points to the exact same commit SHA as its source branch.
- The source has 20 tags. Seventeen were created under `refs/tags/desktop-tutorial-all/*` and their object SHAs match the source. GitHub rejected creation of the remaining three tag refs with HTTP 403 (`Resource not accessible by integration` / missing workflow-related permission). To retain their exact commit targets, three verified archive branches were created:
  - `desktop-tutorial-tag-archive/valkaama-2010-1080p-zip`
  - `desktop-tutorial-tag-archive/the-lost-world-1925-self-extracting`
  - `desktop-tutorial-tag-archive/pendatang-2023-self-extracting`
  Each alias points to the exact commit SHA named by its source tag. These aliases are branches, not Git tag refs.
- All 14 archived Pull Request head commits are accessible in G. PR metadata and diffs are archived in `.github-migration/pull-requests/batch-01.json` through `batch-04.json`.

## GitHub Releases and assets

- 20 of 20 source Releases were copied.
- All 26 original Release assets were copied. The source payload total was 29,814,585,521 bytes.
- SHA-256 checks were performed during download, splitting and upload. Assets exceeding GitHub's per-asset limit were split into parts; reconstruction instructions and part manifests were added alongside them.
- No Release asset copy was reported as failed by the migration script.

## GitHub Actions history, logs and artifacts

- 672 workflow-run records and 715 job records were archived.
- All 681 originally downloadable job logs were downloaded: 681 saved, 0 unavailable.
- All 22 non-expired Actions artifact payloads were copied: 22 copied, 0 expired, 0 failed; 3,721,625,686 bytes uploaded.
- The log archive and Actions artifacts are published in separate Releases:
  - `desktop-tutorial-full-actions-logs`
  - `desktop-tutorial-full-actions-artifacts`

## Issues, Pull Requests, wiki and settings

- There were 0 standalone Issues. The 14 issue-endpoint records were Pull Requests; all 14 PRs are in the archive above.
- No accessible source wiki repository was found, so there was no wiki content or wiki history to copy.
- Repository and Actions configuration metadata was exported under `.github-migration/repository-settings/`. GitHub does not expose secret values for export; only secret names/metadata can be inventoried. Secret values must be recreated separately if needed.
- Original source workflow definitions are preserved in the snapshot. They remain nested under `Projects/desktop-tutorial/.github/workflows`; GitHub only activates workflows in the destination repository's root `.github/workflows`.

## Run records

- Main migration: https://github.com/Yehuda0Rothman/G/actions/runs/48443073307
- Tag-ref recovery attempt (blocked by GitHub integration permissions): https://github.com/Yehuda0Rothman/G/actions/runs/48457714767

## Final status

The working-tree snapshot, all 55 branch refs, all source Release payloads, all available Actions logs, all non-expired Actions artifacts, all 14 PR archives and all 14 PR head commits are present and verified.

The only Git-ref difference is that three source tags are represented by exact-SHA archive branches instead of actual tag refs, due GitHub's 403 restriction on creating those refs with the available Actions integration. No source wiki existed that could be accessed, and GitHub secret values cannot be exported.
