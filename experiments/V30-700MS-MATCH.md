# V30 guarded LMP vs V27 — eight full games at 700ms per move

All eight UCI records were replayed from their starting FEN. Every move was legal and every final FEN matched exactly. Ponder was disabled; each turn used a fresh engine; no artificial ply cap was used.

## Game 1 — Start; V30 White; V30 wins by mate
- Result: V30 win by checkmate
- Plies: 141
- Final FEN: `8/8/8/k2K4/8/Q7/1Q6/8 b - - 2 71`
- V27: 70 moves, 1,333,527 nodes, depth sum 424, 47,556ms
- V30: 71 moves, 1,087,847 nodes, depth sum 440, 48,533ms, 360,679 LMP skips
- UCI:
`b1c3 b8c6 g1f3 g8f6 e2e4 d7d5 e4d5 f6d5 c3d5 d8d5 d2d4 a7a5 c2c4 d5e6 c1e3 e6d7 d4d5 c6d8 f3e5 d7d6 f2f4 d6b4 d1d2 f7f6 d2b4 a5b4 e5d3 e7e6 h2h4 e6d5 c4d5 c7c6 d5c6 b7c6 e3d2 d8e6 g2g3 e6d4 f1g2 a8b8 a1c1 c8f5 d2e3 c6c5 d3c5 f8c5 c1c5 d4c2 e1d2 c2e3 d2e3 g7g6 a2a4 f5d7 g2c6 h7h5 b2b3 f6f5 a4a5 b8c8 c5e5 e8d8 c6d5 c8c3 e3f2 d7c6 d5c6 c3c6 h1d1 d8c7 e5b5 c6a6 b5b4 a6a5 b4c4 c7b8 d1d3 a5a2 f2e3 a2g2 e3f3 g2b2 b3b4 b8b7 f3e3 b7b6 d3d4 b2b3 d4d3 b6b5 d3b3 b5c4 b3b1 h8e8 e3f3 e8e6 b4b5 e6b6 f3e3 b6b5 b1b5 c4b5 e3d4 b5c6 d4e5 c6c5 e5f6 c5d5 f6g6 d5e4 g6h5 e4f3 h5g5 f3g3 h4h5 g3f3 g5f5 f3e3 f5e5 e3d3 h5h6 d3c4 h6h7 c4c5 f4f5 c5c4 f5f6 c4c5 f6f7 c5c4 e5e4 c4b5 e4d5 b5b6 h7h8q b6b5 h8b2 b5a4 f7f8q a4a5 f8a3`

## Game 2 — Start; V30 Black; draw
- Result: Draw by threefold repetition
- Plies: 49
- Final FEN: `r5r1/1p3k2/2nRb1p1/p1B1pp1p/P1P1pP1P/1P2P1P1/4B3/4K2R b K - 9 25`
- V27: 25 moves, 420,864 nodes, depth sum 108, 17,617ms
- V30: 24 moves, 321,280 nodes, depth sum 119, 16,918ms, 132,437 LMP skips
- UCI:
`b1c3 b8c6 g1f3 g8f6 d2d4 d7d5 a2a4 a7a5 f3e5 h7h5 f2f4 f6e4 c3e4 d5e4 c1e3 f7f6 e5g6 h8g8 g6f8 e8f8 d4d5 c6b4 c2c4 c7c6 d5c6 d8d1 a1d1 b4c6 h2h4 e7e5 e3c5 f8e8 e2e3 c8e6 b2b3 g7g6 d1d6 e8f7 g2g3 f6f5 f1e2 a8b8 e2d1 b8a8 d1e2 a8b8 e2d1 b8a8 d1e2`

## Game 3 — Italian; V30 White; draw
- Result: Draw by threefold repetition
- Plies: 63
- Final FEN: `6r1/2p1k3/1p1p2p1/1P1Pp2p/r1P1N2P/3KP1P1/8/3R2R1 b - - 16 35`
- V27: 31 moves, 572,928 nodes, depth sum 150, 21,836ms
- V30: 32 moves, 455,424 nodes, depth sum 163, 22,624ms, 173,947 LMP skips
- UCI:
`b2b4 g8f6 b1c3 a7a6 a2a4 d7d6 a1b1 c8e6 d2d3 e6c4 d3c4 h7h5 h2h4 b7b6 c1e3 g7g6 g2g3 f6g4 d1d5 c6e7 d5b7 g4e3 f2e3 f7f5 b1d1 d8c8 b7c8 a8c8 b4b5 a6b5 a4b5 c8b8 f3g5 b8c8 c3d5 h8h6 h1f1 e7d5 c4d5 f5e4 c2c4 e8e7 g5f7 h6h7 f7g5 h7h8 g5e4 c8a8 e1d2 a8a3 d2e2 h8g8 f1g1 a3a4 e2d3 a4a3 d3d2 a3a4 d2d3 a4a3 d3d2 a3a4 d2d3`

## Game 4 — Italian; V30 Black; draw
- Result: Draw by threefold repetition
- Plies: 51
- Final FEN: `2k3r1/8/1p4p1/p1pb1p1p/Pn5P/4BNP1/2PRKP2/7R b - - 17 29`
- V27: 26 moves, 420,096 nodes, depth sum 110, 18,363ms
- V30: 25 moves, 296,397 nodes, depth sum 124, 17,659ms, 120,492 LMP skips
- UCI:
`d2d4 e5d4 f3d4 g8e7 b1c3 c6e5 b2b3 c7c5 d4f3 e5c4 b3c4 h7h5 a2a4 f7f5 h2h4 a7a5 c1f4 b7b6 g2g3 g7g6 e4e5 c8a6 c3b5 a8b8 e5e6 a6b5 f4b8 b5c4 b8e5 h8g8 e6d7 d8d7 d1d7 e8d7 e5f4 e7c6 a1d1 d7c8 f4e3 c6b4 d1d2 c4d5 e1e2 d5c4 e2d1 c4d5 d1e2 d5c4 e2d1 c4d5 d1e2`

## Game 5 — French; V30 White; V27 wins by mate
- Result: V27 win by checkmate
- Plies: 104
- Final FEN: `8/8/4k3/p4np1/1pp5/8/2Kr4/4q3 w - - 2 54`
- V27: 52 moves, 1,085,043 nodes, depth sum 254, 35,284ms
- V30: 52 moves, 705,336 nodes, depth sum 295, 35,026ms, 292,144 LMP skips
- UCI:
`b1c3 b8c6 g1f3 f7f5 h2h4 f5e4 c3e4 d7d5 e4c3 d5d4 c3e4 g8f6 d2d3 f6e4 d3e4 f8b4 c1d2 b4d2 e1d2 a7a5 a2a4 h7h5 c2c4 e6e5 f1d3 b7b6 b2b3 g7g6 g2g3 c8g4 d2c1 e8g8 d3e2 d4d3 d1d3 d8d3 e2d3 f8f3 d3e2 f3b3 e2g4 h5g4 c1d2 a8d8 d2c2 d8d3 c2c1 g8f7 f2f4 g4f3 h1d1 b3c3 c1b2 d3d1 a1d1 c3c4 d1d7 f7e6 d7d3 c6d4 b2a3 f3f2 d3d1 d4c2 a3b3 c2e3 d1a1 c4e4 b3c3 f2f1q a1f1 e3f1 g3g4 e4g4 c3d3 g4a4 d3e2 f1g3 e2f3 g3f5 f3e2 c7c5 e2d2 b6b5 d2d3 a4h4 d3c3 c5c4 c3c2 g6g5 c2b2 e5e4 b2c3 e4e3 c3c2 h4d4 c2c3 e3e2 c3c2 b5b4 c2c1 e2e1q c1c2 d4d2`

## Game 6 — French; V30 Black; draw
- Result: Draw by threefold repetition
- Plies: 69
- Final FEN: `8/4k3/4R1p1/4PpNp/r4P1P/3K2P1/8/2r5 b - - 9 36`
- V27: 35 moves, 592,128 nodes, depth sum 166, 24,687ms
- V30: 34 moves, 437,983 nodes, depth sum 186, 23,990ms, 170,155 LMP skips
- UCI:
`b1c3 b8c6 g1f3 g8e7 a2a4 a7a5 d2d4 d7d5 h2h4 h7h5 c1f4 d5e4 c3e4 f7f5 e4g5 e7d5 f4d2 f8d6 c2c4 g7g6 c4d5 e6d5 f1d3 c6b4 d1e2 d8e7 e2e7 e8e7 f3e5 d6e5 d2b4 a5b4 d4e5 b7b6 f2f4 c7c5 b2b3 c8a6 e1d2 c5c4 b3c4 d5c4 d3e2 c4c3 d2e3 a6e2 e3e2 b4b3 e2d3 h8c8 g2g3 b3b2 a1a2 c3c2 a2b2 c2c1q h1c1 c8c1 b2b6 a8a4 b6e6 e7d7 e6d6 d7e7 d6e6 e7d7 e6d6 d7e7 d6e6`

## Game 7 — Sicilian; V30 White; draw
- Result: Draw by threefold repetition
- Plies: 73
- Final FEN: `r1k5/8/6p1/2Q2p1p/4p1qP/6P1/8/4K2R b K - 11 38`
- V27: 36 moves, 550,400 nodes, depth sum 160, 25,430ms
- V30: 37 moves, 470,784 nodes, depth sum 166, 26,184ms, 122,346 LMP skips
- UCI:
`b1c3 b8c6 g1f3 g8f6 d2d4 d7d6 a2a3 e7e5 d4d5 c6d4 b2b4 b7b6 h2h4 a7a5 f3d4 c5d4 f1b5 c8d7 b5d7 d8d7 c3e2 a5b4 f2f3 h7h5 c1b2 b4a3 b2a3 b6b5 c2c3 d4c3 e2c3 f8e7 g2g3 g7g6 f3f4 d7g4 d1d3 b5b4 f4e5 d6e5 d5d6 b4a3 d6e7 e8e7 c3d5 f6d5 e4d5 e5e4 d3c3 e7d6 c3c6 d6e5 c6c3 e5d5 c3b3 d5c6 b3c3 c6d7 a1a3 f7f5 a3a8 h8a8 c3d4 d7c8 d4c5 c8b8 c5b6 b8c8 b6c5 c8b8 c5b6 b8c8 b6c5`

## Game 8 — Sicilian; V30 Black; V30 wins by mate
- Result: V30 win by checkmate
- Plies: 46
- Final FEN: `r3k3/p2p1p2/2p5/4P3/P7/3P2P1/7r/2q1KB1n w q - 0 25`
- V27: 23 moves, 305,711 nodes, depth sum 96, 14,808ms
- V30: 23 moves, 228,357 nodes, depth sum 98, 14,339ms, 73,544 LMP skips
- UCI:
`b1c3 b8c6 g1f3 g8f6 d2d4 c5d4 f3d4 e7e5 d4c6 b7c6 f2f4 f8b4 f4e5 f6e4 d1g4 d8a5 g4g7 b4c3 b2c3 a5c3 e1d1 h8f8 g7h7 e4f2 d1e2 f2h1 a1b1 c8a6 h7d3 a6d3 c2d3 c3c2 c1d2 c2b1 a2a4 b1b2 g2g3 f8h8 e2d1 h8h2 d2f4 b2b3 d1e1 b3b1 f4c1 b1c1`

## Combined totals
- V27: 298 moves, 5,280,697 nodes, average depth 4.93, average 690ms per turn.
- V30: 298 moves, 4,003,408 nodes, average depth 5.34, average 689ms per turn.
- Result: V30 4.5/8 (2 wins, 5 draws, 1 loss); V27 3.5/8 (1 win, 5 draws, 2 losses).
- Node reduction per move: 24.2%.

Every full record was validated against the legal move generator and its exact final FEN.
