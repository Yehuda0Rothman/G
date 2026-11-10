# V30 guarded LMP vs V27 — 700ms match

All recorded UCI moves were replayed from the specified start FEN. Each move was legal and each final FEN matched exactly.

## Game 1 — Start; V30 white; V30 wins by checkmate
- Result: V30-LMP win by checkmate
- Plies: 141
- Final FEN: `8/8/8/k2K4/8/Q7/1Q6/8 b - - 2 71`
- V27: 70 moves, 1,333,527 nodes, depth sum 424, 47,556ms
- V30: 71 moves, 1,087,847 nodes, depth sum 440, 48,533ms, 360,679 LMP skips
- UCI:
`b1c3 b8c6 g1f3 g8f6 e2e4 d7d5 e4d5 f6d5 c3d5 d8d5 d2d4 a7a5 c2c4 d5e6 c1e3 e6d7 d4d5 c6d8 f3e5 d7d6 f2f4 d6b4 d1d2 f7f6 d2b4 a5b4 e5d3 e7e6 h2h4 e6d5 c4d5 c7c6 d5c6 b7c6 e3d2 d8e6 g2g3 e6d4 f1g2 a8b8 a1c1 c8f5 d2e3 c6c5 d3c5 f8c5 c1c5 d4c2 e1d2 c2e3 d2e3 g7g6 a2a4 f5d7 g2c6 h7h5 b2b3 f6f5 a4a5 b8c8 c5e5 e8d8 c6d5 c8c3 e3f2 d7c6 d5c6 c3c6 h1d1 d8c7 e5b5 c6a6 b5b4 a6a5 b4c4 c7b8 d1d3 a5a2 f2e3 a2g2 e3f3 g2b2 b3b4 b8b7 f3e3 b7b6 d3d4 b2b3 d4d3 b6b5 d3b3 b5c4 b3b1 h8e8 e3f3 e8e6 b4b5 e6b6 f3e3 b6b5 b1b5 c4b5 e3d4 b5c6 d4e5 c6c5 e5f6 c5d5 f6g6 d5e4 g6h5 e4f3 h5g5 f3g3 h4h5 g3f3 g5f5 f3e3 f5e5 e3d3 h5h6 d3c4 h6h7 c4c5 f4f5 c5c4 f5f6 c4c5 f6f7 c5c4 e5e4 c4b5 e4d5 b5b6 h7h8q b6b5 h8b2 b5a4 f7f8q a4a5 f8a3`

## Game 2 — Start; V30 black; draw by threefold repetition
- Result: Draw by threefold repetition
- Plies: 49
- Final FEN: `r5r1/1p3k2/2nRb1p1/p1B1pp1p/P1P1pP1P/1P2P1P1/4B3/4K2R b K - 9 25`
- V27: 25 moves, 426,496 nodes, depth sum 109, 17,619ms
- V30: 24 moves, 329,728 nodes, depth sum 119, 16,972ms, 137,248 LMP skips
- UCI:
`b1c3 b8c6 g1f3 g8f6 d2d4 d7d5 a2a4 a7a5 f3e5 h7h5 f2f4 f6e4 c3e4 d5e4 c1e3 f7f6 e5g6 h8g8 g6f8 e8f8 d4d5 c6b4 c2c4 c7c6 d5c6 d8d1 a1d1 b4c6 h2h4 e7e5 e3c5 f8e8 e2e3 c8e6 b2b3 g7g6 d1d6 e8f7 g2g3 f6f5 f1e2 a8b8 e2d1 b8a8 d1e2 a8b8 e2d1 b8a8 d1e2`

## Game 3 — Italian; V30 white; draw by threefold repetition
- Result: Draw by threefold repetition
- Plies: 63
- Final FEN: `6r1/2p1k3/1p1p2p1/1P1Pp2p/r1P1N2P/3KP1P1/8/3R2R1 b - - 16 35`
- V27: 31 moves, 572,928 nodes, depth sum 150, 21,836ms
- V30: 32 moves, 455,424 nodes, depth sum 163, 22,624ms, 173,947 LMP skips
- UCI:
`b2b4 g8f6 b1c3 a7a6 a2a4 d7d6 a1b1 c8e6 d2d3 e6c4 d3c4 h7h5 h2h4 b7b6 c1e3 g7g6 g2g3 f6g4 d1d5 c6e7 d5b7 g4e3 f2e3 f7f5 b1d1 d8c8 b7c8 a8c8 b4b5 a6b5 a4b5 c8b8 f3g5 b8c8 c3d5 h8h6 h1f1 e7d5 c4d5 f5e4 c2c4 e8e7 g5f7 h6h7 f7g5 h7h8 g5e4 c8a8 e1d2 a8a3 d2e2 h8g8 f1g1 a3a4 e2d3 a4a3 d3d2 a3a4 d2d3 a4a3 d3d2 a3a4 d2d3`

## Game 4 — Italian; V30 black; draw by threefold repetition
- Result: Draw by threefold repetition
- Plies: 51
- Final FEN: `2k3r1/8/1p4p1/p1pb1p1p/Pn5P/4BNP1/2PRKP2/7R b - - 17 29`
- V27: 26 moves, 420,096 nodes, depth sum 110, 18,363ms
- V30: 25 moves, 296,397 nodes, depth sum 124, 17,659ms, 120,492 LMP skips
- UCI:
`d2d4 e5d4 f3d4 g8e7 b1c3 c6e5 b2b3 c7c5 d4f3 e5c4 b3c4 h7h5 a2a4 f7f5 h2h4 a7a5 c1f4 b7b6 g2g3 g7g6 e4e5 c8a6 c3b5 a8b8 e5e6 a6b5 f4b8 b5c4 b8e5 h8g8 e6d7 d8d7 d1d7 e8d7 e5f4 e7c6 a1d1 d7c8 f4e3 c6b4 d1d2 c4d5 e1e2 d5c4 e2d1 c4d5 d1e2 d5c4 e2d1 c4d5 d1e2`

## Combined totals
- V27: 152 moves, 2,753,047 nodes, average depth 5.22, average 693ms per move.
- V30: 152 moves, 2,169,396 nodes, average depth 5.57, average 696ms per move.
- Final score: V30 2.5/4, V27 1.5/4.
- Node reduction per move: 21.2%.

Every full game record was validated against the legal move generator and final FEN.
