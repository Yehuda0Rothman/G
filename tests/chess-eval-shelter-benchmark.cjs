"use strict"; // מפעיל מצב קפדני כדי לזהות שגיאות בקוד המדידה.

/* משווה בין v18 לניסוי הסרת פונקציית העזר המקומית בהערכת הגנת המלך. */

const fs = require("node:fs"); // קורא את קובצי המשחק מהמאגר.
const path = require("node:path"); // בונה נתיבי קבצים באופן תואם למערכת ההפעלה.
const vm = require("node:vm"); // מריץ כל גרסת מנוע בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מספק מדידת זמן מדויקת.

const ROOT = path.join(__dirname, ".."); // שומר את תיקיית השורש של המאגר.
const BASELINE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-v18.html"); // מצביע לגרסת הבסיס v18.
const CANDIDATE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-EVAL-SHELTER-EXPERIMENT.html"); // מצביע לקובץ הניסוי.
const SAMPLES = 9; // קובע תשע מדידות לכל עמדה.
const WARMUPS = 2; // מבצע שתי חזרות חימום לפני המדידה.
const EVAL_ITERATIONS = 20000; // קובע כמה הערכות למדוד בכל דגימה.

function loadApi(file, label) { // טוען מחלקות משחק בקונטקסט נפרד.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ המשחק.
    const match = html.match(/<script>([\\s\\S]*?)<\\/script>/i); // מאתר את קוד JavaScript המוטמע בקובץ.
    if (!match) throw new Error("לא נמצא קוד JavaScript בקובץ " + file); // עוצר אם הקובץ אינו מכיל סקריפט.
    const gameModule = { exports: {} }; // מכין מנגנון ייצוא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק לסקריפט את ממשקי JavaScript הנדרשים.
    new vm.Script(match[1], { filename: label + ".js" }); // בודק תחביר.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 20000 }); // מריץ את הסקריפט בבידוד.
    return gameModule.exports; // מחזיר את מחלקות המשחק.
} // מסיים טעינת מנוע.

function parseFen(api, fen) { // טוען עמדה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד לשישה חלקים.
    const position = new api.ChessPosition(); // יוצר עמדה חדשה.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שורות הלוח.
        const row = []; // יוצר שורה חדשה.
        for (const symbol of rank) { // עובר על התווים בשורה.
            if (/^[1-8]$/.test(symbol)) { // מזהה משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף את מספר המשבצות הריקות.
            } else { // מטפל בכלי.
                row.push(symbol); // מוסיף כלי ללוח.
            } // מסיים תו אחד.
        } // מסיים שורה.
        if (row.length !== 8) throw new Error("שורת FEN אינה מלאה"); // מוודא שמונה משבצות בכל שורה.
        return row; // מחזיר את השורה.
    }); // מסיים פענוח שמונה שורות.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // מעדכן זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // ממיר יעד הכאה דרך הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מונה מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לחשב מחדש מפתח עמדה.
    return position; // מחזיר את העמדה.
} // מסיים טעינת FEN.

function runSearch(api, fen) { // מודד חיפוש מלא בעומק שלוש.
    const position = parseFen(api, fen); // טוען עמדה חדשה.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע חיפוש.
    const start = performance.now(); // מתחיל למדוד.
    const result = engine.search(position); // מחפש מהלך.
    return { elapsed: performance.now() - start, move: result[0] ? api.ChessSearchEngine.moveKey(result[0]) : null, score: result[1], depth: result[2], nodes: result[3] }; // מחזיר זמן וחתימת תוצאה.
} // מסיים חיפוש מלא.

function runEvaluate(api, fen) { // מודד הערכת עמדה בלבד ללא חיפוש מהלכים.
    const position = parseFen(api, fen); // טוען עמדה קבועה.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע עם מאגרי הערכה.
    let checksum = 0; // שומר צבירת תוצאות כדי למנוע השמטת חישובים.
    const start = performance.now(); // מתחיל למדוד הערכות.
    for (let i = 0; i < EVAL_ITERATIONS; i += 1) checksum += engine.evaluate(position); // חוזר על הערכת אותה עמדה מספר קבוע של פעמים.
    return { elapsed: performance.now() - start, checksum }; // מחזיר זמן וסכום ציונים.
} // מסיים מדידת הערכה.

function median(values) { // מחשב חציון מדידות.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של הזמנים.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חישוב חציון.

const baseline = loadApi(BASELINE_FILE, "v18-baseline"); // טוען v18.
const candidate = loadApi(CANDIDATE_FILE, "eval-shelter-candidate"); // טוען את הניסוי.

const positions = [ // מגדיר ארבע עמדות מגוונות למדידת ההערכה והחיפוש.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // עמדת פתיחה.
    { name: "Kiwipete", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1" }, // עמדה צפופה עם הצרחות.
    { name: "סיום חיילים", fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1" }, // סיום דליל.
    { name: "אמצע משחק", fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10" }, // עמדה שבה שני המלכים מוגנים.
]; // מסיים רשימת עמדות.

const report = []; // אוסף תוצאות מדידה.
for (const position of positions) { // מודד כל עמדה בנפרד.
    for (let warmup = 0; warmup < WARMUPS; warmup += 1) { // מריץ חימום לשתי הגרסאות.
        runSearch(baseline, position.fen); // מחמם חיפוש v18.
        runSearch(candidate, position.fen); // מחמם חיפוש הניסוי.
        runEvaluate(baseline, position.fen); // מחמם הערכת v18.
        runEvaluate(candidate, position.fen); // מחמם הערכת הניסוי.
    } // מסיים שלב חימום.
    const baselineSearch = []; // שומר זמני חיפוש בסיס.
    const candidateSearch = []; // שומר זמני חיפוש ניסוי.
    const baselineEval = []; // שומר זמני הערכה בסיס.
    const candidateEval = []; // שומר זמני הערכה ניסוי.
    let signature = null; // שומר תוצאת חיפוש ייחוס.
    for (let sample = 0; sample < SAMPLES; sample += 1) { // מריץ תשע דגימות.
        const order = sample % 2 === 0 ? ["baseline", "candidate"] : ["candidate", "baseline"]; // מחליף את סדר הריצה בין הגרסאות.
        const results = {}; // שומר תוצאות חיפוש.
        for (const name of order) { // מריץ את הגרסאות בסדר שנקבע.
            const api = name === "baseline" ? baseline : candidate; // בוחר מנוע.
            results[name] = runSearch(api, position.fen); // מודד חיפוש מלא.
            const evalResult = runEvaluate(api, position.fen); // מודד הערכה בלבד.
            if (name === "baseline") baselineEval.push(evalResult.elapsed); // שומר זמן הערכה בסיס.
            else candidateEval.push(evalResult.elapsed); // שומר זמן הערכה ניסוי.
            if (name === "baseline") { if (signature && evalResult.checksum !== signature.evalChecksum) throw new Error("הערכת v18 אינה יציבה"); } // מוודא שציון ההערכה של הבסיס אינו משתנה.
            else if (signature && evalResult.checksum !== signature.candidateEvalChecksum) throw new Error("הערכת הניסוי אינה יציבה"); // מוודא שציון ההערכה של הניסוי אינו משתנה.
            results[name].evalChecksum = evalResult.checksum; // שומר checksum להערכת העמדה.
        } // מסיים הרצת שתי גרסאות.
        const baseSignature = [results.baseline.move, results.baseline.score, results.baseline.depth, results.baseline.nodes]; // חותם את תוצאת v18.
        const candidateSignature = [results.candidate.move, results.candidate.score, results.candidate.depth, results.candidate.nodes]; // חותם את תוצאת הניסוי.
        if (JSON.stringify(baseSignature) !== JSON.stringify(candidateSignature)) throw new Error("תוצאות החיפוש השתנו בעמדה " + position.name); // עוצר אם המהלך, הציון, העומק או מספר הצמתים השתנו.
        if (results.baseline.evalChecksum !== results.candidate.evalChecksum) throw new Error("הערכת העמדה השתנתה בעמדה " + position.name); // דורש שוויון בציון ההערכה לאורך כל החזרות.
        if (signature && (signature.move !== results.baseline.move || signature.score !== results.baseline.score || signature.nodes !== results.baseline.nodes)) throw new Error("חיפוש הבסיס אינו יציב"); // מוודא יציבות של תוצאות v18.
        signature = { move: results.baseline.move, score: results.baseline.score, nodes: results.baseline.nodes, evalChecksum: results.baseline.evalChecksum, candidateEvalChecksum: results.candidate.evalChecksum }; // שומר ערכי ייחוס לדגימה הבאה.
        baselineSearch.push(results.baseline.elapsed); // שומר זמן חיפוש v18.
        candidateSearch.push(results.candidate.elapsed); // שומר זמן חיפוש ניסוי.
    } // מסיים את הדגימות.
    const baseSearchMedian = median(baselineSearch); // מחשב חציון זמן חיפוש בסיס.
    const candidateSearchMedian = median(candidateSearch); // מחשב חציון זמן חיפוש ניסוי.
    const baseEvalMedian = median(baselineEval); // מחשב חציון זמן הערכה בסיס.
    const candidateEvalMedian = median(candidateEval); // מחשב חציון זמן הערכה ניסוי.
    report.push({ position: position.name, move: signature.move, score: signature.score, nodes: signature.nodes, evaluation: { baselineMedianMs: Number(baseEvalMedian.toFixed(3)), candidateMedianMs: Number(candidateEvalMedian.toFixed(3)), improvementPercent: Number(((baseEvalMedian - candidateEvalMedian) / baseEvalMedian * 100).toFixed(2)) }, fullSearch: { baselineMedianMs: Number(baseSearchMedian.toFixed(3)), candidateMedianMs: Number(candidateSearchMedian.toFixed(3)), improvementPercent: Number(((baseSearchMedian - candidateSearchMedian) / baseSearchMedian * 100).toFixed(2)) } }); // מוסיף שורה לדוח.
} // מסיים מדידת כל העמדות.

console.log(JSON.stringify({ samples: SAMPLES, warmups: WARMUPS, evaluationIterations: EVAL_ITERATIONS, positions: report }, null, 2)); // מדפיס את הדוח המלא.
