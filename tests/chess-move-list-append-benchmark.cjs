"use strict"; // מפעיל מצב קפדני כדי לזהות שגיאות בקוד המדידה.

/* משווה בין v18 לניסוי הוספת מהלכים בלולאה במקום spread. */

const fs = require("node:fs"); // קורא קבצים.
const path = require("node:path"); // בונה נתיבים.
const vm = require("node:vm"); // טוען מחלקות בסביבות מבודדות.
const { performance } = require("node:perf_hooks"); // מודד זמני ריצה.

const ROOT = path.join(__dirname, ".."); // שומר את תיקיית המאגר.
const BASELINE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-v18.html"); // מגדיר את v18 כבסיס.
const CANDIDATE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-MOVE-LIST-APPEND-EXPERIMENT.html"); // מגדיר את קובץ הניסוי.
const SAMPLES = 9; // קובע תשע מדידות לכל עמדה.
const WARMUPS = 2; // קובע שתי מדידות חימום.
const GENERATION_ITERATIONS = 12000; // קובע מספר חזרות למדידת יצירת מהלכים.

function loadApi(file, label) { // טוען מחלקות שחמט של גרסה אחת.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ המשחק.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // מאתר את קוד JavaScript המוטמע.
    if (!match) throw new Error("לא נמצא קוד JavaScript בקובץ " + file); // עוצר כאשר לא נמצא סקריפט.
    const gameModule = { exports: {} }; // מכין מנגנון ייצוא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק ממשקי JavaScript.
    new vm.Script(match[1], { filename: label + ".js" }); // בודק תחביר.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 20000 }); // טוען את המחלקות.
    return gameModule.exports; // מחזיר את ממשק המשחק.
} // מסיים טעינת גרסה.

function parseFen(api, fen) { // טוען עמדת שחמט ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד לשישה חלקים.
    const position = new api.ChessPosition(); // יוצר עמדה חדשה.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה השורות.
        const row = []; // יוצר שורה.
        for (const symbol of rank) { // עובר על כל תו.
            if (/^[1-8]$/.test(symbol)) { // בודק אם התו מייצג משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף משבצות ריקות.
            } else { // מטפל בתו של כלי.
                row.push(symbol); // מוסיף את הכלי.
            } // מסיים תו.
        } // מסיים שורה.
        if (row.length !== 8) throw new Error("שורת FEN אינה מלאה"); // מוודא שמונה משבצות.
        return row; // מחזיר שורה.
    }); // מסיים פענוח לוח.
    position.turn = parts[1]; // קובע צד בתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד EP.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לחשב מפתח מחדש.
    return position; // מחזיר את העמדה.
} // מסיים טעינת FEN.

function moveKey(move) { // מקודד מהלך לצורך השוואה.
    return api.ChessSearchEngine.moveKey(move); // משתמש בקידוד הקבוע של המנוע.
} // מסיים קידוד מהלך.

function runGeneration(api, fen) { // מודד יצירת רשימות מלאות וטקטיות.
    const position = parseFen(api, fen); // טוען עמדה קבועה.
    let checksum = 0; // צובר מספר כדי לוודא שהרשימות נצרכות.
    const start = performance.now(); // מתחיל מדידה.
    for (let i = 0; i < GENERATION_ITERATIONS; i += 1) { // חוזר על יצירת מהלכים.
        const moves = position.generateAllLegalMoves(); // מייצר מהלכים מלאים.
        const tactical = position.generateAllLegalMoves(true); // מייצר מהלכים טקטיים.
        checksum += moves.length * 31 + tactical.length; // משתמש במספר המהלכים משתי הרשימות.
    } // מסיים לולאת מדידה.
    return { elapsed: performance.now() - start, checksum }; // מחזיר זמן ו-checksum.
} // מסיים מדידת יצירת מהלכים.

function runSearch(api, fen) { // מודד חיפוש מלא בעומק שלוש.
    const position = parseFen(api, fen); // טוען עמדה חדשה.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע.
    const start = performance.now(); // מתחיל מדידה.
    const result = engine.search(position); // מריץ חיפוש.
    return { elapsed: performance.now() - start, move: result[0] ? api.ChessSearchEngine.moveKey(result[0]) : null, score: result[1], depth: result[2], nodes: result[3] }; // מחזיר תוצאה וזמן.
} // מסיים חיפוש.

function median(values) { // מחשב חציון.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של המדידות.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חציון.

const baseline = loadApi(BASELINE_FILE, "v18-baseline"); // טוען v18.
const candidate = loadApi(CANDIDATE_FILE, "append-loop-candidate"); // טוען את הניסוי.

const positions = [ // מגדיר ארבע עמדות.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // פתיחה.
    { name: "Kiwipete", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1" }, // עמדה צפופה.
    { name: "סיום חיילים", fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1" }, // סיום חיילים.
    { name: "אמצע משחק", fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10" }, // אמצע משחק.
]; // מסיים את רשימת העמדות.

const report = []; // אוסף דוחות.
for (const position of positions) { // מודד כל עמדה.
    for (let warmup = 0; warmup < WARMUPS; warmup += 1) { // מריץ חימום.
        runGeneration(baseline, position.fen); // מחמם יצירת מהלכים בסיס.
        runGeneration(candidate, position.fen); // מחמם יצירת מהלכים ניסוי.
        runSearch(baseline, position.fen); // מחמם חיפוש בסיס.
        runSearch(candidate, position.fen); // מחמם חיפוש ניסוי.
    } // מסיים חימום.
    const generationBase = []; // שומר זמני יצירה לבסיס.
    const generationCandidate = []; // שומר זמני יצירה לניסוי.
    const searchBase = []; // שומר זמני חיפוש לבסיס.
    const searchCandidate = []; // שומר זמני חיפוש לניסוי.
    let signature = null; // שומר תוצאת חיפוש ייחוס.
    let checksum = null; // שומר checksum של יצירת מהלכים.
    for (let sample = 0; sample < SAMPLES; sample += 1) { // מריץ תשע דגימות.
        const order = sample % 2 === 0 ? ["baseline", "candidate"] : ["candidate", "baseline"]; // מחליף סדר ריצה.
        const results = {}; // שומר תוצאות לדגימה.
        const generations = {}; // שומר זמני יצירה.
        for (const name of order) { // מריץ שתי גרסאות.
            const api = name === "baseline" ? baseline : candidate; // בוחר API.
            generations[name] = runGeneration(api, position.fen); // מודד יצירת רשימות.
            results[name] = runSearch(api, position.fen); // מודד חיפוש מלא.
        } // מסיים ריצה.
        if (generations.baseline.checksum !== generations.candidate.checksum) throw new Error("מספר המהלכים השתנה בעמדה " + position.name); // דורש שמספר המהלכים זהה.
        if (checksum !== null && checksum !== generations.baseline.checksum) throw new Error("יצירת המהלכים בבסיס אינה יציבה"); // בודק יציבות v18.
        checksum = generations.baseline.checksum; // שומר checksum.
        const baseSignature = [results.baseline.move, results.baseline.score, results.baseline.depth, results.baseline.nodes]; // חותם תוצאת בסיס.
        const candidateSignature = [results.candidate.move, results.candidate.score, results.candidate.depth, results.candidate.nodes]; // חותם תוצאת מועמד.
        if (JSON.stringify(baseSignature) !== JSON.stringify(candidateSignature)) throw new Error("תוצאת החיפוש השתנתה בעמדה " + position.name); // מונע שינוי בתוצאת המשחק.
        if (signature && JSON.stringify(signature) !== JSON.stringify(baseSignature)) throw new Error("תוצאת הבסיס אינה דטרמיניסטית"); // דורש יציבות בין דגימות.
        signature = baseSignature; // שומר חתימה.
        generationBase.push(generations.baseline.elapsed); // שומר זמן יצירה בסיס.
        generationCandidate.push(generations.candidate.elapsed); // שומר זמן יצירה ניסוי.
        searchBase.push(results.baseline.elapsed); // שומר זמן חיפוש בסיס.
        searchCandidate.push(results.candidate.elapsed); // שומר זמן חיפוש מועמד.
    } // מסיים דגימות.
    const gb = median(generationBase), gc = median(generationCandidate); // מחשב חציוני יצירה.
    const sb = median(searchBase), sc = median(searchCandidate); // מחשב חציוני חיפוש.
    report.push({ position: position.name, move: signature[0], score: signature[1], nodes: signature[3], generation: { baselineMedianMs: Number(gb.toFixed(3)), candidateMedianMs: Number(gc.toFixed(3)), improvementPercent: Number(((gb - gc) / gb * 100).toFixed(2)) }, search: { baselineMedianMs: Number(sb.toFixed(3)), candidateMedianMs: Number(sc.toFixed(3)), improvementPercent: Number(((sb - sc) / sb * 100).toFixed(2)) } }); // מוסיף דוח.
} // מסיים מדידת עמדות.

console.log(JSON.stringify({ samples: SAMPLES, warmups: WARMUPS, generationIterations: GENERATION_ITERATIONS, positions: report }, null, 2)); // מדפיס דוח.
