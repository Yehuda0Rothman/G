"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");

const file = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html");
const html = fs.readFileSync(file, "utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/i);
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

const { ChessPosition, ChessSearchEngine, COLORS } = gameModule.exports;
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
  assert.equal(engine.tableWays, 4, "TT must use four-way set associativity");
  assert.equal(engine.tableSetCount * engine.tableWays, engine.tableCapacity,
    "Set count multiplied by ways must match total capacity");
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

  const collisionKeys = [1, 2, 3].map(way => key + way * engine.tableSetCount);
  for (let i = 0; i < collisionKeys.length; i += 1) {
    assert.equal(engine.ttIndex(key), engine.ttIndex(collisionKeys[i]),
      "Synthetic keys must map to the same four-way set");
    engine.storeTT(collisionKeys[i], 3 - i, 21 + i, -100, 100, move, 0);
    assert.ok(engine.probeTT(collisionKeys[i]) >= 0,
      "A colliding key must coexist with other entries in the set");
  }
  assert.ok(engine.probeTT(key) >= 0,
    "Four colliding positions must coexist without evicting the first position");

  const overflowKey = key + 4 * engine.tableSetCount;
  engine.storeTT(overflowKey, 8, 45, -100, 100, move, 0);
  assert.ok(engine.probeTT(overflowKey) >= 0,
    "A fifth colliding key should replace the weakest entry");
  assert.ok(engine.probeTT(key) >= 0,
    "A fifth colliding key must preserve the deeper root entry");
  assert.ok(engine.probeTT(collisionKeys[0]) >= 0
    && engine.probeTT(collisionKeys[1]) >= 0,
    "Deeper colliding entries must survive replacement");
  assert.equal(engine.probeTT(collisionKeys[2]), -1,
    "The shallowest colliding entry should be replaced");

  const protectedEngine = new ChessSearchEngine(4, new Map(), 0, 32);
  protectedEngine.protectedTableKey = key;
  protectedEngine.storeTT(key, 1, 11, -100, 100, move, 0);
  const protectedCollisions = [1, 2, 3].map(way => key + way * protectedEngine.tableSetCount);
  [8, 7, 6].forEach((depth, i) =>
    protectedEngine.storeTT(protectedCollisions[i], depth, 20 + i, -100, 100, move, 0));
  const strongestIncomingKey = key + 4 * protectedEngine.tableSetCount;
  protectedEngine.storeTT(strongestIncomingKey, 10, 55, -100, 100, move, 0);
  assert.ok(protectedEngine.probeTT(key) >= 0,
    "Ponder root must remain protected even when it is shallower than colliding entries");
  assert.ok(protectedEngine.probeTT(strongestIncomingKey) >= 0,
    "New deep entry should replace a non-protected entry");
}

function testStaticExchangeAndQuiescence() {
  function makePosition(pieces) {
    const position = new ChessPosition();
    position.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    position.turn = COLORS.WHITE;
    for (const [row, col, piece] of pieces) position.board[row][col] = piece;
    return position;
  }

  const losing = makePosition([
    [7, 4, "K"], [0, 4, "k"], [5, 2, "Q"], [4, 3, "p"], [3, 4, "p"]
  ]);
  const losingMove = { from: { row: 5, col: 2 }, to: { row: 4, col: 3 } };
  const losingBefore = JSON.stringify(losing.board);
  const engine = new ChessSearchEngine();
  assert.equal(engine.staticExchangeEval(losing, losingMove), -800,
    "SEE should detect a queen losing to a pawn recapture");
  assert.equal(JSON.stringify(losing.board), losingBefore,
    "SEE must not mutate the searched position");

  const safe = makePosition([
    [7, 4, "K"], [0, 4, "k"], [4, 4, "P"], [3, 3, "p"], [0, 3, "r"], [6, 6, "B"]
  ]);
  const safeMove = { from: { row: 4, col: 4 }, to: { row: 3, col: 3 } };
  assert.equal(engine.staticExchangeEval(safe, safeMove), 100,
    "SEE should not assume the opponent must accept a losing rook exchange");

  const enPassant = makePosition([
    [7, 4, "K"], [0, 4, "k"], [3, 4, "P"], [3, 3, "p"]
  ]);
  const epMove = { from: { row: 3, col: 4 }, to: { row: 2, col: 3 }, enPassant: true };
  assert.equal(engine.staticExchangeEval(enPassant, epMove), 100,
    "SEE must count the pawn removed by en passant");

  const start = new ChessPosition();
  const qScore = new ChessSearchEngine().quiescence(
    start, -ChessSearchEngine.INF, ChessSearchEngine.INF, 0, 8
  );
  assert.ok(Number.isFinite(qScore), "Quiescence must return a finite score");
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
testStaticExchangeAndQuiescence();
testPooledUndoAndNullUndo();
testMoveGenerationAndSearch();
process.stdout.write("PASS: V26 typed-array TT, pooled undo, perft and search smoke tests.\n");
