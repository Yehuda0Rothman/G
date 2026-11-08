# V27 X88 rewrite — experimental status

This branch is an isolated prototype. It does not replace the playable V25/V26 HTML yet.

## Current structure

- `experiments/v27-x88.js`: 0x88 board stored in one 128-cell `Uint8Array`; numeric move encoding; legal move generation; castling, en-passant, promotions, make/unmake, null moves, and incremental Zobrist hashing.
- `experiments/v27-x88-search.js`: iterative deepening, negamax alpha-beta, PVS, typed-array transposition table, move ordering, killer/history scores, LMR, guarded null-move pruning, and quiescence with conservative delta pruning.
- `tests/v27-x88-perft.cjs`: perft and special-move checks.
- `tests/v27-x88-search.cjs`: search, checkmate/stalemate, and board-restoration checks.

## Validation completed in the in-chat JavaScript runtime

Perft matched all reference counts through depth 4 in three positions:

| Position | Depth 1 | Depth 2 | Depth 3 | Depth 4 |
|---|---:|---:|---:|---:|
| Initial position | 20 | 400 | 8,902 | 197,281 |
| Kiwipete | 48 | 2,039 | 97,862 | 4,085,603 |
| Endgame | 14 | 191 | 2,812 | 43,238 |

Also checked:
- Four promotion choices, including quiet promotions in tactical generation.
- Legal en-passant and rejection of en-passant that exposes the king.
- Castling through an attacked square is rejected.
- 82 make/unmake sequences restore board, FEN, and hash.
- Null-move make/unmake restores FEN and hash.
- Search returns a legal move and restores the root position.
- Checkmate and stalemate are distinguished.

The committed Node test files were syntax-checked and their cases were also exercised directly in the JavaScript runtime. A full Node CLI / GitHub Actions run has not been completed.

## Early search comparison against V26

Same 700 ms nominal move budget, Ponder disabled:

| Position | V27 depth / nodes / move | V26 depth / nodes / move |
|---|---|---|
| Start | 5 / 13,056 / b1c3 | 5 / 14,592 / b1c3 |
| Italian | 3 / 11,264 / b1c3 | 4 / 11,520 / b1c3 |
| Kiwipete | 2 / 12,544 / e2a6 | 2 / 7,822 / e2a6 |
| Sicilian | 4 / 12,800 / b1c3 | 4 / 13,312 / b1c3 |

Four short games (40 ms per move, 50-ply cap, alternating colors, no Ponder) all completed the 50-ply test window with legal moves. None was decided, so this is not a strength result.

## Not ready for promotion

The X88 generator is validated on the tested positions, but the search/evaluation still needs stronger tactical coverage and longer match testing. The standalone prototype is not integrated into the HTML UI or Ponder worker. Do not merge this branch into `main`, and do not replace V25/V26 until it demonstrates a repeatable playing-strength improvement.
