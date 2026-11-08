"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { Worker } = require("node:worker_threads");
const { performance } = require("node:perf_hooks");

const REPO_ROOT = path.join(__dirname, "..");
const V25_FILE = path.join(REPO_ROOT, "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html");
const OPPONENT_VERSION = Number(process.env.OPPONENT_VERSION);
const OPPONENT_FILE = path.resolve(REPO_ROOT, process.env.OPPONENT_FILE || "");
const MOVE_TIME_MS = 1000;
const MAX_DEPTH = 64;
const MAX_GAME_PLIES = 240;
const SEARCH_TIMEOUT_MS = MOVE_TIME_MS + 20000;
const RESULT_FILE = path.join(__dirname, "chess-v26-vs-v25-latest-base-12-games-results.json");

assert.equal(OPPONENT_VERSION, 25, "This diagnostic must compare against the V25 baseline");
assert.ok(fs.existsSync(V25_FILE), "V25 file not found");
assert.ok(fs.existsSync(OPPONENT_FILE), "Opponent file not found: " + OPPONENT_FILE);

function loadGame(file, label) {
    const html = fs.readFileSync(file, "utf8");
    const match = html.match(/<script>([\s\S]*?)<\/script>/i);
    assert.ok(match, "No embedded JavaScript found in " + label);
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
    new vm.Script(match[1], { filename: label + ".js" });
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 30000 });
    assert.ok(gameModule.exports.ChessGame && gameModule.exports.ChessPosition, "Could not load " + label);
    return gameModule.exports;
}

const api25 = loadGame(V25_FILE, "V26-TypedArrayTT");
const apiOpponent = loadGame(OPPONENT_FILE, "V25-LatestBaseline");
const rulesApi = api25;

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
    '            if (workerData.version < 20) return;',
    '            const payload = workerData.version <= 23',
    '                ? ["ponder", command.id, command.position, command.counts, command.maxDepth, command.budgetMs]',
    '                : ["ponder", command.id, command.position, command.counts, command.maxDepth];',
    '            context.self.onmessage({ data: payload });',
    '        } else if (command.kind === "search") {',
    '            const payload = workerData.version < 20',
    '                ? [command.id, command.position, command.counts, command.maxDepth, command.timeMs]',
    '                : ["search", command.id, command.position, command.counts, command.maxDepth, command.timeMs];',
    '            context.self.onmessage({ data: payload });',
    '        }',
    '    } catch (error) {',
    '        parentPort.postMessage([command.id, 2, String(error && error.stack || error)]);',
    '    }',
    '});'
].join("\n");

function createAgent(api, version, label) {
    label = label || "V" + version;
    const source = new api.ChessGame(null).workerSource();
    const worker = new Worker(workerBootstrap, {
        eval: true,
        workerData: { source, label, version }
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
        version,
        label,
        errors,
        waitReady: () => ready,
        ponder(position, counts) {
            if (version < 20) return;
            worker.postMessage({
                kind: "ponder",
                id: requestId++,
                position,
                counts,
                maxDepth: MAX_DEPTH,
                budgetMs: MOVE_TIME_MS
            });
        },
        async search(position, counts) {
            const id = requestId++;
            const result = new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error(label + " exceeded the search timeout"));
                }, SEARCH_TIMEOUT_MS);
                pending.set(id, { resolve, reject, timer });
            });
            worker.postMessage({
                kind: "search",
                id,
                position,
                counts,
                maxDepth: MAX_DEPTH,
                timeMs: MOVE_TIME_MS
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

const OPENINGS = [
    { name: "Starting position", moves: [] },
    { name: "Italian Game", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"] },
    { name: "Queen's Gambit Declined", moves: ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6"] },
    { name: "Sicilian Defence", moves: ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4"] },
    { name: "French Defence", moves: ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3", "f8b4"] },
    { name: "King's Indian Defence", moves: ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "f8g7"] }
];

function buildOpening(opening) {
    const position = new rulesApi.ChessPosition();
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
            ? { winner: position.turn === "w" ? "b" : "w", reason: "Checkmate" }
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
        moves: 0,
        ponderHits: 0,
        preparedDepthSum: 0,
        depthSum: 0,
        nodesSum: 0,
        searchMsSum: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        ponderErrors: 0
    };
}

function createSummary(games, totals) {
    const labels = ["V26-TypedArrayTT", "V25-LatestBase"];
    const summary = {
        games: games.length,
        targetGames: 12,
        moveTimeMs: MOVE_TIME_MS,
        maxDepth: MAX_DEPTH,
        openings: OPENINGS.map((item) => item.name),
        opponents: labels,
        totals: {}
    };
    for (const version of labels) {
        const stat = totals[version];
        const points = stat.wins + stat.draws / 2;
        summary.totals[version] = {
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

function saveProgress(games, totals) {
    const summary = createSummary(games, totals);
    fs.writeFileSync(RESULT_FILE, JSON.stringify({ summary, games }, null, 2));
    return summary;
}

async function playGame(opening, whiteVersion, blackVersion, gameNumber, totals) {
    const { position, counts } = buildOpening(opening);
    const versions = { w: whiteVersion, b: blackVersion };
    const apis = { "V26-TypedArrayTT": api25, "V25-LatestBase": apiOpponent };
    const agents = {
        w: createAgent(apis[whiteVersion], 25, whiteVersion),
        b: createAgent(apis[blackVersion], 25, blackVersion)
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
            const version = versions[side];
            const stat = totals[version];

            stat.moves += 1;
            stat.depthSum += Number(response[4]) || 0;
            stat.nodesSum += Number(response[5]) || 0;
            stat.searchMsSum += elapsed;
            if (response[7]) stat.ponderHits += 1;
            stat.preparedDepthSum += Number(response[8]) || 0;

            assert.ok(move, version + " returned no move in an active position");
            const uci = moveUci(move);
            const legal = findMove(position, uci);
            assert.ok(legal, version + " returned an illegal move: " + uci);

            position.applyMove(legal);
            plies += 1;
            const key = position.positionKey();
            counts.set(key, (counts.get(key) || 0) + 1);
            history.push({
                side: side === "w" ? "White" : "Black",
                version,
                uci,
                depth: Number(response[4]) || 0,
                nodes: Number(response[5]) || 0,
                searchMs: Math.round(elapsed),
                ponderHit: Boolean(response[7])
            });
            end = terminalResult(position, counts, plies);
        }
    } finally {
        await Promise.all([agents.w.close(), agents.b.close()]);
        totals[agents.w.label].ponderErrors += agents.w.errors.length;
        totals[agents.b.label].ponderErrors += agents.b.errors.length;
    }

    const durationMs = Math.round(performance.now() - startedAt);
    const winnerVersion = end.winner ? versions[end.winner] : null;
    if (winnerVersion) {
        totals[winnerVersion].wins += 1;
        totals[winnerVersion === "V26-TypedArrayTT" ? "V25-LatestBase" : "V26-TypedArrayTT"].losses += 1;
    } else {
        totals["V26-TypedArrayTT"].draws += 1;
        totals["V25-LatestBase"].draws += 1;
    }

    const result = {
        game: gameNumber,
        opening: opening.name,
        white: whiteVersion,
        black: blackVersion,
        winner: winnerVersion || "Draw",
        reason: end.reason,
        plies,
        durationMs,
        history
    };
    console.log(
        "Game " + gameNumber + "/12: " + opening.name +
        " | White " + whiteVersion +
        " | Black " + blackVersion +
        " | " + result.winner +
        " | " + end.reason +
        " | " + plies + " plies | " + durationMs + " ms"
    );
    return result;
}

async function main() {
    const opponentLabel = "V25-LatestBase";
    const selfLabel = "V26-TypedArrayTT";
    const totals = { [selfLabel]: freshStats(), [opponentLabel]: freshStats() };
    const games = [];

    try {
        const openingKeys = OPENINGS.map((opening) => buildOpening(opening).position.positionKey());
        assert.equal(new Set(openingKeys).size, OPENINGS.length, "Duplicate opening positions");
        assert.equal(OPENINGS.length * 2, 12, "Tournament must contain exactly 12 games");

        let gameNumber = 0;
        for (const opening of OPENINGS) {
            gameNumber += 1;
            games.push(await playGame(opening, selfLabel, opponentLabel, gameNumber, totals));
            saveProgress(games, totals);

            gameNumber += 1;
            games.push(await playGame(opening, opponentLabel, selfLabel, gameNumber, totals));
            saveProgress(games, totals);
        }

        assert.equal(games.length, 12, "Tournament did not complete all 12 games");
        assert.ok(totals[selfLabel].moves > 0 && totals[opponentLabel].moves > 0, "Both versions must make moves");
        assert.ok(totals[selfLabel].ponderHits > 0, "Quiet-check version did not register any Ponder hits");
        const summary = saveProgress(games, totals);
        console.log("FINAL SUMMARY " + selfLabel + " vs " + opponentLabel);
        console.log(JSON.stringify(summary, null, 2));
        console.log("Completed 12 games across 6 openings with colors exchanged in every opening. The baseline file is the direct parent build before the V26 typed-array and undo-pool changes.");
    } finally {
        saveProgress(games, totals);
    }
}

main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
});
