# V27 vs V29-LMP — full games at 700ms per move

Four full games. Ponder disabled. A fresh search engine was created for every real move. No artificial ply cap. Game records are UCI move lists, one move per ply.

## Game 1 — Start position; V29-LMP White; V27 wins by checkmate
- Result: V27 win
- Plies: 110
- Final FEN: `6r1/1p1k4/3pn2q/p7/8/7K/8/8 w - - 8 56`
- V27: 55 moves, 818,382 nodes, depth sum 235, 37,371ms
- V29-LMP: 55 moves, 581,845 nodes, depth sum 274, 37,072ms
- UCI:
`b1c3 b8c6 d2d4 g8f6 d4d5 c6e5 f2f4 e5c4 b2b3 c4d6 g1f3 c7c6 a2a3 e7e6 d5e6 f7e6 h2h4 a7a5 f3d4 c6c5 d4b5 d6f5 b5c7 d8c7 e2e4 f5d4 e4e5 f6d5 c3d5 e6d5 c2c3 d4e6 c1e3 d5d4 c3d4 c5d4 a1c1 c7b6 e3d2 f8a3 c1a1 a3b4 f4f5 e6c5 a1b1 b4d2 d1d2 c5b3 d2d3 b6b4 e1f2 b3c5 d3d1 c5e4 f2g1 b4c5 d1h5 e8d8 b1b5 c5c6 h5d1 e4c3 d1g4 c3b5 g4e2 b5c3 e2d3 c6e4 d3e4 c3e4 f1d3 e4c5 d3c4 h8e8 f5f6 g7f6 e5f6 e8e1 g1h2 e1h1 h2h1 h7h5 h1h2 d7d6 g2g3 c8e6 c4e6 c5e6 g3g4 d4d3 g4h5 d3d2 h5h6 d2d1q h6h7 d1h5 h2g3 h5h7 g3g4 h7g6 g4f3 g6f6 f3g4 d8d7 h4h5 f6f4 g4h3 a8g8 h5h6 f4h6`

## Game 2 — Start position; V29-LMP Black; draw by threefold repetition
- Result: Draw
- Plies: 97
- Final FEN: `r7/P3P3/1k4p1/2p2p1p/1p5P/2qn2P1/8/R4QK1 b - - 8 49`
- V27: 49 moves, 679,168 nodes, depth sum 176, 34,666ms
- V29-LMP: 48 moves, 538,015 nodes, depth sum 218, 33,953ms
- UCI:
`b1c3 g8f6 g1f3 b8c6 d2d4 d7d5 a2a4 h7h5 f3e5 a7a5 f2f4 g7g6 h2h4 e7e6 e2e3 f8d6 f1d3 c8d7 e5d7 e8d7 b2b3 d6b4 c1d2 f6g4 d1e2 b4e7 g2g3 f7f5 c3b5 b7b6 c2c3 g4f6 c3c4 d5c4 b3c4 c6b4 d2b4 a5b4 e3e4 c7c6 e4e5 f6g4 b5d6 e7d6 e5d6 c6c5 d4c5 b6c5 a1d1 a8a6 e2d2 d8a8 e1g1 a6d6 d3e4 a8b8 e4d3 b8a7 d2b2 h8g8 d3c2 d6d1 f1d1 d7c6 c2d3 a7a6 b2g2 c6c7 d1a1 a6d6 g2f1 d6d4 g1h1 g4f2 h1h2 f2d3 h2g1 g4d3 a4a5 d4c4 a5a6 e6e5 a6a7 g8a8 f4e5 c4c2 h2g1 c7b6 e5e6 c2c3 e6e7 b6b7 f1g2 b7b6 g2f1 b6b7 f1g2 b7b6 g2f1`

## Game 3 — Italian position; V29-LMP White; V29 wins by checkmate
- Result: V29-LMP win
- Plies: 129
- Final FEN: `k7/8/R2K4/8/8/1R6/8/8 b - - 4 68`
- V27: 64 moves, 924,867 nodes, depth sum 310, 43,239ms
- V29-LMP: 65 moves, 705,785 nodes, depth sum 342, 44,234ms
- UCI:
`b1c3 g8e7 d2d4 e5d4 c3b5 f7f5 c1f4 d7d6 e4f5 c8f5 a2a4 h8f8 g2g3 f5e4 c2c3 g7g5 d1e2 e4f3 e2f3 g5f4 f3h5 e8d7 b5d4 c6d4 c3d4 f4g3 h2g3 f8h8 h5f7 c7c5 c4e6 d7c7 d4d5 h7h6 f2f4 a7a5 f4f5 d8e8 g3g4 e8f7 e6f7 a8f8 f7e6 h6h5 f5f6 f8f6 g4g5 f6g6 h1g1 b7b6 b2b4 a5b4 a4a5 b6a5 a1a5 e7c6 e6f7 g6g7 d5c6 c7b6 a5a4 g7f7 g5g6 f7g7 c6c7 h5h4 e1e2 g7c7 e2e3 b6b5 a4a2 h8e8 e3f4 d6d5 a2d2 d5d4 d2h2 e8h8 f4g5 c7g7 g5f6 g7g8 g6g7 h8h7 f6f7 g8h8 g1h1 h8d8 f7g6 h7g7 g6g7 d8d7 g7f6 b5c6 h2h4 c6d6 h4h5 d4d3 h1e1 d6c6 e1e5 d7d6 f6e7 d6d7 e7e8 d3d2 e5c5 c6b6 c5b5 b6c6 h5c5 c6d6 c5d5 d6c6 b5c5 c6b6 e8d7 d2d1q c5c6 b6b7 d5d1 b4b3 d1b1 b7b8 b1b3 b8a7 d7d6 a7a8 c6a6`

## Game 4 — Italian position; V29-LMP Black; V27 wins by checkmate
- Result: V27 win
- Plies: 105
- Final FEN: `8/8/8/k7/7P/Q7/1R3K2/8 b - - 2 56`
- V27: 53 moves, 814,490 nodes, depth sum 250, 35,535ms
- V29-LMP: 52 moves, 560,392 nodes, depth sum 281, 34,973ms
- UCI:
`d2d4 e5d4 f3d4 g8f6 b1c3 a7a5 a2a4 h7h5 f2f4 d8e7 d4f5 e7b4 f5g7 e8f8 e4e5 f8g7 e5f6 g7f6 c4d5 d7d6 h2h4 c8g4 d1d2 c6d4 c3e4 f6f5 c2c3 d4b3 c3b4 b3d2 c1d2 h8e8 d5b7 a8b8 b7c6 a5b4 a1c1 e8e4 c6e4 f5e4 c1c7 e4d3 c7e7 f7f5 b2b3 d6d5 e7e3 d3c2 g2g3 d5d4 e3e5 c2b3 a4a5 d4d3 d2e3 b8f8 e1d2 f8d8 a5a6 b3b2 h1h2 b2b3 a6a7 g4e2 e5f5 d8c8 f5a5 c8a8 h2e2 d3e2 d2e2 b3c3 a5c5 c3b3 c5h5 b3c3 h5c5 c3b3 c5c6 b3a4 g3g4 b4b3 f4f5 a4a5 g4g5 b3b2 c6b6 a8a7 g5g6 a7a8 b6b2 a8h8 g6g7 h8g8 f5f6 a5a4 f6f7 g8g7 f7f8q g7g2 e3f2 g2f2 e2f2 a4a5 f8a3`

## Combined score and efficiency
- V27: 2 wins, 1 draw, 1 loss = 2.5/4.
- V29-LMP: 1 win, 1 draw, 2 losses = 1.5/4.
- V27 total: 3,236,907 nodes / 221 moves = 14,647 nodes per move; average depth 4.39; average time 682ms.
- V29 total: 2,386,037 nodes / 220 moves = 10,846 nodes per move; average depth 5.07; average time 683ms.
- LMP reduced nodes per move by about 26% but did not win the match.

Decision: retain as an isolated experiment. Do not promote to V26 or main.
