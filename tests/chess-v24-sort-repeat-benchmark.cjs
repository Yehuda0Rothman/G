"use strict"; // מפעיל מצב קפדני למדידה אמינה.

 /* משווה מיון הכנסה למיון Array.sort בחזרות, תוך דרישה לחיפוש זהה. */

const assert = require("node:assert/strict"); // מאמת זהות תוצאות בין שיטות המיון.
const fs = require("node:fs"); // קורא את קובץ המשחק.
const path = require("node:path"); // בונה נתיב קובץ נייד.
const vm = require("node:vm"); // טוען מחלקות משחק בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מודד זמן מדויק.

const html = fs.readFileSync(path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V24-WITHOUT-PONDER.html"), "utf8"); // קורא את גרסת V24 ללא חישוב מקדים.
const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את JavaScript המוטמע.
assert.ok(match, "לא נמצא קוד JavaScript במשחק"); // עוצר אם קובץ המשחק פגום.

function loadApi() { // יוצר סביבה עצמאית למחלקות מנוע השחמט.
    const gameModule = { exports: {} }; // מכין אובייקט ייצוא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק ממשקי JavaScript שהמנוע צריך.
    vm.runInNewContext(match[1], sandbox, { filename: "V24-sort-benchmark.js", timeout: 30000 }); // טוען את המשחק בסביבה מבודדת.
    return gameModule.exports; // מחזיר גישה למחלקות.
} // מסיים טעינת API.

function parseFen(api, fen) { // ממיר FEN לעמדת משחק.
    const parts = fen.split(" "); // מפריד את רכיבי FEN.
    const position = new api.ChessPosition(); // יוצר לוח בסיס.
    position.board = parts[0].split("/").map((rank) => { // מפענח כל שורת לוח.
        const row = []; // מכין את שמונה המשבצות.
        for (const symbol of rank) { // עובר על סמלי FEN.
            if (/^[1-8]$/.test(symbol)) { // מספר מייצג משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף משבצות ריקות.
            } else row.push(symbol); // מוסיף כלי.
        } // מסיים שורה.
        assert.equal(row.length, 8, "שורת FEN אינה תקינה"); // מוודא שמונה משבצות.
        return row; // מחזיר את השורה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע את התור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד דרך-הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע את מספר המהלך.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לחשב מפתח עמדה מחדש.
    return position; // מחזיר את העמדה.
} // מסיים פענוח FEN.

function moveName(api, move) { // ממיר מהלך לסימון UCI קצר.
    return move ? api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || "") : "none"; // מחזיר מוצא, יעד והכתרה.
} // מסיים המרת מהלך.

const positions = [ // בוחר פתיחה, עמדה פתוחה, עמדה צפופה וסיום.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // 20 מהלכים חוקיים.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // עמדה פתוחה.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // עמדה טקטית צפופה.
    { name: "סיום חיילים", fen: "8/5pk1/6p1/3p4/3P4/6P1/5PK1/8 w - - 0 1" }, // עמדה עם מעט כלים.
]; // מסיים רשימת עמדות.

function median(values) { // מחשב חציון כדי להפחית השפעת קפיצות מקריות בזמן.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של המדידות בסדר מספרי.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי בחמש מדידות.
} // מסיים חישוב חציון.

function run(api, fen, useNativeSort) { // מריץ חיפוש בעומק קבוע באחת משיטות המיון.
    const position = parseFen(api, fen); // יוצר עמדה חדשה כדי לא למחזר מצב חיפוש בין מדידות.
    const engine = new api.ChessSearchEngine(5); // יוצר מנוע עם עומק זהה לשתי השיטות.
    if (useNativeSort) engine.orderedMoves = function (currentPosition, moves, ttMove, ply) { // מחליף רק את אופן המיון, ומשאיר את ציון המהלכים ללא שינוי.
        const ranked = moves.map((move) => ({ move, score: this.moveOrderScore(currentPosition, move, ttMove, ply) })); // מחשב את הציון הקיים לכל מהלך בדיוק פעם אחת.
        ranked.sort((a, b) => b.score - a.score); // משתמש במיון היציב של JavaScript.
        return ranked.map((item) => item.move); // מחזיר את אותם מהלכים בסדר החדש.
    }; // מסיים את החלפת מיון המהלכים.
    const startedAt = performance.now(); // מתחיל מדידת זמן אחרי יצירת העמדה והמנוע.
    const [move, score, depth, nodes] = engine.search(position); // מריץ את אותה משימת חיפוש ומחזיר את מדדי התוצאה.
    return { move: moveName(api, move), score, depth, nodes, elapsedMs: performance.now() - startedAt }; // מחזיר זמן ומהלך להשוואה.
} // מסיים הרצת חיפוש.

const api = loadApi(); // טוען את המחלקות פעם אחת; כל מנוע חדש מקבל טבלאות ומצב פנימיים משלו.
const depth = 5; // קובע עומק זהה לכל החיפושים.
const repeats = 5; // משתמש בחמש מדידות לכל שיטה אחרי חימום.
for (const position of positions) { // בודק כל סוג עמדה בנפרד.
    const warmInsertion = run(api, position.fen, false); // מחמם את מסלול מנוע הבסיס.
    const warmNative = run(api, position.fen, true); // מחמם את מסלול Array.sort.
    assert.deepEqual([warmNative.move, warmNative.score, warmNative.depth, warmNative.nodes], [warmInsertion.move, warmInsertion.score, warmInsertion.depth, warmInsertion.nodes], "מיון Array.sort שינה את תוצאת החימום ב-" + position.name); // דורש תוצאה זהה כבר בחימום.
    const insertionTimes = []; // אוסף זמני מיון ההכנסה.
    const nativeTimes = []; // אוסף זמני Array.sort.
    for (let round = 0; round < repeats; round += 1) { // מבצע חמש חזרות מלאות.
        const order = round % 2 === 0 ? [false, true] : [true, false]; // מחליף את סדר שתי השיטות כדי לצמצם הטיית התחלה.
        for (const native of order) { // מריץ קודם פעם אחת כל שיטה בסדר המתחלף.
            const result = run(api, position.fen, native); // מודד את המנוע שנבחר.
            const baseline = warmInsertion; // משווה את המהלך, הציון, העומק והצמתים למנוע המקורי.
            assert.deepEqual([result.move, result.score, result.depth, result.nodes], [baseline.move, baseline.score, baseline.depth, baseline.nodes], (native ? "Array.sort" : "מיון הכנסה") + " שינה את החיפוש ב-" + position.name); // דורש סדר מהלכים שקול ותוצאת חיפוש זהה.
            (native ? nativeTimes : insertionTimes).push(result.elapsedMs); // שומר את הזמן בקבוצה המתאימה.
        } // מסיים מדידה של שתי השיטות בסבב זה.
    } // מסיים חמש חזרות.
    const insertionMedian = median(insertionTimes); // מחשב חציון למיון ההכנסה.
    const nativeMedian = median(nativeTimes); // מחשב חציון למיון המובנה.
    const gain = (insertionMedian - nativeMedian) / insertionMedian * 100; // מחשב אחוז חיסכון בזמן.
    console.log(JSON.stringify({ position: position.name, depth, repeats, move: warmInsertion.move, score: warmInsertion.score, nodes: warmInsertion.nodes, insertionMedianMs: Number(insertionMedian.toFixed(2)), arraySortMedianMs: Number(nativeMedian.toFixed(2)), timeSavedPercent: Number(gain.toFixed(2)) })); // מדפיס מדדים מסכמים לחציון.
} // מסיים את כל העמדות.
console.log("הסתיימה השוואת מיון בחמש חזרות לכל שיטה; המהלכים, הציונים, העומק ומספר הצמתים אומתו כשווים."); // מציין שכל המדידות היו שקולות מבחינת משימת החיפוש.
