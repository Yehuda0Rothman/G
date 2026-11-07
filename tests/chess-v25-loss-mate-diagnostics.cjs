"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = process.cwd();
const V25_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html");
const RESULTS_DIR = process.env.RESULTS_DIR || path.join(ROOT, "diagnostic-results");

const OPENINGS = {
    "Starting position": [],
    "Italian Game": ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"],
    "Queen's Gambit Declined": ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6"],
    "Sicilian Defence": ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4"],
    "French Defence": ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3", "f8b4"],
    "King's Indian Defence": ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "f8g7"]
};

function loadGame(file) {
    const html = fs.readFileSync(file, "utf8");
    const match = html.match(/<script>([\s\S]*?)<\/script>/i);
    assert.ok(match, "V25 embedded script not found");
    const gameModule = { exports: {} };
    const sandbox = {
        module: gameModule,
        exports: gameModule.exports,
        console,
        performance,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        Date,
        Math,
        Map,
        Set,
        Uint8Array,
        Uint32Array,
        Int8Array,
        Int16Array,
        Array,
        Object,
        String,
        Number,
        Boolean,
        RegExp,
        Error,
        TypeError,
        JSON,
        Promise
    };
    vm.runInNewContext(match[1], sandbox, { filename: "V25.js", timeout: 30000 });
    assert.ok(gameModule.exports.ChessPosition, "ChessPosition was not exported");
    return gameModule.exports;
}

const api = loadGame(V25_FILE);
const ChessPosition = api.ChessPosition;

function toSquare(square) {
    return { row: 8 - Number(square[1]), col: "abcdefgh".indexOf(square[0]) };
}

function findMove(position, uci) {
    const from = toSquare(uci.slice(0, 2));
    const to = toSquare(uci.slice(2, 4));
    const promotion = uci.length > 4 ? uci[4] : null;
    return position.generateAllLegalMoves().find((move) =>
        move.from.row === from.row &&
        move.from.col === from.col &&
        move.to.row === to.row &&
        move.to.col === to.col &&
        (move.promotion || null) === promotion
    );
}

function moveUci(move) {
    const square = (s) => "abcdefgh"[s.col] + String(8 - s.row);
    return square(move.from) + square(move.to) + (move.promotion || "");
}

function playUci(position, uci, label) {
    const move = findMove(position, uci);
    assert.ok(move, "Illegal replay move " + uci + " in " + label);
    position.applyMove(move);
}

function opponentHasMateInOne(position) {
    const replies = position.generateAllLegalMoves();
    for (const reply of replies) {
        const undo = position.makeMove(reply);
        let mate = false;
        try {
            mate = position.isInCheck(position.turn) && position.generateAllLegalMoves().length === 0;
        } finally {
            position.unmakeMove(reply, undo);
        }
        if (mate) return moveUci(reply);
    }
    return null;
}

function inspectLoss(opponent, game) {
    const label = opponent + " game " + game.game + " (" + game.opening + ")";
    const history = game.history;
    let lastV25 = -1;
    for (let i = 0; i < history.length; i += 1) {
        if (history[i].version === "V25") lastV25 = i;
    }
    assert.ok(lastV25 >= 0 && lastV25 + 1 < history.length, "No final opponent reply in " + label);
    const chosen = history[lastV25];
    const finalReply = history[lastV25 + 1];
    assert.equal(finalReply.version, opponent, "Final reply is not the opponent in " + label);

    const position = new ChessPosition();
    for (const uci of OPENINGS[game.opening]) playUci(position, uci, label + " opening");
    for (let i = 0; i < lastV25; i += 1) {
        playUci(position, history[i].uci, label + " ply " + (i + 1));
    }

    const actual = findMove(position, chosen.uci);
    assert.ok(actual, "Chosen final V25 move is illegal in " + label);

    const actualUndo = position.makeMove(actual);
    let actualMateMove;
    try {
        actualMateMove = opponentHasMateInOne(position);
        assert.equal(actualMateMove, finalReply.uci, "Recorded final move is not the mating reply in " + label);
    } finally {
        position.unmakeMove(actual, actualUndo);
    }

    const alternatives = [];
    let candidatesAllowingMate = 0;
    const legalMoves = position.generateAllLegalMoves();
    for (const candidate of legalMoves) {
        const undo = position.makeMove(candidate);
        let mateMove;
        try {
            mateMove = opponentHasMateInOne(position);
        } finally {
            position.unmakeMove(candidate, undo);
        }
        if (mateMove) candidatesAllowingMate += 1;
        else if (moveUci(candidate) !== chosen.uci) alternatives.push(moveUci(candidate));
    }

    return {
        opponent,
        game: game.game,
        opening: game.opening,
        v25Color: game.white === "V25" ? "White" : "Black",
        chosenMove: chosen.uci,
        chosenDepth: chosen.depth,
        chosenNodes: chosen.nodes,
        chosenSearchMs: chosen.searchMs,
        ponderHit: chosen.ponderHit,
        opponentMateMove: actualMateMove,
        legalCandidateCount: legalMoves.length,
        candidatesAllowingMate,
        safeAlternativeCount: alternatives.length,
        safeAlternatives: alternatives.slice(0, 12)
    };
}

function walkFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkFiles(full));
        else if (entry.name.endsWith("-12-games-results.json")) out.push(full);
    }
    return out;
}

function main() {
    assert.ok(fs.existsSync(V25_FILE), "V25 game file not found");
    assert.ok(fs.existsSync(RESULTS_DIR), "Downloaded tournament artifacts not found: " + RESULTS_DIR);
    const files = walkFiles(RESULTS_DIR);
    assert.ok(files.length >= 15, "Expected 15 tournament result files, found " + files.length);

    const results = [];
    for (const file of files) {
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        const totals = data.summary.totals;
        const opponent = Object.keys(totals).find((name) => name !== "V25");
        for (const game of data.games) {
            if (game.winner !== opponent) continue;
            results.push(inspectLoss(opponent, game));
        }
    }

    assert.equal(results.length, 40, "Expected exactly 40 V25 losses");
    const preventable = results.filter((item) => item.safeAlternativeCount > 0);
    const forced = results.filter((item) => item.safeAlternativeCount === 0);
    const summary = {
        checkedLosses: results.length,
        lossesWithAtLeastOneLegalMoveAvoidingImmediateMate: preventable.length,
        lossesWhereEveryLegalMoveStillAllowsImmediateMate: forced.length,
        v25FinalMovesAllowingMateInOne: results.length,
        ponderHitOnFinalV25Move: results.filter((item) => item.ponderHit).length,
        averageFinalV25Depth: Number((results.reduce((s, x) => s + x.chosenDepth, 0) / results.length).toFixed(2)),
        averageFinalV25SearchMs: Math.round(results.reduce((s, x) => s + x.chosenSearchMs, 0) / results.length),
        byGame: results
    };

    const output = path.join(ROOT, "v25-loss-mate-diagnostics.json");
    fs.writeFileSync(output, JSON.stringify(summary, null, 2));
    console.log(JSON.stringify({
        checkedLosses: summary.checkedLosses,
        lossesWithAtLeastOneLegalMoveAvoidingImmediateMate: summary.lossesWithAtLeastOneLegalMoveAvoidingImmediateMate,
        lossesWhereEveryLegalMoveStillAllowsImmediateMate: summary.lossesWhereEveryLegalMoveStillAllowsImmediateMate,
        ponderHitOnFinalV25Move: summary.ponderHitOnFinalV25Move,
        averageFinalV25Depth: summary.averageFinalV25Depth,
        averageFinalV25SearchMs: summary.averageFinalV25SearchMs,
        byGame: results
    }, null, 2));
}

main();
