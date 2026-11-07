"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { Worker } = require("node:worker_threads");
const { performance } = require("node:perf_hooks");

const ROOT = path.join(__dirname, "..");
const HTML_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html");
const PAIR_ID = process.env.PAIR_ID;
const MAX_DEPTH = 64;
const MAX_GAME_PLIES = 240;
const SEARCH_TIMEOUT_EXTRA_MS = 20000;
const RESULT_FILE = path.join(__dirname, "chess-v25-variant-" + PAIR_ID + "-12-games.json");

const VARIANTS = {
    original_1s: { label: "V25-original-1s", timeMs: 1000, patch: "original" },
    original_3s: { label: "V25-original-3s", timeMs: 3000, patch: "original" },
    no_null_1s: { label: "V25-no-null-1s", timeMs: 1000, patch: "no-null" },
    no_lmr_1s: { label: "V25-no-lmr-1s", timeMs: 1000, patch: "no-lmr" }
};

const PAIRS = {
    original_1s_vs_original_3s: ["original_1s", "original_3s"],
    original_1s_vs_no_null_1s: ["original_1s", "no_null_1s"],
    original_1s_vs_no_lmr_1s: ["original_1s", "no_lmr_1s"],
    original_3s_vs_no_null_1s: ["original_3s", "no_null_1s"],
    original_3s_vs_no_lmr_1s: ["original_3s", "no_lmr_1s"],
    no_null_1s_vs_no_lmr_1s: ["no_null_1s", "no_lmr_1s"]
};

const OPENINGS = [
    { name: "Starting position", moves: [] },
    { name: "Italian Game", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"] },
    { name: "Queen's Gambit Declined", moves: ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6"] },
    { name: "Sicilian Defence", moves: ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4"] },
    { name: "French Defence", moves: ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3", "f8b4"] },
    { name: "King's Indian Defence", moves: ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "f8g7"] }
];

assert.ok(PAIRS[PAIR_ID], "Invalid PAIR_ID: " + PAIR_ID);
assert.ok(fs.existsSync(HTML_FILE), "V25 HTML file not found");

function extractScript(html) {
    const match = html.match(/<script>([\s\S]*?)<\/script>/i);
    assert.ok(match, "No embedded JavaScript found");
    return match[1];
}

function patchEngine(source, patch) {
    if (patch === "original") return source;
    if (patch === "no-null") {
        const marker = "if (allowNull && depth >= 3 && !inCheck && this.hasNullMoveMaterial(position)) {";
        assert.equal(source.split(marker).length - 1, 1, "Null Move patch marker must appear exactly once");
        return source.replace(marker, "if (false && allowNull && depth >= 3 && !inCheck && this.hasNullMoveMaterial(position)) {");
    }
    if (patch === "no-lmr") {
        const marker = "const canReduce = index > 0 && depth >= 3 && index >= 4 && quiet && !inCheck;";
        assert.equal(source.split(marker).length - 1, 1, "LMR patch marker must appear exactly once");
        return source.replace(marker, "const canReduce = false;");
    }
    throw new Error("Unknown engine patch: " + patch);
}

function loadGame(source, label) {
    const gameModule = { exports: {} };
    const sandbox = {
        module: gameModule, exports: gameModule.exports, console, performance,
        setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set,
        Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String,
        Number, Boolean, RegExp, Error, TypeError, JSON, Promise
    };
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 });
    assert.ok(gameModule.exports.ChessGame && gameModule.exports.ChessPosition, "Could not load " + label);
    return gameModule.exports;
}

const originalSource = extractScript(fs.readFileSync(HTML_FILE, "utf8"));
const APIs = {};
for (const key of Object.keys(VARIANTS)) {
    const variant = VARIANTS[key];
    APIs[key] = loadGame(patchEngine(originalSource, variant.patch), variant.label);
}

const workerBootstrap = [
    '"use strict";',
    'const { parentPort, workerData } = require("node:worker_threads");',
    'const vm = require("node:vm");',
    'const { performance } = require("node:perf_hooks");',
    'const self = { postMessage(message) { parentPort.postMessage(message); } };',
    'const sandbox = { self, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise };',
    'const context = vm.createContext(sandbox);',
    'vm.runInContext(workerData.source, context, { filename: workerData.label + ".worker.js", timeout: 30000 });',
    'if (typeof context.self.onmessage !== "function") throw new Error("Worker message handler was not created");',
    'parentPort.postMessage({ ready: true });',
    'parentPort.on("message", (command) => {',
    '    try {',
    '        if (command.kind === "ponder") {',
    '            context.self.onmessage({ data: ["ponder", command.id, command.position, command.counts, command.maxDepth] });',
    '        } else if (command.kind === "search") {',
    '            context.self.onmessage({ data: ["search", command.id, command.position, command.counts, command.maxDepth, command.timeMs] });',
    '        }',
    '    } catch (error) {',
    '        parentPort.postMessage([command.id, 2, String(error && error.stack || error)]);',
    '    }',
    '});'
].join("\n");

function createAgent(variantKey) {
    const variant = VARIANTS[variantKey];
    const api = APIs[variantKey];
    const workerSource = new api.ChessGame(null).workerSource();
    const worker = new Worker(workerBootstrap, {
        eval: true,
        workerData: { source: workerSource, label: variant.label }
    });
    const pending = new Map();
    const errors = [];
    let requestId = 1;
    let readyResolve;
    let readyReject;
    const ready = new Promise((resolve, reject) => {
        readyResolve = resolve;
        readyReject = reject;
    });

    worker.on("message", (message) => {
        if (message && message.ready) {
            readyResolve();
            return;
        }
        if (!Array.isArray(message)) return;
        const entry = pending.get(message[0]);
        if (message[1] === 0 || message[1] === 3 || message[1] === 4) return;
        if (entry && message[1] === 1) {
            clearTimeout(entry.timer);
            pending.delete(message[0]);
            entry.resolve(message);
        } else if (entry && message[1] === 2) {
            clearTimeout(entry.timer);
            pending.delete(message[0]);
            entry.reject(new Error(String(message[2])));
        } else if (message[1] === 2) {
            errors.push(String(message[2]));
        }
    });

    worker.on("error", (error) => {
        readyReject(error);
        for (const entry of pending.values()) {
            clearTimeout(entry.timer);
            entry.reject(error);
        }
        pending.clear();
    });

    return {
        label: variant.label,
        timeMs: variant.timeMs,
        errors,
        waitReady: () => ready,
        ponder(position, counts) {
            worker.postMessage({
                kind: "ponder",
                id: requestId++,
                position,
                counts,
                maxDepth: MAX_DEPTH
            });
        },
        async search(position, counts) {
            const id = requestId++;
            const result = new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error(variant.label + " exceeded its search timeout"));
                }, variant.timeMs + SEARCH_TIMEOUT_EXTRA_MS);
                pending.set(id, { resolve, reject, timer });
            });
            worker.postMessage({
                kind: "search",
                id,
                position,
                counts,
                maxDepth: MAX_DEPTH,
                timeMs: variant.timeMs
            });
            return result;
        },
        close: () => worker.terminate()
    };
}

function squareName(square) {
    return "abcdefgh"[square.col] + String(8 - square.row);
}
function moveUci(move) {
    return squareName(move.from) + squareName(move.to) + (move.promotion || "");
}
function findMove(position, uci) {
    const from = { row: 8 - Number(uci[1]), col: "abcdefgh".indexOf(uci[0]) };
    const to = { row: 8 - Number(uci[3]), col: "abcdefgh".indexOf(uci[2]) };
    const promotion = uci.length > 4 ? uci[4] : null;
    return position.generateAllLegalMoves().find((move) =>
        move.from.row === from.row &&
        move.from.col === from.col &&
        move.to.row === to.row &&
        move.to.col === to.col &&
        (move.promotion || null) === promotion
    );
}
function buildOpening(opening) {
    const Rules = APIs.original_1s;
    const position = new Rules.ChessPosition();
    const counts = new Map([[position.positionKey(), 1]]);
    for (const uci of opening.moves) {
        const move = findMove(position, uci);
        assert.ok(move, "Illegal opening move: " + uci + " in " + opening.name);
        position.applyMove(move);
        const key = position.positionKey();
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    assert.equal(position.turn, "w", "Opening must leave White to move");
    return { position, counts };
}
function snapshot(position) {
    return JSON.parse(JSON.stringify(position));
}
function terminalResult(position, counts, plies) {
    const legal = position.generateAllLegalMoves();
    if (!legal.length) {
        return position.isInCheck(position.turn)
            ? { winner: position.turn === "w" ? "black" : "white", reason: "Checkmate" }
            : { winner: null, reason: "Stalemate" };
    }
    if ((counts.get(position.positionKey()) || 0) >= 3) return { winner: null, reason: "Threefold repetition" };
    if (position.halfmoveClock >= 100) return { winner: null, reason: "50-move rule" };
    const remaining = position.board.flat().filter((piece) => piece && piece.toLowerCase() !== "k");
    if (remaining.length === 0 || (remaining.length === 1 && "bn".includes(remaining[0].toLowerCase()))) {
        return { winner: null, reason: "Insufficient material" };
    }
    if (plies >= MAX_GAME_PLIES) return { winner: null, reason: "Test game length cap" };
    return null;
}
function freshStats() {
    return {
        moves: 0, ponderHits: 0, preparedDepthSum: 0, depthSum: 0,
        nodesSum: 0, searchMsSum: 0, wins: 0, losses: 0, draws: 0,
        ponderErrors: 0
    };
}
function createSummary(games, totals, labels) {
    const summary = {
        games: games.length,
        targetGames: 12,
        maxDepth: MAX_DEPTH,
        variants: labels.map((key) => ({ id: key, label: VARIANTS[key].label, moveTimeMs: VARIANTS[key].timeMs })),
        openings: OPENINGS.map((item) => item.name),
        totals: {}
    };
    for (const key of labels) {
        const stat = totals[VARIANTS[key].label];
        const points = stat.wins + stat.draws / 2;
        summary.totals[VARIANTS[key].label] = {
            ...stat,
            points,
            scorePercent: Math.round(points / Math.max(1, games.length) * 1000) / 10,
            averageDepth: Math.round(stat.depthSum / Math.max(1, stat.moves) * 100) / 100,
            averageNodes: Math.round(stat.nodesSum / Math.max(1, stat.moves)),
            averageSearchMs: Math.round(stat.searchMsSum / Math.max(1, stat.moves)),
            ponderHitPercent: Math.round(stat.ponderHits / Math.max(1, stat.moves) * 1000) / 10,
            averagePreparedDepth: Math.round(stat.preparedDepthSum / Math.max(1, stat.ponderHits) * 100) / 100
        };
    }
    return summary;
}
function saveProgress(games, totals, labels) {
    const summary = createSummary(games, totals, labels);
    fs.writeFileSync(RESULT_FILE, JSON.stringify({ summary, games }, null, 2));
    return summary;
}

async function playGame(opening, whiteKey, blackKey, gameNumber, totals, labels) {
    const { position, counts } = buildOpening(opening);
    const variantBySide = { white: whiteKey, black: blackKey };
    const agents = {
        w: createAgent(whiteKey),
        b: createAgent(blackKey)
    };
    await Promise.all([agents.w.waitReady(), agents.b.waitReady()]);
    const history = [];
    const startedAt = performance.now();
    let plies = 0;
    let end = null;

    try {
        while (!end) {
            const side = position.turn;
            const waitingSide = side === "w" ? "b" : "w";
            agents[waitingSide].ponder(snapshot(position), new Map(counts));
            const searchStarted = performance.now();
            const response = await agents[side].search(snapshot(position), new Map(counts));
            const elapsed = performance.now() - searchStarted;
            const move = response[2];
            const variantKey = variantBySide[side];
            const label = VARIANTS[variantKey].label;
            const stat = totals[label];

            stat.moves += 1;
            stat.depthSum += Number(response[4]) || 0;
            stat.nodesSum += Number(response[5]) || 0;
            stat.searchMsSum += elapsed;
            if (response[7]) stat.ponderHits += 1;
            stat.preparedDepthSum += Number(response[8]) || 0;

            assert.ok(move, label + " returned no move in an active position");
            const uci = moveUci(move);
            const legal = findMove(position, uci);
            assert.ok(legal, label + " returned an illegal move: " + uci);

            position.applyMove(legal);
            plies += 1;
            const key = position.positionKey();
            counts.set(key, (counts.get(key) || 0) + 1);
            history.push({
                side: side === "w" ? "White" : "Black",
                variant: variantKey,
                label,
                uci,
                depth: Number(response[4]) || 0,
                nodes: Number(response[5]) || 0,
                workerSearchMs: Number(response[6]) || 0,
                wallSearchMs: Math.round(elapsed),
                ponderHit: Boolean(response[7]),
                preparedDepth: Number(response[8]) || 0
            });
            end = terminalResult(position, counts, plies);
        }
    } finally {
        await Promise.all([agents.w.close(), agents.b.close()]);
        totals[VARIANTS[whiteKey].label].ponderErrors += agents.w.errors.length;
        totals[VARIANTS[blackKey].label].ponderErrors += agents.b.errors.length;
    }

    const durationMs = Math.round(performance.now() - startedAt);
    const winnerKey = end.winner === "white" ? whiteKey : end.winner === "black" ? blackKey : null;
    if (winnerKey) {
        totals[VARIANTS[winnerKey].label].wins += 1;
        const loserKey = winnerKey === whiteKey ? blackKey : whiteKey;
        totals[VARIANTS[loserKey].label].losses += 1;
    } else {
        totals[VARIANTS[whiteKey].label].draws += 1;
        totals[VARIANTS[blackKey].label].draws += 1;
    }

    const result = {
        game: gameNumber,
        opening: opening.name,
        white: VARIANTS[whiteKey].label,
        black: VARIANTS[blackKey].label,
        winner: winnerKey ? VARIANTS[winnerKey].label : "Draw",
        reason: end.reason,
        plies,
        durationMs,
        history
    };
    console.log(
        "Game " + gameNumber + "/12: " + opening.name +
        " | White " + VARIANTS[whiteKey].label +
        " | Black " + VARIANTS[blackKey].label +
        " | " + result.winner + " | " + end.reason +
        " | " + plies + " plies | " + durationMs + " ms"
    );
    return result;
}

async function main() {
    const labels = PAIRS[PAIR_ID];
    const totals = {};
    for (const key of labels) totals[VARIANTS[key].label] = freshStats();
    const games = [];

    const openingKeys = OPENINGS.map((opening) => buildOpening(opening).position.positionKey());
    assert.equal(new Set(openingKeys).size, OPENINGS.length, "Duplicate opening positions");
    assert.equal(OPENINGS.length * 2, 12, "Tournament must contain exactly 12 games");

    try {
        let gameNumber = 0;
        for (const opening of OPENINGS) {
            gameNumber += 1;
            games.push(await playGame(opening, labels[0], labels[1], gameNumber, totals, labels));
            saveProgress(games, totals, labels);

            gameNumber += 1;
            games.push(await playGame(opening, labels[1], labels[0], gameNumber, totals, labels));
            saveProgress(games, totals, labels);
        }

        assert.equal(games.length, 12, "Tournament did not complete all 12 games");
        for (const key of labels) {
            const label = VARIANTS[key].label;
            assert.ok(totals[label].moves > 0, label + " did not make any moves");
            assert.ok(totals[label].ponderHits > 0, label + " did not register any Ponder hits");
        }
        const summary = saveProgress(games, totals, labels);
        console.log("FINAL SUMMARY " + PAIR_ID);
        console.log(JSON.stringify(summary, null, 2));
        console.log("Completed 12 games across 6 openings, with colors exchanged for every opening.");
    } finally {
        saveProgress(games, totals, labels);
    }
}

main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
});
