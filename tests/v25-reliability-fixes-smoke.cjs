"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");

const htmlPath = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html");
const html = fs.readFileSync(htmlPath, "utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/i);
assert.ok(match, "Engine script was not found in the HTML file");

function loadApi(performanceObject = performance) {
    const gameModule = { exports: {} };
    const sandbox = {
        module: gameModule,
        exports: gameModule.exports,
        console,
        performance: performanceObject,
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
    new vm.Script(match[1], { filename: "v25-reliability-fixes.js" });
    vm.runInNewContext(match[1], sandbox, { filename: "v25-reliability-fixes.js", timeout: 30000 });
    return gameModule.exports;
}

function testClockBudget() {
    const { ChessGame, ChessClock, COLORS } = loadApi();
    const game = new ChessGame(null);
    game.aiTimeMs = 120000;
    game.state.turn = COLORS.WHITE;
    game.clock = new ChessClock(180, 0);
    game.clock.started = true;
    game.clock.remaining[COLORS.WHITE] = 180000;

    const threeMinuteBudget = game.computerSearchBudgetMs();
    assert.ok(threeMinuteBudget > 0 && threeMinuteBudget < 7000,
        "A 3-minute clock must not permit a 120-second search on every move");

    game.clock.remaining[COLORS.WHITE] = 30000;
    const lowTimeBudget = game.computerSearchBudgetMs();
    assert.ok(lowTimeBudget > 0 && lowTimeBudget < threeMinuteBudget,
        "Search budget must shrink when clock time gets low");

    game.clock = new ChessClock(0, 0);
    assert.equal(game.computerSearchBudgetMs(), 120000,
        "Untimed games must continue to use the configured difficulty cap");

    game.clock = new ChessClock(180, 5);
    game.clock.started = true;
    game.clock.remaining[COLORS.WHITE] = 180000;
    const incrementBudget = game.computerSearchBudgetMs();
    assert.ok(incrementBudget >= threeMinuteBudget,
        "Increment may increase the allocation, without exceeding the configured cap");
}

function testSavedHistoryResult() {
    const { ChessGame, COLORS } = loadApi();
    const game = new ChessGame(null);
    game.gameMode = "computer";
    game.humanColor = COLORS.BLACK;
    game.aiSide = COLORS.WHITE;
    game.aiRequestId = 17;
    game.aiThinking = true;
    game.history.reviewedPly = 0;
    game.view.renderStatus = () => {};

    const legalMove = game.state.generateAllLegalMoves()[0];
    game.finishComputerSearch(17, legalMove, 4, 1200, 85, false, 0);
    assert.ok(game.pendingComputerResult, "Completed search should be preserved while reviewing history");
    assert.equal(game.aiThinking, false, "Completed search should release the thinking state");

    const pending = game.pendingComputerResult;
    let resumed = null;
    game.history.reviewedPly = null;
    game.finishComputerSearch = (...args) => { resumed = args; };

    assert.equal(game.resumePendingComputerResult(), true,
        "A result for the unchanged live position should resume");
    assert.equal(game.pendingComputerResult, null, "Resumed result must be cleared before dispatch");
    assert.ok(resumed, "Stored move should be passed to the normal result handler");
    assert.equal(resumed[0], 17, "Stored request ID should be preserved");
    assert.equal(resumed[1] && resumed[1].from.row, pending.move.from.row);
}

function testOrderedEmergencyMove() {
    const fakePerformance = {
        calls: 0,
        now() {
            this.calls += 1;
            return this.calls === 1 ? 0 : 50;
        }
    };
    const { ChessPosition, ChessSearchEngine } = loadApi(fakePerformance);
    const position = new ChessPosition();
    const rootMoves = position.generateAllLegalMoves();
    const engine = new ChessSearchEngine(64, new Map([[position.positionKey(), 1]]), 1);

    const e4 = rootMoves.find(move =>
        move.from.row === 6 && move.from.col === 4 &&
        move.to.row === 4 && move.to.col === 4
    );
    assert.ok(e4, "Expected e2-e4 to be legal in the initial position");
    engine.historyHeuristic[ChessSearchEngine.moveCode(e4)] = 15000;

    const expected = engine.orderedMoves(position, rootMoves, null, 0)[0];
    const result = engine.search(position);
    assert.equal(engine.completedDepth, 0,
        "Synthetic clock should interrupt search before depth one completes");
    assert.equal(ChessSearchEngine.moveKey(result[0]), ChessSearchEngine.moveKey(expected),
        "Emergency move must be the top ordered legal move, not generator order");
}

function testNullMoveFailHighBound() {
    const { ChessPosition, ChessSearchEngine } = loadApi();
    const position = new ChessPosition();
    const engine = new ChessSearchEngine(3, new Map(), 0);
    engine.hasNullMoveMaterial = () => true;
    engine.repetitionKey = () => 777;
    engine.pathCounts.set(777, 1);

    const originalNegamax = engine.negamax;
    engine.negamax = function (...args) {
        if (args[5] === false) return -95000;
        return originalNegamax.apply(this, args);
    };

    const legalMoves = position.generateAllLegalMoves();
    const before = position.positionKey();
    const beta = 90000;
    const score = originalNegamax.call(engine, position, 3, 50000, beta, 0, true, legalMoves, 777);
    assert.equal(score, beta,
        "Null-move fail-high must return beta, not an unverified mate score");
    assert.equal(position.positionKey(), before,
        "Null-move board and Zobrist state must be restored after the test");
}

function testLatestFeatureAndPatchMarkers() {
    const { ChessPosition, ChessSearchEngine, ChessGame } = loadApi();
    const engine = new ChessSearchEngine();
    assert.equal(engine.captureHistory.length, 2 * 6 * 64 * 6,
        "Latest Capture History experiment must remain in the updated branch");
    assert.equal(typeof new ChessGame(null).computerSearchBudgetMs, "function",
        "Clock budget allocator must be available on the game controller");
    const position = new ChessPosition();
    assert.ok(position.generateAllLegalMoves().length > 0, "Initial position must remain playable");
}

testClockBudget();
testSavedHistoryResult();
testOrderedEmergencyMove();
testNullMoveFailHighBound();
testLatestFeatureAndPatchMarkers();
process.stdout.write("PASS: 5 reliability smoke tests completed.\n");
