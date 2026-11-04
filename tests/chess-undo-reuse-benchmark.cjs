"use strict"; // מפעיל מצב קפדני כדי לזהות שגיאות בקוד המדידה.

/* משווה בין v18 לניסוי מיחזור אובייקטי שחזור בחיפוש מלא ובפעולת make/unmake מבודדת. */

const fs = require("node:fs"); // קורא את קובצי המשחק מהמאגר.
const path = require("node:path"); // בונה נתיבי קבצים תואמים למערכת ההפעלה.
const vm = require("node:vm"); // טוען כל גרסת מנוע לסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מספק שעון מדויק למדידות.

const ROOT = path.join(__dirname, ".."); // שומר את תיקיית השורש של המאגר.
const BASELINE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-v18.html"); // מצביע לגרסת הבסיס.
const CANDIDATE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-UNDO-REUSE-EXPERIMENT.html"); // מצביע לקובץ הניסוי.
const SAMPLES = 9; // קובע תשע מדידות לכל עמדה.
const WARMUPS = 2; // מריץ שתי מדידות חימום.
const UNDO_ITERATIONS = 20000; // קובע כמה מחזורי ביצוע וביטול למדוד בכל דגימה.

function loadApi(file, label) { // טוען את מחלקות המשחק של גרסה אחת.
    const html = fs.readFileSync(file, "utf8"); // קורא את מסמך המשחק.
    const match = html.match(/<script>([\\s\\S]*?)<\\/script>/i); // מאתר את קוד JavaScript המוטמע.
    if (!match) throw new Error("לא נמצא קוד JavaScript בקובץ " + file); // עוצר אם לא נמצא סקריפט.
    const gameModule = { exports: {} }; // יוצר מנגנון ייצוא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק את ממשקי JavaScript הדרושים.
    new vm.Script(match[1], { filename: label + ".js" }); // בודק תחביר.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 20000 }); // טוען את קוד המשחק.
    return gameModule.exports; // מחזיר גישה למחלקות המשחק.
} // מסיים טעינת מנוע.

function parseFen(api, fen) { // יוצר עמדה מתוך FEN.
    const parts = fen.split(" "); // מפריד בין ששת חלקי המחרוזת.
    const position = new api.ChessPosition(); // יוצר עמדה חדשה.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שורות הלוח.
        const row = []; // יוצר שורה ריקה.
        for (const symbol of rank) { // עובר על תווי השורה.
            if (/^[1-8]$/.test(symbol)) { // מזהה משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף משבצות ריקות.
            } else { // מטפל בכלי.
                row.push(symbol); // מוסיף כלי ללוח.
            } // מסיים תו.
        } // מסיים שורה.
        if (row.length !== 8) throw new Error("שורת FEN אינה מלאה"); // מוודא שמונה משבצות.
        return row; // מחזיר שורה.
    }); // מסיים את הלוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד EP.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לבנות hash לפי הלוח.
    return position; // מחזיר עמדה מוכנה.
} // מסיים פענוח FEN.

function runSearch(api, fen) { // מודד חיפוש מלא בעומק שלוש.
    const position = parseFen(api, fen); // טוען עמדה חדשה.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע חיפוש.
    const start = performance.now(); // מתחיל מדידה.
    const result = engine.search(position); // מפעיל חיפוש.
    return { elapsed: performance.now() - start, move: result[0] ? api.ChessSearchEngine.moveKey(result[0]) : null, score: result[1], depth: result[2], nodes: result[3] }; // מחזיר זמן ותוצאת חיפוש.
} // מסיים חיפוש מלא.

function runUndo(api, fen) { // מודד ביצוע וביטול של מהלכים עם אובייקט שחזור חוזר.
    const position = parseFen(api, fen); // טוען עמדה קבועה.
    const moves = position.generateAllLegalMoves(); // מייצר רשימת מהלכים חוקיים פעם אחת.
    const buffer = {}; // יוצר מאגר שחזור אחד לשימוש חוזר בגרסה התומכת.
    let checksum = 0; // שומר נתונים מכל מחזור כדי לצרוך את התוצאה.
    const start = performance.now(); // מתחיל מדידה.
    for (let index = 0; index < UNDO_ITERATIONS; index += 1) { // חוזר על מחזורי מהלכים קבועים.
        const move = moves[index % moves.length]; // בוחר מהלך חוקי אחר מתוך הרשימה.
        const undo = position.makeMove(move, buffer); // מבצע את המהלך; v18 מתעלמת מהמאגר והניסוי משתמש בו.
        checksum += undo.piece.charCodeAt(0); // קורא שדה שחזור כדי שהתוצאה תהיה בשימוש.
        position.unmakeMove(move, undo); // מחזיר את העמדה למצבה המקורי.
    } // מסיים את כל מחזורי הביצוע והביטול.
    return { elapsed: performance.now() - start, checksum, moves: moves.length }; // מחזיר זמן, checksum ומספר מהלכים.
} // מסיים מדידת make/unmake.

function median(values) { // מחשב חציון זמנים.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של המדידות.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר ערך אמצעי.
} // מסיים חישוב חציון.

const baseline = loadApi(BASELINE_FILE, "v18-baseline"); // טוען את v18.
const candidate = loadApi(CANDIDATE_FILE, "undo-reuse-candidate"); // טוען את גרסת הניסוי.

const positions = [ // מגדיר ארבע עמדות מגוונות.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // פתיחה רגילה.
    { name: "Kiwipete", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1" }, // עמדה צפופה.
    { name: "סיום חיילים", fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1" }, // סיום דליל.
    { name: "אמצע משחק", fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10" }, // עמדה צפופה עם כלים פעילים.
]; // מסיים רשימת עמדות.

const report = []; // אוסף תוצאות.
for (const position of positions) { // מודד כל עמדה.
    for (let warmup = 0; warmup < WARMUPS; warmup += 1) { // מבצע חימום.
        runSearch(baseline, position.fen); // מחמם חיפוש v18.
        runSearch(candidate, position.fen); // מחמם חיפוש הניסוי.
        runUndo(baseline, position.fen); // מחמם make/unmake של v18.
        runUndo(candidate, position.fen); // מחמם make/unmake של הניסוי.
    } // מסיים חימום.
    const baseSearch = []; // שומר זמני חיפוש v18.
    const candidateSearch = []; // שומר זמני חיפוש הניסוי.
    const baseUndo = []; // שומר זמני שחזור v18.
    const candidateUndo = []; // שומר זמני שחזור הניסוי.
    let signature = null; // שומר חתימת תוצאת חיפוש.
    for (let sample = 0; sample < SAMPLES; sample += 1) { // מריץ תשע דגימות.
        const order = sample % 2 === 0 ? ["baseline", "candidate"] : ["candidate", "baseline"]; // מחליף את סדר הגרסאות.
        const results = {}; // שומר תוצאות חיפוש.
        for (const name of order) { // מריץ כל גרסה.
            const api = name === "baseline" ? baseline : candidate; // בוחר מנוע.
            results[name] = runSearch(api, position.fen); // מודד חיפוש.
            const undoResult = runUndo(api, position.fen); // מודד מחזורי make/unmake.
            if (name === "baseline") baseUndo.push(undoResult.elapsed); // שומר זמן שחזור בסיס.
            else candidateUndo.push(undoResult.elapsed); // שומר זמן שחזור מועמד.
        } // מסיים הרצת שתי הגרסאות.
        const baseSignature = [results.baseline.move, results.baseline.score, results.baseline.depth, results.baseline.nodes]; // חותם את תוצאת v18.
        const candidateSignature = [results.candidate.move, results.candidate.score, results.candidate.depth, results.candidate.nodes]; // חותם את תוצאת הניסוי.
        if (JSON.stringify(baseSignature) !== JSON.stringify(candidateSignature)) throw new Error("תוצאות החיפוש השתנו בעמדה " + position.name); // עוצר אם המהלך, הציון, העומק או הצמתים השתנו.
        if (signature && JSON.stringify(signature) !== JSON.stringify(baseSignature)) throw new Error("תוצאת v18 אינה יציבה בעמדה " + position.name); // מוודא חיפוש דטרמיניסטי.
        signature = baseSignature; // שומר חתימת ייחוס.
        baseSearch.push(results.baseline.elapsed); // שומר זמן חיפוש בסיס.
        candidateSearch.push(results.candidate.elapsed); // שומר זמן חיפוש מועמד.
    } // מסיים דגימות.
    const baseSearchMedian = median(baseSearch); // מחשב חציון זמן חיפוש בסיס.
    const candidateSearchMedian = median(candidateSearch); // מחשב חציון זמן חיפוש מועמד.
    const baseUndoMedian = median(baseUndo); // מחשב חציון זמן שחזור בסיס.
    const candidateUndoMedian = median(candidateUndo); // מחשב חציון זמן שחזור מועמד.
    report.push({ position: position.name, moveCode: signature[0], score: signature[1], nodes: signature[3], fullSearch: { baselineMedianMs: Number(baseSearchMedian.toFixed(3)), candidateMedianMs: Number(candidateSearchMedian.toFixed(3)), improvementPercent: Number(((baseSearchMedian - candidateSearchMedian) / baseSearchMedian * 100).toFixed(2)) }, makeUnmake: { baselineMedianMs: Number(baseUndoMedian.toFixed(3)), candidateMedianMs: Number(candidateUndoMedian.toFixed(3)), improvementPercent: Number(((baseUndoMedian - candidateUndoMedian) / baseUndoMedian * 100).toFixed(2)) } }); // מוסיף תוצאות השוואה.
} // מסיים מדידת העמדות.

console.log(JSON.stringify({ samples: SAMPLES, warmups: WARMUPS, undoIterations: UNDO_ITERATIONS, positions: report }, null, 2)); // מדפיס דוח JSON.
