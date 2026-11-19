"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");

const html = fs.readFileSync(path.join(__dirname, "..", "site", "index.html"), "utf8");
const engineMatch = html.match(/<script id="engine-source">([\s\S]*?)<\/script>/);
const workerMatch = html.match(/const workerSource = engineSource \+ \`([\s\S]*?)\`;/);

assert.ok(engineMatch, "Missing chess engine source");
assert.ok(workerMatch, "Missing Worker source");

const messages = [];
const self = {
  onmessage: null,
  postMessage(message) { messages.push(message); }
};

const context = vm.createContext({
  self,
  console,
  performance,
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
  RangeError,
  JSON,
  Promise,
  setTimeout,
  clearTimeout
});

const workerCode = engineMatch[1] + "\n" + workerMatch[1];
new vm.Script(workerCode, { filename: "v31-ponder-worker.js" });
vm.runInContext(workerCode, context, { timeout: 30000 });

const perft = vm.runInContext(
  "(() => { const p = new ChessPositionX88(START_FEN); return [1,2,3,4].map(d => p.perft(d)); })()",
  context
);
assert.deepEqual(Array.from(perft), [20, 400, 8902, 197281], "Starting-position Perft regression");

const kiwipete = vm.runInContext(
  "(() => { const p = new ChessPositionX88('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'); return [1,2,3].map(d => p.perft(d)); })()",
  context
);
assert.deepEqual(Array.from(kiwipete), [48, 2039, 97862], "Kiwipete Perft regression");

const resume = vm.runInContext(
  "(() => {" +
  "const coldPosition = new ChessPositionX88(START_FEN);" +
  "const cold = new ChessSearchEngineX88(0, 4);" +
  "const coldResult = cold.search(coldPosition);" +
  "const warmPosition = new ChessPositionX88(START_FEN);" +
  "const warm = new ChessSearchEngineX88(0, 2);" +
  "const first = warm.search(warmPosition);" +
  "warm.maxDepth = 4;" +
  "const continued = warm.search(warmPosition, null, true);" +
  "return { coldMove: coldResult.uci, coldScore: coldResult.score, coldDepth: coldResult.depth," +
  " firstDepth: first.depth, continuedMove: continued.uci, continuedScore: continued.score," +
  " continuedDepth: continued.depth, legal: warmPosition.generateLegalMoves().includes(continued.move)," +
  " restored: warmPosition.toFEN() === START_FEN };" +
  "})()",
  context
);
assert.equal(resume.coldDepth, 4, "Cold search did not reach depth 4");
assert.equal(resume.firstDepth, 2, "Initial partial search did not reach depth 2");
assert.equal(resume.continuedDepth, 4, "Resumed search did not continue to depth 4");
assert.equal(resume.continuedMove, resume.coldMove, "Resumed search changed the depth-4 best move");
assert.equal(resume.continuedScore, resume.coldScore, "Resumed search changed the depth-4 score");
assert.ok(resume.legal, "Resumed search returned an illegal move");
assert.ok(resume.restored, "Search changed the original position");

const startFen = vm.runInContext("START_FEN", context);
const afterA2A3 = vm.runInContext(
  "(() => { const p = new ChessPositionX88(START_FEN);" +
  "const m = p.generateLegalMoves().find(x => ChessPositionX88.moveToUci(x) === 'a2a3');" +
  "if (m === undefined) throw new Error('a2a3 not found'); p.makeMove(m); return p.toFEN(); })()",
  context
);

self.onmessage({ data: { type: "ponder", fen: startFen, history: [startFen] } });

async function main() {
  // a2a3 is the first generated quiet move, so wait for its first Ponder slice.
  await new Promise(resolve => setTimeout(resolve, 600));

  self.onmessage({
    data: {
      type: "search",
      id: 31,
      fen: afterA2A3,
      timeMs: 120,
      history: [startFen, afterA2A3]
    }
  });

  const response = messages.find(message => message.id === 31);
  assert.ok(response && response.result, "Worker did not return a search result");
  assert.equal(response.result.ponderUsed, true, "Worker did not reuse the prepared branch");
  assert.ok(response.result.preparedDepth >= 1, "Ponder did not complete an initial search depth");

  context.testFen = afterA2A3;
  context.testMove = response.result.move;
  const legal = vm.runInContext(
    "new ChessPositionX88(testFen).generateLegalMoves().includes(testMove)",
    context
  );
  assert.ok(legal, "Ponder search returned an illegal move");

  self.onmessage({ data: { type: "ponder", fen: startFen, history: [startFen] } });
  self.onmessage({ data: { type: "stopPonder" } });
  assert.equal(vm.runInContext("ponderBranches.size", context), 0, "stopPonder did not clear the branch cache");

  console.log("V31 Ponder tests passed");
  console.log(JSON.stringify({
    perftStart: Array.from(perft),
    perftKiwipete: Array.from(kiwipete),
    resume: {
      coldMove: resume.coldMove,
      continuedMove: resume.continuedMove,
      score: resume.continuedScore,
      depth: resume.continuedDepth
    },
    ponder: {
      hit: response.result.ponderUsed,
      preparedDepth: response.result.preparedDepth,
      preparedNodes: response.result.preparedNodes,
      returnedMove: vm.runInContext("ChessPositionX88.moveToUci(testMove)", context)
    }
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
