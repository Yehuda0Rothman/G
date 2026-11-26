"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = vm.createContext({ console, Date });
const rules = fs.readFileSync(path.join(__dirname, "../site/chess-rules.js"), "utf8");
const ai = fs.readFileSync(path.join(__dirname, "../site/ai.js"), "utf8");

vm.runInContext(
  rules + "\n" + ai + "\n" +
  "globalThis.chessTestApi = { START_FEN, parseFEN, toFEN, generateLegalMoves, " +
  "findBestMove, moveToUci, isInCheck, isCapture, makeMove, quiescence, createSearchState, MATE_SCORE };",
  sandbox,
  { timeout: 10000 }
);

const chess = sandbox.chessTestApi;

test("starting position has exactly 20 legal moves and search returns one", () => {
  const position = chess.parseFEN();
  const moves = chess.generateLegalMoves(position);
  assert.equal(moves.length, 20);

  const before = chess.toFEN(position);
  const result = chess.findBestMove(position, 2, [before]);
  assert.ok(result.move);
  assert.ok(moves.some(move => chess.moveToUci(move) === chess.moveToUci(result.move)));
  assert.equal(result.depth, 2);
  assert.equal(chess.toFEN(position), before, "search must not mutate the input position");
});

test("checkmate and stalemate return no move", () => {
  const mate = chess.parseFEN("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(chess.generateLegalMoves(mate).length, 0);
  assert.equal(chess.isInCheck(mate), true);
  assert.equal(chess.findBestMove(mate, 2).move, null);

  const stalemate = chess.parseFEN("7k/5K2/6Q1/8/8/8/8/8 b - - 0 1");
  assert.equal(chess.generateLegalMoves(stalemate).length, 0);
  assert.equal(chess.isInCheck(stalemate), false);
  assert.equal(chess.findBestMove(stalemate, 2).move, null);
});

test("search recognizes the 50-move rule, threefold repetition, and bare kings", () => {
  const fiftyMove = chess.parseFEN(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 100 1"
  );
  assert.equal(chess.findBestMove(fiftyMove, 2).move, null);

  const start = chess.parseFEN();
  const startFen = chess.toFEN(start);
  assert.equal(chess.findBestMove(start, 2, [startFen, startFen, startFen]).move, null);

  const bareKings = chess.parseFEN("7k/8/8/8/8/8/8/K7 w - - 0 1");
  assert.equal(chess.findBestMove(bareKings, 2).move, null);
});

test("quiescence search can continue from check without losing legal evasions", () => {
  const inCheck = chess.parseFEN("4r1k1/8/8/8/8/8/8/4K3 w - - 0 1");
  assert.equal(chess.isInCheck(inCheck), true);
  const moves = chess.generateLegalMoves(inCheck);
  assert.ok(moves.length > 0);
  const result = chess.findBestMove(inCheck, 2);
  assert.ok(result.move);
  assert.ok(moves.some(move => chess.moveToUci(move) === chess.moveToUci(result.move)));
});

test("castling, en passant, and all four promotion choices are generated", () => {
  const castle = chess.parseFEN("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  const castleMoves = chess.generateLegalMoves(castle).map(chess.moveToUci);
  assert.ok(castleMoves.includes("e1g1"));
  assert.ok(castleMoves.includes("e1c1"));

  const ep = chess.parseFEN("7k/8/8/3pP3/8/8/8/K7 w - d6 0 1");
  const epMove = chess.generateLegalMoves(ep).find(move => chess.moveToUci(move) === "e5d6");
  assert.ok(epMove);
  assert.equal(chess.isCapture(ep, epMove), true);
  const afterEp = chess.makeMove(ep, epMove);
  assert.equal(afterEp.board[3][3], null);

  const promotion = chess.parseFEN("7k/P7/8/8/8/8/8/7K w - - 0 1");
  const promotions = chess.generateLegalMoves(promotion)
    .filter(move => chess.moveToUci(move).startsWith("a7a8"));
  assert.deepEqual(promotions.map(move => move.promotion).sort(), ["B", "N", "Q", "R"]);
});

test("quiescence move generation includes quiet checks but keeps ordinary quiet moves out", () => {
  const position = chess.parseFEN("4k3/8/8/8/8/8/8/R6K w - - 0 1");
  const ordinaryTacticalMoves = chess.generateLegalMoves(position, true);
  const quiescenceMoves = chess.generateLegalMoves(position, true, true);

  const checkingMove = quiescenceMoves.find(
    move => chess.moveToUci(move) === "a1e1"
  );
  assert.ok(checkingMove, "rook move a1-e1 should be included because it checks the king");
  assert.equal(chess.isCapture(position, checkingMove), false);
  assert.equal(chess.isInCheck(chess.makeMove(position, checkingMove)), true);

  assert.ok(
    !ordinaryTacticalMoves.some(move => chess.moveToUci(move) === "a1e1"),
    "the original captures/promotions-only mode should remain unchanged"
  );
  assert.ok(
    !quiescenceMoves.some(move => chess.moveToUci(move) === "a1a2"),
    "an ordinary quiet rook move should not be included"
  );
});

test("quiet checks include direct, discovered, and castling checks", () => {
  const direct = chess.parseFEN("4k3/8/8/8/8/8/8/R6K w - - 0 1");
  assert.ok(chess.generateLegalMoves(direct, true, true)
    .some(move => chess.moveToUci(move) === "a1e1"));

  const discovered = chess.parseFEN("7k/8/7N/8/8/8/8/K6R w - - 0 1");
  assert.ok(chess.generateLegalMoves(discovered, true, true)
    .some(move => chess.moveToUci(move) === "h6f7"));

  const castle = chess.parseFEN("5k2/8/8/8/8/8/8/4K2R w K - 0 1");
  assert.ok(chess.generateLegalMoves(castle, true, true)
    .some(move => chess.moveToUci(move) === "e1g1"));
});

test("quiet checks are skipped when a legal capture or promotion exists", () => {
  const position = chess.parseFEN("4k3/8/8/3p4/8/2N5/8/R6K w - - 0 1");
  const moves = chess.generateLegalMoves(position, true, true).map(chess.moveToUci);
  assert.ok(moves.includes("c3d5"), "the legal knight capture should be searched");
  assert.ok(!moves.includes("a1e1"), "the quiet rook check is deferred while a capture exists");
});

test("quiescence finds a quiet mate that static evaluation alone misses", () => {
  const position = chess.parseFEN("7k/5Q2/5K2/8/8/8/8/8 w - - 0 1");
  const search = chess.createSearchState(position, []);
  const score = chess.quiescence(position, -Infinity, Infinity, 0, search);
  assert.ok(score >= chess.MATE_SCORE - 10, "the quiet queen checkmate should be found");

  const noChecksSearch = chess.createSearchState(position, []);
  const staticOnlyScore = chess.quiescence(position, -Infinity, Infinity, 0, noChecksSearch, false);
  assert.ok(staticOnlyScore < chess.MATE_SCORE - 10, "without quiet checks the mate is not searched");
});
