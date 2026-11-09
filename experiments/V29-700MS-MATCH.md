# V27 vs V29-LMP — full games at 700ms per move

All four records below were replayed from the relevant starting FEN. Every UCI move was legal, and the final FEN matched exactly.

## Game 1 — Start position; V29-LMP White; V27 wins by checkmate
- Result: V27 win by checkmate
- Plies: 96
- Final FEN: `8/2k5/8/5R2/P2p1P2/8/3K4/2rq4 w - - 2 49`
- V27: 48 moves, 669,991 nodes, depth sum 178, 32,136ms
- V29-LMP: 48 moves, 538,232 nodes, depth sum 212, 32,399ms
- UCI:
`b1c3 b8c6 d2d4 g8f6 e2e4 d7d5 f2f3 c8e6 g1e2 a7a5 e4e5 f6d7 a2a4 h7h5 e2f4 c6b4 g2g4 c7c5 c1e3 g7g6 h2h4 b7b6 b2b3 a8b8 f1b5 b8b7 d4c5 b6c5 g4h5 d5d4 f4e6 f7e6 e3f4 d4c3 h5g6 b4d5 b5c6 b7b4 f4g3 f8h6 h4h5 d8c7 c6d5 h6d2 e1e2 e6d5 d1f1 d7e5 g3f4 d2f4 a1d1 e7e6 f1e1 d5d4 e2f2 f4g3 f2g3 e5d3 g3g2 d3e1 d1e1 b4b6 h5h6 e6e5 g6g7 h8g8 g2f2 e8d8 h6h7 c7g7 h7g8n g7g8 e1e5 g8f8 h1h5 b6c6 h5f5 f8h6 e5d5 d8c7 d5c5 h6h2 f2f1 h2c2 c5a5 c2b3 f3f4 c3c2 a5c5 c2c1q c5c1 b3f3 f1e1 c6c1 e1d2 f3d1`

## Game 2 — Start position; V29-LMP Black; draw by threefold repetition
- Result: Draw by threefold repetition
- Plies: 97
- Final FEN: `r7/P3P3/1k4p1/2p2p1p/1p5P/2qn2P1/8/R4QK1 b - - 8 49`
- V27: 49 moves, 686,336 nodes, depth sum 176, 34,680ms
- V29-LMP: 48 moves, 546,975 nodes, depth sum 219, 34,004ms
- UCI:
`b1c3 g8f6 g1f3 b8c6 d2d4 d7d5 a2a4 h7h5 f3e5 a7a5 f2f4 g7g6 h2h4 e7e6 e2e3 f8d6 f1d3 c8d7 e5d7 e8d7 b2b3 d6b4 c1d2 f6g4 d1e2 b4e7 g2g3 f7f5 c3b5 b7b6 c2c3 g4f6 c3c4 d5c4 b3c4 c6b4 d2b4 a5b4 e3e4 c7c6 e4e5 f6g4 b5d6 e7d6 e5d6 c6c5 d4c5 b6c5 a1d1 a8a6 e2d2 d8a8 e1g1 a6d6 d3e4 a8b8 e4d3 b8a7 d2b2 h8g8 d3c2 d6d1 f1d1 d7c6 c2d3 a7a6 b2g2 c6c7 d1a1 a6d6 g2f1 d6d4 g1h1 g4f2 h1h2 f2d3 a4a5 d4c4 a5a6 e6e5 a6a7 g8a8 f4e5 c4c2 h2g1 c7b6 e5e6 c2c3 e6e7 b6b7 f1g2 b7b6 g2f1 b6b7 f1g2 b7b6 g2f1`

## Game 3 — Italian position; V29-LMP White; V29 wins by checkmate
- Result: V29-LMP win by checkmate
- Plies: 129
- Final FEN: `k7/8/R2K4/8/8/1R6/8/8 b - - 4 68`
- V27: 64 moves, 924,867 nodes, depth sum 310, 43,239ms
- V29-LMP: 65 moves, 705,785 nodes, depth sum 342, 44,234ms
- UCI:
`b1c3 g8e7 d2d4 e5d4 c3b5 f7f5 c1f4 d7d6 e4f5 c8f5 a2a4 h8f8 g2g3 f5e4 c2c3 g7g5 d1e2 e4f3 e2f3 g5f4 f3h5 e8d7 b5d4 c6d4 c3d4 f4g3 h2g3 f8h8 h5f7 c7c5 c4e6 d7c7 d4d5 h7h6 f2f4 a7a5 f4f5 d8e8 g3g4 e8f7 e6f7 a8f8 f7e6 h6h5 f5f6 f8f6 g4g5 f6g6 h1g1 b7b6 b2b4 a5b4 a4a5 b6a5 a1a5 e7c6 e6f7 g6g7 d5c6 c7b6 a5a4 g7f7 g5g6 f7g7 c6c7 h5h4 e1e2 g7c7 e2e3 b6b5 a4a2 h8e8 e3f4 d6d5 a2d2 d5d4 d2h2 e8h8 f4g5 c7g7 g5f6 g7g8 g6g7 h8h7 f6f7 g8h8 g1h1 h8d8 f7g6 h7g7 g6g7 d8d7 g7f6 b5c6 h2h4 c6d6 h4h5 d4d3 h1e1 d6c6 e1e5 d7d6 f6e7 d6d7 e7e8 d3d2 e5c5 c6b6 c5b5 b6c6 h5c5 c6d6 c5d5 d6c6 b5c5 c6b6 e8d7 d2d1q c5c6 b6b7 d5d1 b4b3 d1b1 b7b8 b1b3 b8a7 d7d6 a7a8 c6a6`

## Game 4 — Italian position; V29-LMP Black; V27 wins by checkmate
- Result: V27 win by checkmate
- Plies: 105
- Final FEN: `8/8/8/k7/7P/Q7/1R3K2/8 b - - 2 56`
- V27: 53 moves, 814,490 nodes, depth sum 250, 35,535ms
- V29-LMP: 52 moves, 560,392 nodes, depth sum 281, 34,973ms
- UCI:
`d2d4 e5d4 f3d4 g8f6 b1c3 a7a5 a2a4 h7h5 f2f4 d8e7 d4f5 e7b4 f5g7 e8f8 e4e5 f8g7 e5f6 g7f6 c4d5 d7d6 h2h4 c8g4 d1d2 c6d4 c3e4 f6f5 c2c3 d4b3 c3b4 b3d2 c1d2 h8e8 d5b7 a8b8 b7c6 a5b4 a1c1 e8e4 c6e4 f5e4 c1c7 e4d3 c7e7 f7f5 b2b3 d6d5 e7e3 d3c2 g2g3 d5d4 e3e5 c2b3 a4a5 d4d3 d2e3 b8f8 e1d2 f8d8 a5a6 b3b2 h1h2 b2b3 a6a7 g4e2 e5f5 d8c8 f5a5 c8a8 h2e2 d3e2 d2e2 b3c3 a5c5 c3b3 c5h5 b3c3 h5c5 c3b3 c5c6 b3a4 g3g4 b4b3 f4f5 a4a5 g4g5 b3b2 c6b6 a8a7 g5g6 a7a8 b6b2 a8h8 g6g7 h8g8 f5f6 a5a4 f6f7 g8g7 f7f8q g7g2 e3f2 g2f2 e2f2 a4a5 f8a3`

## Combined score and efficiency
- V27: 2 wins, 1 draw, 1 loss = 2.5/4.
- V29-LMP: 1 win, 1 draw, 2 losses = 1.5/4.
- V27: 3,095,684 nodes / 214 moves = 14,466 nodes per move; average depth 4.27; average time 680ms.
- V29: 2,351,384 nodes / 213 moves = 11,039 nodes per move; average depth 4.95; average time 684ms.
- LMP reduced nodes per move by 23.7%, but it did not win the match.

Decision: retain as an isolated experiment. Do not promote to V26 or main.
