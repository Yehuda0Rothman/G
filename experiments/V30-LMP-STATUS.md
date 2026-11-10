# V30 guarded LMP — experiment status

## Branch and scope
- Branch: `chess-v30-lmp-guards-2026-11-10`
- Based on the V29 experiment. V29, V26 and main were not modified.
- Search code: `experiments/v27-x88-search.js`
- Tests: `tests/v30-lmp-guards.cjs`
- Experimental X88 engine only; no standalone HTML or Ponder integration.

## What changed from V29
Two small guards were added:
1. LMP only runs in a narrow-window (non-PV) node.
2. LMP only runs while previously searched moves have failed to improve the node's original alpha.
3. It does not prune once the current best score indicates a near-mate loss.

Other V29 rules remain: only quiet moves, depth 1–3, move index `depth * depth + 5` or later, not the TT move, not while in check, and not if the move gives check.

The new conditions use existing search variables; no new evaluation tables or dependencies were added.

## Correctness checks
- Start-position Perft depths 1–4: 20, 400, 8,902, 197,281.
- Kiwipete depths 1–3: 48, 2,039, 97,862.
- Endgame depths 1–3: 14, 191, 2,812.
- Search returned a legal move and restored FEN and hash exactly.
- Test file is committed and was executed in the direct JavaScript runtime. Node.js CLI and GitHub Actions were not run.

## Fixed-depth 5 comparison

| Position | V27 move / nodes | V29 move / nodes | V30 move / nodes |
|---|---|---|---|
| Start | b1c3 / 10,551 | b1c3 / 5,893 | b1c3 / 4,372 |
| Italian | d2d4 / 28,816 | b1c3 / 11,140 | b2b4 / 15,150 |
| Kiwipete | d5e6 / 187,411 | e2a6 / 61,808 | e2a6 / 90,783 |
| Sicilian | b1c3 / 18,927 | g1e2 / 7,492 | b1c3 / 8,638 |
| Game 1 key position (ply 13) | e2f4 / 22,409 | a2a4 / 11,097 | e2f4 / 16,574 |
| Game 4 endgame (ply 86) | a5a4 / 17,082 | b3b2 / 9,585 | a5b5 / 5,300 |

At the key opening position, V30 returned to the V27 choice instead of V29's a2a4. In the Sicilian and starting position, V30 also matched V27's move while searching fewer nodes. The Italian and Kiwipete results still differ; no claim of universal move agreement is made.

## Full head-to-head vs V27
Four games at 700ms per move, Ponder disabled, fresh engine every turn, and no artificial ply cap. The two starting positions were the standard start and the Italian opening; colors were swapped in both.

| Game | V30 color | Result | End |
|---|---|---|---|
| Start 1 | White | V30 win | Checkmate, 141 plies |
| Start 2 | Black | Draw | Threefold repetition, 49 plies |
| Italian 1 | White | Draw | Threefold repetition, 63 plies |
| Italian 2 | Black | Draw | Threefold repetition, 51 plies |

Score: V30 2.5/4; V27 1.5/4.

### Aggregate search metrics
| Metric | V27 | V30 |
|---|---:|---:|
| Turns | 152 | 152 |
| Nodes | 2,753,047 | 2,169,396 |
| Nodes per turn | 18,112 | 14,272 |
| Average depth | 5.22 | 5.57 |
| Average time | 693ms | 696ms |

V30 searched 21.2% fewer nodes per turn and reached a higher average completed depth at essentially the same time budget. It pruned 792,366 moves across its own turns.

## Comparison to V29
On the same four openings/color assignments at 700ms, unguarded V29 scored 1.5/4 against V27, while guarded V30 scored 2.5/4. This is encouraging, but four games per version are far too few to prove a strength gain.

## Decision
Keep V30 isolated. Do not merge into V26 or main. Next validation should add more openings and games, then inspect any V30 losses or tactical oversights. Do not add more pruning conditions until they are measured separately.
