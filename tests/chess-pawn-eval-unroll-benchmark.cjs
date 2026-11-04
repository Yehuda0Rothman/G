"use strict"; // מפעיל מצב קפדני לזיהוי שגיאות בקוד המדידה.
const fs = require("node:fs"); // קורא קבצים.
const path = require("node:path"); // בונה נתיבים.
const vm = require("node:vm"); // טוען כל גרסה בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מודד זמן מדויק.
const ROOT = path.join(__dirname, ".."); // תיקיית המאגר.
const BASE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-v18.html"); // קובץ הבסיס.
const TEST = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-PAWN-EVAL-UNROLL-EXPERIMENT.html"); // קובץ הניסוי.
const SAMPLES = 9; // תשע מדידות.
const WARMUPS = 2; // שתי מדידות חימום.
const EVAL_ITERATIONS = 20000; // עשרים אלף הערכות בכל דגימה.

function load(file, label) { // טוען מחלקות מנוע מתוך קובץ HTML.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ המשחק.
    const start = html.indexOf("<script>") + 8; // מאתר תחילת סקריפט.
    const end = html.indexOf("</script>", start); // מאתר סוף סקריפט.
    if (start < 8 || end < 0) throw new Error("סקריפט חסר בקובץ " + file); // עוצר אם הקוד חסר.
    const code = html.slice(start, end); // חותך את קוד JavaScript.
    const gameModule = { exports: {} }; // מכין מנגנון ייצוא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מכין סביבת הרצה.
    new vm.Script(code, { filename: label + ".js" }); // בודק תחביר.
    vm.runInNewContext(code, sandbox, { filename: label + ".js", timeout: 20000 }); // מריץ את מנוע המשחק.
    return gameModule.exports; // מחזיר מחלקות.
} // מסיים טעינת מנוע.

function parseFen(api, fen) { // טוען עמדה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד חלקי FEN.
    const position = new api.ChessPosition(); // יוצר עמדה.
    position.board = parts[0].split("/").map((rank) => { // מפענח שורות.
        const row = []; // יוצר שורה.
        for (const symbol of rank) { // עובר על תווי השורה.
            if (/^[1-8]$/.test(symbol)) { // מזהה משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף משבצות ריקות.
            } else { // מטפל בכלי.
                row.push(symbol); // מוסיף כלי.
            } // מסיים תו.
        } // מסיים שורה.
        if (row.length !== 8) throw new Error("שורת FEN אינה מלאה"); // בודק שמונה משבצות.
        return row; // מחזיר שורה.
    }); // מסיים פענוח לוח.
    position.turn = parts[1]; // קובע צד בתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד EP.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מאפס מפתח Zobrist.
    return position; // מחזיר עמדה.
} // מסיים טעינת FEN.

function runEval(api, fen) { // מודד הערכה סטטית בלבד.
    const position = parseFen(api, fen); // טוען עמדה.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע.
    let checksum = 0; // שומר סכום ציונים.
    const start = performance.now(); // מתחיל מדידה.
    for (let i = 0; i < EVAL_ITERATIONS; i += 1) checksum += engine.evaluate(position); // מריץ הערכות חוזרות.
    return { elapsed: performance.now() - start, checksum }; // מחזיר זמן וציון מצטבר.
} // מסיים מדידת הערכה.

function runSearch(api, fen) { // מודד חיפוש מלא בעומק שלוש.
    const position = parseFen(api, fen); // טוען עמדה חדשה.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע.
    const start = performance.now(); // מתחיל מדידה.
    const result = engine.search(position); // מריץ חיפוש.
    return { elapsed: performance.now() - start, move: result[0] ? api.ChessSearchEngine.moveKey(result[0]) : null, score: result[1], depth: result[2], nodes: result[3] }; // מחזיר חתימת חיפוש.
} // מסיים מדידת חיפוש.

function median(values) { // מחשב חציון.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר ערך אמצעי.
} // מסיים חציון.

const baseline = load(BASE, "v18"); // טוען גרסת בסיס.
const candidate = load(TEST, "pawn-unroll"); // טוען גרסת ניסוי.
const positions = [ // ארבע עמדות מגוונות.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // פתיחה.
    { name: "Kiwipete", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1" }, // עמדה צפופה.
    { name: "סיום חיילים", fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1" }, // סיום.
    { name: "אמצע משחק", fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10" }, // אמצע משחק.
]; // מסיים עמדות.
const report = []; // אוסף תוצאות.
for (const position of positions) { // מודד כל עמדה.
    for (let warmup = 0; warmup < WARMUPS; warmup += 1) { // מבצע חימום.
        runEval(baseline, position.fen); // מחמם הערכה בסיס.
        runEval(candidate, position.fen); // מחמם הערכה מועמד.
        runSearch(baseline, position.fen); // מחמם חיפוש בסיס.
        runSearch(candidate, position.fen); // מחמם חיפוש מועמד.
    } // מסיים חימום.
    const baseEval = []; // שומר זמני הערכה בסיס.
    const candEval = []; // שומר זמני הערכה ניסוי.
    const baseSearch = []; // שומר זמני חיפוש בסיס.
    const candSearch = []; // שומר זמני חיפוש ניסוי.
    let signature = null; // שומר תוצאת חיפוש.
    let baseChecksum = null; // שומר ציון הערכה מצטבר.
    for (let sample = 0; sample < SAMPLES; sample += 1) { // מריץ תשע דגימות.
        const order = sample % 2 === 0 ? ["base", "candidate"] : ["candidate", "base"]; // מחליף סדר ריצה.
        const evals = {}; // שומר הערכות.
        const searches = {}; // שומר חיפושים.
        for (const name of order) { // מריץ את שתי הגרסאות.
            const api = name === "base" ? baseline : candidate; // בוחר מנוע.
            evals[name] = runEval(api, position.fen); // מודד הערכה.
            searches[name] = runSearch(api, position.fen); // מודד חיפוש.
        } // מסיים ריצה.
        if (evals.base.checksum !== evals.candidate.checksum) throw new Error("ציון הערכה שונה ב-" + position.name); // דורש ציון זהה.
        if (baseChecksum !== null && baseChecksum !== evals.base.checksum) throw new Error("ציון הבסיס אינו יציב"); // דורש יציבות בסיס.
        baseChecksum = evals.base.checksum; // שומר ציון ייחוס.
        const baseSig = [searches.base.move, searches.base.score, searches.base.depth, searches.base.nodes]; // בונה חתימת בסיס.
        const candSig = [searches.candidate.move, searches.candidate.score, searches.candidate.depth, searches.candidate.nodes]; // בונה חתימת מועמד.
        if (JSON.stringify(baseSig) !== JSON.stringify(candSig)) throw new Error("תוצאת חיפוש שונה ב-" + position.name); // דורש חיפוש זהה.
        if (signature && JSON.stringify(signature) !== JSON.stringify(baseSig)) throw new Error("חיפוש הבסיס אינו יציב"); // מוודא דטרמיניזם.
        signature = baseSig; // שומר חתימה.
        baseEval.push(evals.base.elapsed); // שומר זמן הערכה בסיס.
        candEval.push(evals.candidate.elapsed); // שומר זמן הערכה מועמד.
        baseSearch.push(searches.base.elapsed); // שומר זמן חיפוש בסיס.
        candSearch.push(searches.candidate.elapsed); // שומר זמן חיפוש מועמד.
    } // מסיים דגימות.
    const be = median(baseEval), ce = median(candEval); // מחשב חציון הערכה.
    const bs = median(baseSearch), cs = median(candSearch); // מחשב חציון חיפוש.
    report.push({ position: position.name, move: signature[0], score: signature[1], nodes: signature[3], evaluation: { baselineMs: Number(be.toFixed(3)), candidateMs: Number(ce.toFixed(3)), improvementPercent: Number(((be - ce) / be * 100).toFixed(2)) }, search: { baselineMs: Number(bs.toFixed(3)), candidateMs: Number(cs.toFixed(3)), improvementPercent: Number(((bs - cs) / bs * 100).toFixed(2)) } }); // שומר תוצאות.
} // מסיים כל העמדות.
console.log(JSON.stringify({ samples: SAMPLES, warmups: WARMUPS, evalIterations: EVAL_ITERATIONS, positions: report }, null, 2)); // מדפיס דוח JSON.
