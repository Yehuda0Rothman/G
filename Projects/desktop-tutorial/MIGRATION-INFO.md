# Complete repository mirror

Original repository:
https://github.com/Yehuda0Rothman/desktop-tutorial

This directory is a complete working-tree snapshot of the source repository's
main branch. It includes all source files, hidden files, documentation, tests,
tools, scripts, configuration and the original .github directory.

Git branches and tags, with their full reachable history, are mirrored separately
in this destination under:
- branches: desktop-tutorial-all/<original-branch-name>
- tags: desktop-tutorial-all/<original-tag-name>
- pull-request refs, when GitHub exposes them: desktop-tutorial-all-pull/*

GitHub-only metadata, Issues, PR conversations, Actions run/job/artifact indexes
and available Actions job logs are archived under .github-migration and in the
dedicated Release desktop-tutorial-full-actions-logs.

All source Releases and their assets are copied to Releases in G. Existing game
mirror Releases are retained; additional source Releases use desktop-tutorial-full-*.

Important platform limitation: GitHub only runs workflow files located directly
in the destination repository's .github/workflows directory. The original
workflow definitions are preserved intact in this snapshot, but are not silently
activated from this nested directory. Actions secrets are never readable from
GitHub; only secret names can be inventoried, so values must be recreated.
