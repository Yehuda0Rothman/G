"use strict";

// בדיקות V29: LMP חייב לשמור על חוקיות המהלכים ועל מצב הלוח.
const assert = require("node:assert/strict");
const { ChessPositionX88 } = require("../experiments/v27-x88.js");
const { ChessSearchEngineX88 } = require("../experiments/v27-x88-search.js");

const positions = [
  {
    name: "עמדת פתיחה",
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    perft: [[1, 20], [2, 400], [3, 8902], [4, 197281]]
  },
  {
    name: "Kiwipete",
    fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    perft: [[1, 48], [2, 2039], [3, 97862]]
  },
  {
    name: "עמדת סיום",
    fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
    perft: [[1, 14], [2, 191], [3, 2812]]
  }
];

for (const test of positions) {
  const position = new ChessPositionX88(test.fen);
  for (const [depth, expected] of test.perft) {
    assert.equal(position.perft(depth), expected, `${test.name}: perft depth ${depth}`);
  }
}

// משווים LMP כבוי ודלוק באותה עמדה ובעומק קבוע.
const startFen = positions[0].fen;
for (const useLMP of [false, true]) {
  const position = new ChessPositionX88(startFen);
  const originalFen = position.toFEN();
  const originalHash = position.hash;
  const engine = new ChessSearchEngineX88(0, 5);
  engine.useLMP = useLMP;
  const result = engine.search(position);

  assert.ok(position.generateLegalMoves().includes(result.move), "המנוע חייב להחזיר מהלך חוקי");
  assert.equal(position.toFEN(), originalFen, "החיפוש חייב להחזיר את הלוח למצב המקורי");
  assert.equal(position.hash, originalHash, "החיפוש חייב לשחזר גם את ה-hash");
  if (useLMP) assert.ok(result.lmpPruned > 0, "LMP צריך לדלג על מהלכים בעמדת הפתיחה");
}

// גם זיהוי מט חייב להישאר תקין.
const mate = new ChessPositionX88("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1");
const mateResult = new ChessSearchEngineX88(0, 5).search(mate);
assert.equal(mateResult.move, -1);
assert.equal(mateResult.score, -30000);

console.log("V29 LMP tests passed");
