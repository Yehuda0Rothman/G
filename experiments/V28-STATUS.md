# V28 — simple continuation history (experimental)

This branch is based directly on the V27 X88 prototype. It changes only the search module and adds tests; the playable V25/V26 HTML and `main` are untouched.

## Change

- Adds a small `Int16Array(2 * 64 * 64)` continuation-history table.
- The table scores quiet-move destinations in the context of the destination of the preceding move, with a separate region for each side.
- The score is updated only when a quiet move causes an alpha-beta cutoff, using a depth-squared bonus and a bounded value.
- The preceding move context is propagated through negamax and quiescence. A null move resets the context.
- Does not add ProbCut, LMP, Correction History, NNUE, or new evaluation terms.

This is intentionally a simple first test of continuation history, not a full Stockfish-style multi-ply history system.

## Correctness checks performed in the in-chat JavaScript runtime

- Initial-position perft depths 1–4: 20, 400, 8,902, 197,281.
- Kiwipete perft depths 1–3: 48, 2,039, 97,862.
- Endgame perft depths 1–3: 14, 191, 2,812.
- Search returned a legal move and restored the exact root FEN and hash.
- The continuation table received updates during search.
- A direct test confirmed that the previous-move context changes quiet-move ordering and the update remains bounded.

The committed Node.js test file has not been run with a full Node CLI or GitHub Actions. Equivalent cases were exercised directly in the JavaScript runtime.

## Initial same-budget benchmark against V27 baseline

Ponder disabled; a fresh search engine for each position; 700 ms budget:

| Position | V27 nodes / depth / move | V28 nodes / depth / move |
|---|---|---|
| Start | 11,776 / 5 / b1c3 | 12,032 / 5 / b1c3 |
| Italian | 9,728 / 3 / b1c3 | 9,216 / 3 / b1c3 |
| Kiwipete | 12,032 / 2 / e2a6 | 10,752 / 2 / e2a6 |
| Sicilian | 9,984 / 4 / b1c3 | 9,728 / 4 / b1c3 |

V28 visited about 4.1% fewer nodes in total, with the same best move and depth in these four positions.

Repeat checks:
- 1-second start and Italian: about 2.7% fewer total nodes.
- 3-second start and Italian: about 4.6% fewer total nodes.
- 5-second starting position: 70,144 vs 76,544 nodes (about 8.4% fewer), both depth 6 and b1c3.

Elapsed time did not improve consistently; V28 was roughly equal or slightly slower due to the extra table lookup/update. No playing-strength claim is justified yet. A short head-to-head match is still needed before deciding whether to keep this mechanism.

## Decision

Experimental only. Do not merge into V26 or `main` until a controlled game match shows an actual playing-strength benefit, not just fewer search nodes.
