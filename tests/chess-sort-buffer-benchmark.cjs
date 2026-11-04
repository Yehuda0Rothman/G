"use strict"; // מפעיל מצב קפדני כדי לזהות שגיאות בקוד המדידה.

/* משווה בין v18 לניסוי מיחזור מאגרי המיון; המדידה מפרידה בין חיפוש מלא לבין עלות המיון עצמה. */

const fs = require("node:fs"); // קורא את קובצי ה-HTML מהמאגר.
const path = require("node:path"); // בונה נתיבי קבצים באופן שתואם למערכת ההפעלה.
const vm = require("node:vm"); // מריץ כל גרסת מנוע בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מספק שעון מדויק למדידות ביצועים.

const ROOT = path.join(__dirname, ".."); // שומר את תיקיית השורש של המאגר.
const BASELINE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-v18.html"); // מצביע לגרסת הבסיס v18.
const CANDIDATE_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-SORT-BUFFER-EXPERIMENT.html"); // מצביע לקובץ הניסוי החדש.
const SAMPLES = 9; // קובע תשע מדידות לכל מקרה כדי להפחית השפעה של מדידה בודדת.
const WARMUPS = 2; // מריץ שתי חזרות חימום שאינן נכללות בתוצאות.
const SORT_ITERATIONS = 6000; // קובע כמה פעמים למדוד את מיון המהלכים לבדו בכל דגימה.

function loadApi(file, label) { // טוען את מחלקות המשחק בקונטקסט נפרד לכל גרסה.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ המשחק כטקסט UTF-8.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // מאתר את קוד JavaScript שמוטמע במסמך.
    if (!match) throw new Error("לא נמצא קוד JavaScript בקובץ " + file); // עוצר אם קובץ המשחק אינו מכיל סקריפט.
    const gameModule = { exports: {} }; // מכין מנגנון ייצוא למחלקות.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק לסקריפט את ממשקי JavaScript הדרושים.
    new vm.Script(match[1], { filename: label + ".js" }); // בודק תחביר לפני הרצת קוד הגרסה.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 20000 }); // מפעיל את קוד המשחק בסביבה המבודדת.
    return gameModule.exports; // מחזיר גישה למחלקות המשחק ולמנוע.
} // מסיים טעינת גרסת מנוע.

function parseFen(api, fen) { // ממיר מחרוזת FEN למצב משחק של הגרסה שנבדקת.
    const parts = fen.split(" "); // מפריד בין ששת חלקי מחרוזת FEN.
    const position = new api.ChessPosition(); // יוצר עמדת שחמט חדשה.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // מכין שורה חדשה.
        for (const symbol of rank) { // עובר על התווים בשורה.
            if (/^[1-8]$/.test(symbol)) { // מזהה מספר משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף את המשבצות הריקות.
            } else { // מטפל בתו שמייצג כלי.
                row.push(symbol); // מוסיף את הכלי ללוח.
            } // מסיים פענוח תו אחד.
        } // מסיים פענוח שורה.
        if (row.length !== 8) throw new Error("שורת FEN אינה מכילה שמונה משבצות"); // מוודא שכל שורה מלאה.
        return row; // מחזיר את השורה שפוענחה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // ממיר יעד הכאה דרך הילוכו למיקום בלוח.
    position.halfmoveClock = Number(parts[4]); // קובע את מונה חצי-המהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע את מספר המהלך המלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מיקום מלכים.
    position._zobristValid = false; // מבקש לחשב מחדש את מפתח Zobrist לפי הלוח החדש.
    return position; // מחזיר עמדה מוכנה לחיפוש.
} // מסיים פענוח FEN.

function uci(move) { // ממיר מהלך לסימון UCI לצורך השוואת תוצאות בין הגרסאות.
    if (!move) return null; // מחזיר null אם לא נבחר מהלך.
    const files = "abcdefgh"; // מגדיר את שמות העמודות.
    return files[move.from.col] + (8 - move.from.row) + files[move.to.col] + (8 - move.to.row) + (move.promotion || ""); // מחבר מוצא, יעד והכתרה אם קיימת.
} // מסיים המרת מהלך.

function runSearch(api, fen) { // מריץ חיפוש מלא בעומק שלוש ומחזיר תוצאה וזמן חיצוני.
    const position = parseFen(api, fen); // טוען עמדה חדשה כדי שכל דגימה תתחיל מאותו מצב.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע חיפוש בעומק זהה לשתי הגרסאות.
    const start = performance.now(); // מודד את רגע תחילת החיפוש.
    const result = engine.search(position); // מחפש את המהלך הטוב ביותר.
    const elapsed = performance.now() - start; // מודד את זמן החיפוש מבחוץ.
    return { elapsed, move: uci(result[0]), score: result[1], depth: result[2], nodes: result[3] }; // מחזיר זמן, מהלך, ציון, עומק וצמתים.
} // מסיים חיפוש מלא.

function runSort(api, fen) { // מודד שוב ושוב את orderedMoves ללא חיפוש מלא.
    const position = parseFen(api, fen); // טוען עמדה קבועה למדידת המיון.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע עם מאגרי עבודה משלו.
    const moves = position.generateAllLegalMoves(); // מייצר פעם אחת את רשימת המהלכים החוקיים.
    let checksum = 0; // שומר תוצאה קטנה כדי לוודא שכל תוצאות המיון נצרכות.
    const start = performance.now(); // מתחיל למדוד את פעולת המיון בלבד.
    for (let index = 0; index < SORT_ITERATIONS; index += 1) { // חוזר על אותה פעולת מיון מספר קבוע של פעמים.
        const ordered = engine.orderedMoves(position, moves, null, 0); // ממיין באמצעות המימוש של הגרסה הנוכחית.
        const first = ordered[0]; // קורא את המהלך בעל העדיפות הגבוהה ביותר.
        checksum += first ? first.from.row * 64 + first.from.col * 8 + first.to.row : 0; // צובר ערך מהמהלך הראשון כדי להשתמש בתוצאה.
    } // מסיים את כל איטרציות המיון.
    return { elapsed: performance.now() - start, checksum, moveCount: moves.length }; // מחזיר זמן, checksum ומספר מהלכים.
} // מסיים מדידת מיון.

function median(values) { // מחשב חציון כדי לצמצם השפעה של חריגות במדידה.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של זמני המדידה.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חישוב חציון.

const baseline = loadApi(BASELINE_FILE, "v18-baseline"); // טוען את גרסת הבסיס.
const candidate = loadApi(CANDIDATE_FILE, "sort-buffer-candidate"); // טוען את גרסת הניסוי.

const positions = [ // מגדיר ארבע עמדות שמכסות פתיחה, אמצע משחק, סיום ועמדה טקטית.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // מודד עמדה רגילה עם 20 מהלכים חוקיים.
    { name: "Kiwipete", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1" }, // מודד עמדה צפופה עם הצרחות וריבוי מהלכים.
    { name: "סיום חיילים", fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1" }, // מודד עמדה דלילה בסיום.
    { name: "אמצע משחק", fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10" }, // מודד עמדה צפופה עם כלים פעילים.
]; // מסיים רשימת עמדות המבחן.

const report = []; // אוסף את תוצאות המדידה לכל עמדה.
for (const position of positions) { // מודד כל עמדה בנפרד.
    for (let warmup = 0; warmup < WARMUPS; warmup += 1) { // מריץ חימום בשתי הגרסאות לפני המדידה.
        runSearch(baseline, position.fen); // מחמם את מנוע הבסיס.
        runSearch(candidate, position.fen); // מחמם את מנוע הניסוי.
        runSort(baseline, position.fen); // מחמם את מיון הבסיס.
        runSort(candidate, position.fen); // מחמם את מיון הניסוי.
    } // מסיים את שלב החימום.
    const baselineSearchTimes = []; // שומר זמני חיפוש של v18.
    const candidateSearchTimes = []; // שומר זמני חיפוש של הניסוי.
    const baselineSortTimes = []; // שומר זמני מיון של v18.
    const candidateSortTimes = []; // שומר זמני מיון של הניסוי.
    let signature = null; // שומר תוצאת חיפוש ייחוס להשוואת זהות.
    for (let sample = 0; sample < SAMPLES; sample += 1) { // מריץ את מספר הדגימות שהוגדר.
        const order = sample % 2 === 0 ? ["baseline", "candidate"] : ["candidate", "baseline"]; // מחליף מי נמדד ראשון כדי לא להעדיף גרסה באופן עקבי.
        const results = {}; // שומר תוצאות של שתי הגרסאות בדגימה הנוכחית.
        for (const name of order) { // מריץ כל גרסה בסדר שהוגרל מראש באופן דטרמיניסטי.
            const api = name === "baseline" ? baseline : candidate; // בוחר את מחלקות הגרסה המתאימה.
            results[name] = runSearch(api, position.fen); // מבצע חיפוש מלא.
            const sortResult = runSort(api, position.fen); // מודד גם את מיון המהלכים בלבד.
            if (name === "baseline") baselineSortTimes.push(sortResult.elapsed); // שומר זמן מיון של v18.
            else candidateSortTimes.push(sortResult.elapsed); // שומר זמן מיון של הניסוי.
        } // מסיים הרצת שתי הגרסאות.
        const currentSignature = [results.baseline.move, results.baseline.score, results.baseline.depth, results.baseline.nodes]; // מרכיב חתימה מתוצאת החיפוש של v18.
        const candidateSignature = [results.candidate.move, results.candidate.score, results.candidate.depth, results.candidate.nodes]; // מרכיב חתימה מתוצאת החיפוש של הניסוי.
        if (JSON.stringify(currentSignature) !== JSON.stringify(candidateSignature)) throw new Error("תוצאות החיפוש השתנו בעמדה " + position.name + ": " + JSON.stringify({ currentSignature, candidateSignature })); // עוצר אם שינוי מיון השפיע על המהלך, הציון או מספר הצמתים.
        if (signature && JSON.stringify(signature) !== JSON.stringify(currentSignature)) throw new Error("חיפוש v18 אינו דטרמיניסטי בעמדה " + position.name); // מוודא שגם תוצאות הבסיס יציבות בין הדגימות.
        signature = currentSignature; // שומר חתימה להשוואה בדגימה הבאה.
        baselineSearchTimes.push(results.baseline.elapsed); // שומר את זמן החיפוש של v18.
        candidateSearchTimes.push(results.candidate.elapsed); // שומר את זמן החיפוש של הניסוי.
    } // מסיים את כל דגימות ההשוואה.
    const baselineSearchMedian = median(baselineSearchTimes); // מחשב חציון זמן החיפוש של v18.
    const candidateSearchMedian = median(candidateSearchTimes); // מחשב חציון זמן החיפוש של הניסוי.
    const baselineSortMedian = median(baselineSortTimes); // מחשב חציון זמן המיון של v18.
    const candidateSortMedian = median(candidateSortTimes); // מחשב חציון זמן המיון של הניסוי.
    report.push({ // מוסיף דוח השוואה עבור העמדה הנוכחית.
        position: position.name, // מציין איזו עמדה נמדדה.
        move: signature[0], // מציג את המהלך שנבחר בשתי הגרסאות.
        score: signature[1], // מציג את ציון החיפוש הזהה.
        nodes: signature[3], // מציג את מספר הצמתים הזהה.
        fullSearch: { baselineMedianMs: Number(baselineSearchMedian.toFixed(3)), candidateMedianMs: Number(candidateSearchMedian.toFixed(3)), improvementPercent: Number(((baselineSearchMedian - candidateSearchMedian) / baselineSearchMedian * 100).toFixed(2)) }, // מציג השוואת חיפוש מלא.
        orderingOnly: { baselineMedianMs: Number(baselineSortMedian.toFixed(3)), candidateMedianMs: Number(candidateSortMedian.toFixed(3)), improvementPercent: Number(((baselineSortMedian - candidateSortMedian) / baselineSortMedian * 100).toFixed(2)) }, // מציג השוואת המיון עצמו.
    }); // מסיים הוספת תוצאות עמדה.
} // מסיים מדידה של כל העמדות.

console.log(JSON.stringify({ samples: SAMPLES, warmups: WARMUPS, sortIterations: SORT_ITERATIONS, positions: report }, null, 2)); // מדפיס דוח JSON מלא שאפשר לנתח מתוך יומן GitHub Actions.
