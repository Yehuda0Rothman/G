"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");

const ROOT = path.join(__dirname, "..");
const HTML_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html");
const INPUT_DIR = process.argv[2] || path.join(ROOT, "prior-artifacts");
const OUTPUT_FILE = path.join(__dirname, "chess-v25-loss-diagnostics-results.json");
const VALUES = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 0 };
const OPENINGS = {
    "Starting position": [],
    "Italian Game": ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"],
    "Queen's Gambit Declined": ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6"],
    "Sicilian Defence": ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4"],
    "French Defence": ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3", "f8b4"],
    "King's Indian Defence": ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "f8g7"]
};

function loadApi(source, label) {
    const gameModule = { exports: {} };
    const sandbox = {
        module: gameModule, exports: gameModule.exports, console, performance,
        setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set,
        Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String,
        Number, Boolean, RegExp, Error, TypeError, JSON, Promise
    };
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 });
    assert.ok(gameModule.exports.ChessPosition && gameModule.exports.ChessSearchEngine, "Failed to load " + label);
    return gameModule.exports;
}
function findMove(position, uci) {
    const from = { row: 8 - Number(uci[1]), col: "abcdefgh".indexOf(uci[0]) };
    const to = { row: 8 - Number(uci[3]), col: "abcdefgh".indexOf(uci[2]) };
    const promotion = uci.length > 4 ? uci[4] : null;
    return position.generateAllLegalMoves().find(move =>
        move.from.row === from.row && move.from.col === from.col &&
        move.to.row === to.row && move.to.col === to.col &&
        (move.promotion || null) === promotion
    );
}
function squareName(square) {
    return "abcdefgh"[square.col] + String(8 - square.row);
}
function moveUci(move) {
    return squareName(move.from) + squareName(move.to) + (move.promotion || "");
}
function materialBalance(position, v25Color) {
    let white = 0, black = 0;
    for (const row of position.board) for (const piece of row) {
        if (!piece) continue;
        const value = VALUES[piece.toLowerCase()] || 0;
        if (piece === piece.toUpperCase()) white += value;
        else black += value;
    }
    return v25Color === "w" ? white - black : black - white;
}
function findJsonFiles(directory) {
    const files = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...findJsonFiles(full));
        else if (entry.isFile() && entry.name.endsWith(".json")) files.push(full);
    }
    return files;
}
function replayOpening(api, name) {
    const position = new api.ChessPosition();
    const counts = new Map([[position.positionKey(), 1]]);
    assert.ok(OPENINGS[name], "Unknown opening: " + name);
    for (const uci of OPENINGS[name]) {
        const move = findMove(position, uci);
        assert.ok(move, "Illegal opening move " + uci + " in " + name);
        position.applyMove(move);
        const key = position.positionKey();
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    return { position, counts };
}
function clonePosition(api, state) {
    return Object.assign(new api.ChessPosition(), JSON.parse(JSON.stringify(state)));
}
function isCheckmate(position) {
    return position.isInCheck(position.turn) && position.generateAllLegalMoves().length === 0;
}
function collectCriticalPositions(api, files) {
    const candidates = [];
    let losses = 0, gamesSeen = 0;
    for (const file of files) {
        const doc = JSON.parse(fs.readFileSync(file, "utf8"));
        const opponent = doc.summary.opponents[1];
        for (const game of doc.games) {
            gamesSeen += 1;
            if (game.winner !== opponent) continue;
            losses += 1;
            const setup = replayOpening(api, game.opening);
            const position = setup.position;
            const counts = setup.counts;
            const v25Color = game.white === "V25" ? "w" : "b";
            let pending = null;
            for (let i = 0; i < game.history.length; i += 1) {
                const record = game.history[i];
                const side = position.turn === "w" ? "White" : "Black";
                assert.equal(record.side, side, "History/position mismatch: " + file + " game " + game.game);
                const move = findMove(position, record.uci);
                assert.ok(move, "Illegal move " + record.uci + " in " + file + " game " + game.game);
                const before = materialBalance(position, v25Color);
                let captured = position.board[move.to.row][move.to.col];
                if (move.enPassant) captured = position.board[move.from.row][move.to.col];
                const isV25 = record.version === "V25";
                if (isV25) {
                    pending = {
                        opponent, game: game.game, opening: game.opening, reason: game.reason,
                        v25Color, plyIndex: i + 1, playedMove: record.uci,
                        moveDepth: record.depth, ponderHit: record.ponderHit,
                        position: JSON.parse(JSON.stringify(position)),
                        counts: Array.from(counts.entries()), balanceBefore: before
                    };
                }
                position.applyMove(move);
                const key = position.positionKey();
                counts.set(key, (counts.get(key) || 0) + 1);
                if (!isV25 && pending) {
                    const delta = materialBalance(position, v25Color) - pending.balanceBefore;
                    const mateNow = isCheckmate(position);
                    const promotion = Boolean(move.promotion);
                    const materialDrop = delta <= -200;
                    if (materialDrop || mateNow || promotion) {
                        candidates.push({
                            ...pending, response: record.uci, materialDelta: delta,
                            capturedPiece: captured, mateNow, opponentPromotion: promotion,
                            reasons: [
                                ...(materialDrop ? ["net_material_drop"] : []),
                                ...(mateNow ? ["immediate_checkmate"] : []),
                                ...(promotion ? ["opponent_promotion"] : [])
                            ]
                        });
                    }
                    pending = null;
                }
            }
        }
    }
    const unique = new Map();
    for (const c of candidates) {
        const key = c.opponent + "|" + c.game + "|" + c.plyIndex + "|" + c.playedMove;
        unique.set(key, c);
    }
    return { candidates: [...unique.values()], losses, gamesSeen };
}
function runSearch(api, candidate, milliseconds) {
    const position = clonePosition(api, candidate.position);
    const engine = new api.ChessSearchEngine(64, new Map(candidate.counts), milliseconds);
    const started = performance.now();
    const result = engine.search(position);
    return {
        move: result[0] ? moveUci(result[0]) : null,
        score: result[1], depth: result[2], nodes: result[3],
        elapsedMs: Math.round(performance.now() - started)
    };
}
function main() {
    assert.ok(fs.existsSync(HTML_FILE), "V25 source not found");
    assert.ok(fs.existsSync(INPUT_DIR), "Artifact directory not found");
    const html = fs.readFileSync(HTML_FILE, "utf8");
    const match = html.match(/<script>([\s\S]*?)<\/script>/i);
    assert.ok(match, "Embedded script not found");
    const original = match[1];
    const noNull = original.replace(
        "if (allowNull && depth >= 3 && !inCheck && this.hasNullMoveMaterial(position)) {",
        "if (false && allowNull && depth >= 3 && !inCheck && this.hasNullMoveMaterial(position)) {"
    );
    assert.notEqual(noNull, original, "Null Move patch point missing");
    const noLmr = original.replace(
        "const canReduce = index > 0 && depth >= 3 && index >= 4 && quiet && !inCheck;",
        "const canReduce = false;"
    );
    assert.notEqual(noLmr, original, "LMR patch point missing");
    const apiBase = loadApi(original, "V25-original");
    const apiNoNull = loadApi(noNull, "V25-no-null");
    const apiNoLmr = loadApi(noLmr, "V25-no-lmr");
    const files = findJsonFiles(INPUT_DIR);
    assert.equal(files.length, 15, "Expected 15 artifacts, found " + files.length);
    const collection = collectCriticalPositions(apiBase, files);
    const candidates = collection.candidates;
    console.log(JSON.stringify({
        gamesInArtifacts: collection.gamesSeen,
        V25Losses: collection.losses,
        criticalPositions: candidates.length,
        reasons: candidates.reduce((acc, item) => {
            for (const reason of item.reasons) acc[reason] = (acc[reason] || 0) + 1;
            return acc;
        }, {})
    }));

    const variants = [
        { id: "original_1s", api: apiBase, timeMs: 1000 },
        { id: "original_3s", api: apiBase, timeMs: 3000 },
        { id: "no_null_1s", api: apiNoNull, timeMs: 1000 },
        { id: "no_lmr_1s", api: apiNoLmr, timeMs: 1000 }
    ];
    const results = [];
    for (let i = 0; i < candidates.length; i += 1) {
        const c = candidates[i];
        const item = {
            id: i + 1, opponent: c.opponent, game: c.game, opening: c.opening,
            v25Color: c.v25Color, plyIndex: c.plyIndex, playedMove: c.playedMove,
            opponentReply: c.response, materialDelta: c.materialDelta,
            capturedPiece: c.capturedPiece, mateNow: c.mateNow,
            opponentPromotion: c.opponentPromotion, reasons: c.reasons, variants: {}
        };
        for (const variant of variants) item.variants[variant.id] = runSearch(variant.api, c, variant.timeMs);
        results.push(item);
        console.log(
            "POSITION " + (i + 1) + "/" + candidates.length +
            ": V" + c.opponent + " game " + c.game + " " + c.playedMove + " -> " + c.response +
            " | " + variants.map(v => v.id + "=" + item.variants[v.id].move + "/d" + item.variants[v.id].depth).join(" | ")
        );
    }
    const summary = {};
    for (const variant of variants) {
        const different = results.filter(item => item.variants[variant.id].move !== item.playedMove);
        summary[variant.id] = {
            analyzedPositions: results.length,
            differentFromActualMove: different.length,
            sameAsActualMove: results.length - different.length,
            averageDepth: Number((results.reduce((sum, item) => sum + item.variants[variant.id].depth, 0) / Math.max(1, results.length)).toFixed(2)),
            averageNodes: Math.round(results.reduce((sum, item) => sum + item.variants[variant.id].nodes, 0) / Math.max(1, results.length)),
            averageElapsedMs: Math.round(results.reduce((sum, item) => sum + item.variants[variant.id].elapsedMs, 0) / Math.max(1, results.length))
        };
    }
    const output = {
        generatedAt: new Date().toISOString(),
        sourceWorkflowRun: 42408690528,
        gamesInArtifacts: collection.gamesSeen,
        V25Losses: collection.losses,
        criticalPositions: candidates.length,
        criticalPositionCriteria: "Before a V25 move, the opponent's immediate reply causes >= 2.00 pawns net material swing against V25, or gives immediate checkmate, or promotes. Original positions and repetition counts are reconstructed from the recorded game.",
        searchMethod: "Fresh searches without a seeded Ponder table: original 1s, original 3s, no-Null-Move 1s, no-LMR 1s. A different move signals a candidate for further replay; it does not alone prove the alternative wins.",
        summary, results
    };
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));
    console.log("Wrote " + OUTPUT_FILE);
    console.log(JSON.stringify(summary, null, 2));
}
main();
