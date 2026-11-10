"use strict";

const assert = require("node:assert/strict");
const { ChessPositionX88 } = require("../experiments/v27-x88.js");
const { ChessSearchEngineX88 } = require("../experiments/v27-x88-search.js");

const tests = [
  ["start", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", [20, 400, 8902, 197281]],
  ["kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039, 97862]],
  ["endgame", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812]]
];

for (const [name, fen, expected] of tests) {
  const position = new ChessPositionX88(fen);
  expected.forEach((count, index) => {
    assert.equal(position.perft(index + 1), count, name + " perft " + (index + 1));
  });
}

const position = new ChessPositionX88();
const fen = position.toFEN();
const hash = position.hash;
const engine = new ChessSearchEngineX88(0, 5);
const result = engine.search(position);

assert.ok(position.generateLegalMoves().includes(result.move));
assert.equal(position.toFEN(), fen);
assert.equal(position.hash, hash);
assert.ok(result.lmpPruned > 0);

console.log("V30 guarded LMP tests passed");
