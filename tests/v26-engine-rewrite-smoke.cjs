"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");

const file = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html");
const html = fs.readFileSync(file, "utf8");
const match = html.match(/<script>([\\s\\S]*?)<\\/script>/i);
assert.ok(match, "Embedded game script not found");

const gameModule = { exports: {} };
const sandbox = {
  module: gameModule, exports: gameModule.exports, console, performance,
  setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set,
  Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array,
  Float64Array, Array, Object, String, Number, Boolean, RegExp, Error,
  TypeError, JSON, Promise
};
new vm.Script(match[1], { filename: "v26-engine-rewrite.js" });
vm.runInNewContext(match[1], sandbox, { filename: "v26-engine-rewrite.js", timeout: 30000 });

const { ChessPosition, ChessSearchEngine } = gameModule.exports;
assert.ok(ChessPosition && ChessSearchEngine, "Chess engine exports missing");

function perft(position, depth) {
  if (depth === 0) return 1;
  const moves = position.generateAllLegalMoves();
  let nodes = 0;
  for (const move of moves) {
    const undo = position.makeMove(move);
    try { nodes += perft(position, depth - 1); }
    finally { position.unmakeMove(move, undo); }
  }
  return nodes;
}

function testTypedArrayTranspositionTable() {
  const position = new ChessPosition();
  const engine = new ChessSearchEngine(4, new Map(), 0, 32);
  assert.equal(engine.table, undefined, "Search TT must not use a JavaScript Map");
  assert.equal(engine.tableCapacity & (engine.tableCapacity - 1), 0,
    "TT capacity must be a power of two");
  assert.equal(engine.ttKeyHi.constructor.name, "Uint32Array");
  assert.equal(engine.ttKeyLo.constructor.name, "Uint32Array");
  assert.equal(engine.ttScore.constructor.name, "Int32Array");
  assert.equal(engine.ttMove.constructor.name, "Int32Array");

  const key = ChessSearchEngine.transpositionKey(position);
  const move = position.generateAllLegalMoves()[0];
  engine.storeTT(key, 4, 37, -100, 100, move, 0);
  const slot = engine.probeTT(key);
  assert.ok(slot >= 0, "Stored TT position must be found");
  assert.equal(engine.ttDepth[slot], 4);
  assert.equal(engine.ttScore[slot], 37);
  assert.equal(engine.ttBound[slot], ChessSearchEngine.TT_BOUND_EXACT);
  assert.equal(engine.ttMove[slot], ChessSearchEngine.moveCode(move));

  const collisionKey = key + engine.tableCapacity;
  assert.equal(engine.ttIndex(key), engine.ttIndex(collisionKey),
    "Synthetic collision must map to the same direct-mapped slot");
  assert.equal(engine.probeTT(collisionKey), -1,
    "A colliding key must not read another position's entry");
  engine.storeTT(collisionKey, 3, 21, -100, 100, move, 0);
  assert.equal(engine.probeTT(key), -1,
    "Replacing a colliding entry must invalidate the old key");
  const replacementSlot = engine.probeTT(collisionKey);
  assert.ok(replacementSlot >= 0);
  assert.equal(engine.ttScore[replacementSlot], 21);
}

function testPooledUndoAndNullUndo() {
  const position = new ChessPosition();
  const engine = new ChessSearchEngine();
  const before = position.positionKey();
  const move = position.generateAllLegalMoves().find(m =>
    m.from.row === 6 && m.from.col === 4 && m.to.row === 4 && m.to.col === 4);
  assert.ok(move, "e2-e4 should be legal");
  const undoSlot = engine.undoStack[0];
  const undo = position.makeMove(move, undoSlot);
  assert.strictEqual(undo, undoSlot, "makeMove must reuse the supplied undo object");
  position.unmakeMove(move, undo);
  assert.equal(position.positionKey(), before, "Undo must restore the exact position");

  const nullSlot = engine.nullUndoStack[0];
  const nullUndo = position.makeNullMove(nullSlot);
  assert.strictEqual(nullUndo, nullSlot, "makeNullMove must reuse its supplied undo object");
  position.unmakeNullMove(nullUndo);
  assert.equal(position.positionKey(), before, "Null undo must restore the exact position");
}

function testMoveGenerationAndSearch() {
  const position = new ChessPosition();
  assert.equal(perft(position, 1), 20, "Initial-position perft(1)");
  assert.equal(perft(position, 2), 400, "Initial-position perft(2)");
  assert.equal(perft(position, 3), 8902, "Initial-position perft(3)");

  const engine = new ChessSearchEngine(6, new Map([[position.positionKey(), 1]]), 120, 4096);
  const result = engine.search(position);
  assert.ok(result && result[0], "Search must return a legal root move");
  assert.ok(position.generateAllLegalMoves().some(m =>
    ChessSearchEngine.moveKey(m) === ChessSearchEngine.moveKey(result[0])),
    "Search result must be legal");
  assert.ok(engine.nodes > 0, "Search must examine nodes");
  assert.ok(engine.ttValid.some(Boolean), "Search must populate the typed-array TT");
}

testTypedArrayTranspositionTable();
testPooledUndoAndNullUndo();
testMoveGenerationAndSearch();
process.stdout.write("PASS: V26 typed-array TT, pooled undo, perft and search smoke tests.\\n");
