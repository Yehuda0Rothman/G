# V30 guarded LMP — experiment status

## Branch and scope
- Branch: `chess-v30-lmp-guards-2026-11-10`
- Derived from the V29 experiment. V29, V26 and main were not modified.
- Search code: `experiments/v27-x88-search.js`
- Tests: `tests/v30-lmp-guards.cjs`
- Experimental X88 engine only; no standalone HTML or Ponder integration.

## What changed from V29
Two small guards were added:
1. LMP only runs in a narrow-window (non-PV) node.
2. LMP only runs while previously searched moves have failed to improve the node's original alpha.
3. It does not prune when the current best score indicates a near-mate loss.

Other V29 restrictions remain: quiet moves only, depth 1–3, move index at or above `depth * depth + 5`, not the TT move, not while in check, and not if the move gives check.

The guards reuse existing search variables. No new evaluation tables or dependencies were added.

## Correctness
- Start Perft depths 1–4: 20, 400, 8,902, 197,281.
- Kiwipete depths 1–3: 48, 2,039, 97,862.
- Endgame depths 1–3: 14, 191, 2,812.
- Search returned a legal move and restored FEN and hash exactly.
- The test file is committed and executed in the direct JavaScript runtime; Node.js CLI and GitHub Actions were not run.
- All eight match game logs were replayed: every UCI move was legal, and every final FEN matched exactly.

## Fixed-depth 5 comparison

| Position | V27 move / nodes | V29 move / nodes | V30 move / nodes |
|---|---|---|---|
| Start | b1c3 / 10,551 | b1c3 / 5,893 | b1c3 / 4,372 |
| Italian | d2d4 / 28,816 | b1c3 / 11,140 | b2b4 / 15,150 |
| Kiwipete | d5e6 / 187,411 | e2a6 / 61,808 | e2a6 / 90,783 |
| Sicilian | b1c3 / 18,927 | g1e2 / 7,492 | b1c3 / 8,638 |
| Game 1 key position, ply 13 | e2f4 / 22,409 | a2a4 / 11,097 | e2f4 / 16,574 |
| Game 4 endgame, ply 86 | a5a4 / 17,082 | b3b2 / 9,585 | a5b5 / 5,300 |

At the key opening position, V30 returned to the V27 choice instead of V29's a2a4. In the Sicilian and starting position, V30 also matched V27 while searching fewer nodes. Italian and Kiwipete still differ.

## Eight-game head-to-head vs V27
Four opening positions, each played once with V30 White and once with V30 Black. 700ms per move, Ponder disabled, a new search engine per turn, and no artificial ply cap.

| Game | Opening | V30 color | Result |
|---|---|---|---|
| 1 | Start | White | V30 win by checkmate |
| 2 | Start | Black | Draw by threefold repetition |
| 3 | Italian | White | Draw by threefold repetition |
| 4 | Italian | Black | Draw by threefold repetition |
| 5 | French | White | V27 win by checkmate |
| 6 | French | Black | Draw by threefold repetition |
| 7 | Sicilian | White | Draw by threefold repetition |
| 8 | Sicilian | Black | V30 win by checkmate |

Final score: V30 4.5/8; V27 3.5/8 (V30: 2 wins, 5 draws, 1 loss).

### Aggregate search metrics
| Metric | V27 | V30 |
|---|---:|---:|
| Turns | 298 | 298 |
| Nodes | 5,280,697 | 4,003,408 |
| Nodes per turn | 17,720 | 13,434 |
| Average completed depth | 4.93 | 5.34 |
| Average time per turn | 690ms | 689ms |

V30 searched 24.2% fewer nodes per turn and reached a higher average completed depth at essentially the same time budget. It skipped 1,445,744 quiet moves across its turns.

## Comparison to V29
In the first four start and Italian games with matching colors and the same 700ms budget, V29 scored 1.5/4 against V27; V30 scored 2.5/4. The additional French and Sicilian games bring V30 to 4.5/8. The sample remains too small to prove a stable strength gain.

## Decision
Keep V30 isolated. Do not merge into V26 or main. More games and openings are needed before promotion. Do not add further pruning conditions until they are tested separately.
