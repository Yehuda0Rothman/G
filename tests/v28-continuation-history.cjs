"use strict";

const assert = require("node:assert/strict");
const { ChessPositionX88 } = require("../experiments/v27-x88.js");
const { ChessSearchEngineX88 } = require("../experiments/v27-x88-search.js");

function testContinuationHistoryIndex() {
  const position = new ChessPositionX88();
  const engine = new ChessSearchEngineX88(100, 4);
  const move = position.generateLegalMoves().find(candidate =>
    ChessPositionX88.moveToUci(candidate) === "g1f3");
  assert.ok(move >= 0, "g1f3 should be legal");

  const previousTo = 4 * 16 + 4; // e4 in 0x88 coordinates.
  const previous64 = 4 * 8 + 4;
  const target64 = 5 * 8 + 5; // f3.
  const index = (0 * 64 + previous64) * 64 + target64;
  engine.continuationHistory[index] = 321;

  assert.equal(
    engine.moveScore(position, move, -1, 0, previousTo),
    321,
    "The previous move destination must influence quiet-move ordering"
  );

  engine.updateQuietHistory(0, move, 100, 0, previousTo);
  assert.equal(
    engine.continuationHistory[index],
    12000,
    "Continuation history must remain inside its configured score limit"
  );
}

function testSearchAndRestoration() {
  const position = new ChessPositionX88();
  const originalFen = position.toFEN();
  const originalHash = position.hash;
  const engine = new ChessSearchEngineX88(700, 10);
  const result = engine.search(position);

  assert.ok(result.move >= 0, "Search must return a root move");
  assert.ok(position.generateLegalMoves().includes(result.move), "Search move must be legal");
  assert.ok(result.depth >= 1, "At least one complete depth must finish");
  assert.ok(result.nodes > 0, "Search must visit nodes");
  assert.equal(position.toFEN(), originalFen, "Search must restore the root FEN");
  assert.equal(position.hash, originalHash, "Search must restore the root hash");
  assert.equal(engine.continuationHistory.length, 2 * 64 * 64);
  assert.ok(engine.continuationHistory.some(value => value !== 0),
    "Search must update at least one continuation-history entry");
}

function testPerft() {
  const position = new ChessPositionX88();
  assert.equal(position.perft(1), 20);
  assert.equal(position.perft(2), 400);
  assert.equal(position.perft(3), 8902);
  assert.equal(position.perft(4), 197281);
}

testContinuationHistoryIndex();
testSearchAndRestoration();
testPerft();
process.stdout.write("PASS: V28 continuation history, legal search, restoration, and perft.\n");
