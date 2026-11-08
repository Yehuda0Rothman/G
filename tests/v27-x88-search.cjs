"use strict";

const assert = require("node:assert/strict");
const { ChessPositionX88 } = require("../experiments/v27-x88.js");
const { ChessSearchEngineX88, MATE } = require("../experiments/v27-x88-search.js");

function testSearch() {
  const position = new ChessPositionX88();
  const originalFen = position.toFEN();
  const originalHash = position.hash;
  const engine = new ChessSearchEngineX88(200, 10);
  const result = engine.search(position);

  assert.ok(result.move >= 0, "Search must return a root move");
  assert.ok(position.generateLegalMoves().includes(result.move), "Search move must be legal");
  assert.ok(result.depth >= 1, "At least one complete depth must finish");
  assert.ok(result.nodes > 0, "Search must visit nodes");
  assert.equal(position.toFEN(), originalFen, "Search must restore the root FEN");
  assert.equal(position.hash, originalHash, "Search must restore the root hash");
}

function testTerminalPositions() {
  const mate = new ChessPositionX88("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1");
  const mateResult = new ChessSearchEngineX88(100, 4).search(mate);
  assert.equal(mateResult.move, -1, "Checkmate must have no move");
  assert.equal(mateResult.score, -MATE, "Checkmate must return a mate score");

  const stalemate = new ChessPositionX88("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  const stalemateResult = new ChessSearchEngineX88(100, 4).search(stalemate);
  assert.equal(stalemateResult.move, -1, "Stalemate must have no move");
  assert.equal(stalemateResult.score, 0, "Stalemate must score as a draw");
}

testSearch();
testTerminalPositions();
process.stdout.write("PASS: V27 X88 search, terminal positions, and board restoration.\n");
