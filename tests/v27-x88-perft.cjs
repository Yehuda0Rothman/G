"use strict";

const assert = require("node:assert/strict");
const { ChessPositionX88, moveFrom, moveTo, movePromotion } = require("../experiments/v27-x88.js");

const positions = [
  {
    name: "Initial position",
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    expected: [20, 400, 8902, 197281]
  },
  {
    name: "Kiwipete",
    fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    expected: [48, 2039, 97862, 4085603]
  },
  {
    name: "Endgame and en-passant",
    fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
    expected: [14, 191, 2812, 43238]
  }
];

function testPerft() {
  for (const position of positions) {
    for (let depth = 1; depth <= position.expected.length; depth += 1) {
      const board = new ChessPositionX88(position.fen);
      assert.equal(board.perft(depth), position.expected[depth - 1],
        position.name + " perft(" + depth + ")");
    }
  }
}

function testSpecialMoves() {
  const promotion = new ChessPositionX88("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
  const promotionMoves = promotion.generateLegalMoves().filter(move =>
    moveFrom(move) === 16 && moveTo(move) === 0
  );
  assert.equal(promotionMoves.length, 4, "All four promotion choices must be generated");
  assert.deepEqual(promotionMoves.map(movePromotion).sort(), [1, 2, 3, 4]);

  const ep = new ChessPositionX88("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1");
  assert.ok(ep.generateLegalMoves().some(move =>
    ChessPositionX88.moveToUci(move) === "e5d6"
  ), "A legal en-passant capture must be generated");

  const pinnedEp = new ChessPositionX88("k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 1");
  assert.ok(!pinnedEp.generateLegalMoves().some(move =>
    ChessPositionX88.moveToUci(move) === "e5d6"
  ), "En-passant must be rejected when it exposes the king");

  const castleThroughCheck = new ChessPositionX88("k4r2/8/8/8/8/8/8/4K2R w K - 0 1");
  assert.ok(!castleThroughCheck.generateLegalMoves().some(move =>
    ChessPositionX88.moveToUci(move) === "e1g1"
  ), "Castling through an attacked square must be rejected");
}

function testNullMove() {
  const board = new ChessPositionX88();
  const fen = board.toFEN();
  const hash = board.hash;
  const undo = board.makeNullMove();
  assert.equal(board.hash, board.computeHash(), "Null move must keep the hash valid");
  board.unmakeNullMove(undo);
  assert.equal(board.toFEN(), fen, "Null undo must restore the FEN");
  assert.equal(board.hash, hash, "Null undo must restore the hash");
}

function testMakeUnmakeAndFen() {
  for (const position of positions) {
    const board = new ChessPositionX88(position.fen);
    const originalFen = board.toFEN();
    for (const move of board.generateLegalMoves()) {
      const undo = board.makeMove(move);
      assert.equal(board.hash, board.computeHash(), "Incremental hash must match a full recomputation");
      board.unmakeMove(undo);
      assert.equal(board.hash, board.computeHash(), "Undo must restore the exact hash");
      assert.equal(board.toFEN(), originalFen, "Make/unmake must restore the exact FEN");
    }
    assert.equal(new ChessPositionX88(originalFen).toFEN(), originalFen,
      "FEN serialization must round-trip");
  }
}

testPerft();
testSpecialMoves();
testMakeUnmakeAndFen();
testNullMove();
process.stdout.write("PASS: V27 X88 perft, special moves, and make/unmake tests.\\n");
