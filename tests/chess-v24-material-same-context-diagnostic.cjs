"use strict"; // מפעיל מצב קפדני כדי שכל שגיאה בניסוי תתגלה מיד.

/* מאבחן את האטת בדיקת חוסר החומר: אותה סביבת מנוע, קוד ישן מול קוד מהיר, מיקרו-מדידה וחיפוש מלא. */

const assert = require("node:assert/strict"); // מאמת שהתוצאות נשארות זהות.
const fs = require("node:fs"); // קורא את קובץ V24.
const path = require("node:path"); // בונה נתיב לקובץ.
const vm = require("node:vm"); // טוען את קוד המשחק בסביבת JavaScript מבודדת.
const { performance } = require("node:perf_hooks"); // מודד זמנים ברזולוציה גבוהה.

const html = fs.readFileSync(path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V24-WITHOUT-PONDER.html"), "utf8"); // קורא את גרסת V24 הנוכחית.
const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את JavaScript שמוטמע בקובץ.
assert.ok(match, "לא נמצא קוד JavaScript במשחק"); // עוצר אם קובץ המשחק אינו תקין.
const gameModule = { exports: {} }; // יוצר אובייקט ייצוא למחלקות המשחק.
const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק את ממשקי הדפדפן וה-JavaScript שהמנוע צריך.
const context = vm.createContext(sandbox); // יוצר הקשר יחיד שבו גם המנוע וגם שתי פונקציות הבדיקה יורצו.
vm.runInContext(match[1], context, { filename: "V24-same-context-material-diagnostic.js", timeout: 30000 }); // טוען פעם אחת בלבד את כל מנוע V24 לתוך ההקשר.
const api = gameModule.exports; // שומר גישה למחלקות V24 שהוגדרו באותו הקשר JavaScript.

const OLD_METHOD = api.ChessPosition.prototype.isInsufficientMaterial; // שומר את המימוש הקודם שמותקן כעת ב-V24.
const FAST_METHOD_SOURCE = String.raw`function isInsufficientMaterial() { // בודק תיקו מחוסר חומר ויוצא ברגע שנמצא כלי שמוכיח שיש די חומר.
    let loneKnight = false; // זוכר אם נמצא פרש יחיד עד כה.
    let bishopColorMask = 0; // שומר בביטים את צבעי המשבצות שעליהם נמצאו רצים.
    for (let row = 0; row < BOARD_SIZE; row += 1) { // סורק את הלוח עד שאפשר לקבוע את התוצאה.
        const boardRow = this.board[row]; // שומר הפניה לשורת הלוח הנוכחית.
        for (let col = 0; col < BOARD_SIZE; col += 1) { // עובר על המשבצות בשורה.
            const piece = boardRow[col]; // קורא את הכלי במשבצת.
            if (!piece) continue; // מדלג על משבצת ריקה.
            const type = ChessPiece.type(piece); // מזהה את סוג הכלי.
            if (type === PIECE_TYPES.KING) continue; // מתעלם ממלכים.
            if (type !== PIECE_TYPES.BISHOP && type !== PIECE_TYPES.KNIGHT) return false; // חייל, צריח או מלכה שוללים חוסר חומר; אין צורך לסרוק מעבר להם.
            if (type === PIECE_TYPES.KNIGHT) { // מטפל בפרש.
                if (loneKnight || bishopColorMask) return false; // פרש נוסף או רץ לצד פרש שוללים חוסר חומר.
                loneKnight = true; // מסמן שנמצא פרש יחיד.
                continue; // ממשיך לבדוק שלא קיים כלי נוסף.
            } // מסיים טיפול בפרש.
            if (loneKnight) return false; // רץ לצד פרש אינו חוסר חומר בסיסי.
            const colorBit = 1 << ((row + col) & 1); // מחשב את צבע המשבצת של הרץ.
            if (bishopColorMask && !(bishopColorMask & colorBit)) return false; // רצים על שני צבעים יכולים לשתף פעולה למט.
            bishopColorMask |= colorBit; // זוכר את צבע המשבצת של הרץ.
        } // מסיים את סריקת העמודות.
    } // מסיים את סריקת השורות.
    return true; // מלכים בלבד, פרש יחיד, רץ יחיד או רצים על אותו צבע.
}`; // שומר את גרסת היציאה המוקדמת בלי לשנות קבצי משחק.
vm.runInContext("globalThis.__fastMaterialCheck = (" + FAST_METHOD_SOURCE + ");", context, { timeout: 5000 }); // יוצר את המתודה החדשה באותו הקשר שבו נוצרה מחלקת ChessPosition.
const FAST_METHOD = vm.runInContext("globalThis.__fastMaterialCheck", context); // שולף את הפונקציה מאותו realm כדי למנוע האטה מלאכותית בין הקשרים.

function parseFen(fen) { // בונה עמדה מלאה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד בין הלוח, התור, ההצרחות והמונים.
    const position = new api.ChessPosition(); // יוצר עמדה בסיסית.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // מכין מערך למשבצות השורה.
        for (const symbol of rank) { // עובר על סמלי FEN בשורה.
            if (/^[1-8]$/.test(symbol)) { // ספרה מייצגת משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף משבצות ריקות.
            } else row.push(symbol); // מוסיף כלי ללוח.
        } // מסיים פענוח שורה.
        assert.equal(row.length, 8, "שורה ב-FEN אינה כוללת שמונה משבצות"); // מוודא רוחב תקין.
        return row; // מחזיר שורה מפוענחת.
    }); // מסיים פענוח לוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד הכאה דרך הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מיקומי מלכים.
    position._zobristValid = false; // דורש חישוב מחדש של מפתח העמדה.
    return position; // מחזיר את העמדה המוכנה.
} // מסיים פענוח FEN.

function moveName(move) { // ממיר מהלך לכתיב UCI קצר.
    return move ? api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || "") : "none"; // מחזיר מוצא, יעד והכתרה.
} // מסיים המרת מהלך.

function median(values) { // מחשב חציון כדי לצמצם השפעת מדידה חריגה אחת.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של זמני המדידה.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חישוב חציון.

const positions = [ // בוחר פתיחה, אמצע משחק וסיום כדי לא להסתמך על סוג עמדה אחד.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // בפתיחה המימוש הישן אמור לצאת אחרי שני כלים והמימוש החדש אחרי הראשון.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // עמדה רגילה עם כלים רבים.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // עמדה צפופה.
    { name: "סיום חיילים", fen: "8/5pk1/6p1/3p4/3P4/6P1/5PK1/8 w - - 0 1" }, // סיום ללא כלים כבדים.
]; // מסיים רשימת עמדות.

function directBenchmark(method, position, loops) { // מודד רק את זמן בדיקת החומר בלי להריץ חיפוש.
    let checksum = 0; // שומר תוצאה תלויה בקריאת המתודה כדי שהלולאה לא תהיה חסרת שימוש.
    const startedAt = performance.now(); // מתחיל מדידה מדויקת.
    for (let index = 0; index < loops; index += 1) { // חוזר על אותה בדיקה מספר רב של פעמים.
        if (method.call(position)) checksum += index & 1; // מפעיל את המתודה על אותה עמדה ומעדכן סכום אם יש חוסר חומר.
    } // מסיים את החזרות.
    return { elapsedMs: performance.now() - startedAt, checksum }; // מחזיר זמן וסכום לבדיקת עקביות.
} // מסיים מדידת מתודה מבודדת.

function fullSearch(method, fen) { // מודד חיפוש מלא כשהמנוע והעמדה נשארים מאותה סביבת V24.
    api.ChessPosition.prototype.isInsufficientMaterial = method; // מחליף רק את המתודה שנבדקת.
    const position = parseFen(fen); // בונה עמדה חדשה מאותה מחלקת ChessPosition.
    const engine = new api.ChessSearchEngine(5); // יוצר מנוע בעומק חמש.
    const startedAt = performance.now(); // מתחיל מדידת זמן החיפוש.
    const [move, score, depth, nodes] = engine.search(position); // מריץ את אותו חיפוש בדיוק.
    return { move: moveName(move), score, depth, nodes, elapsedMs: performance.now() - startedAt }; // מחזיר תוצאה וזמן.
} // מסיים חיפוש מלא.

const directLoops = 400000; // קובע מספר חזרות גדול כדי שהבדלי זמן זעירים יהיו מדידים.
const directRepeats = 9; // מודד תשע פעמים כל מתודה אחרי חימום.
const searchRepeats = 7; // מודד שבע פעמים כל חיפוש אחרי חימום.

for (const info of positions) { // בודק כל עמדה בנפרד.
    const position = parseFen(info.fen); // יוצר עמדה למדידת המתודה המבודדת.
    assert.equal(OLD_METHOD.call(position), FAST_METHOD.call(position), "המתודות מחזירות תוצאה שונה ב-" + info.name); // מאמת את אותה תשובת אמת/שקר.
    directBenchmark(OLD_METHOD, position, 50000); // מחמם את המימוש הישן.
    directBenchmark(FAST_METHOD, position, 50000); // מחמם את המימוש החדש.
    const oldDirect = []; // אוסף זמני מיקרו-מדידה ישנים.
    const fastDirect = []; // אוסף זמני מיקרו-מדידה חדשים.
    for (let round = 0; round < directRepeats; round += 1) { // מבצע תשע חזרות.
        const order = round % 2 === 0 ? [OLD_METHOD, FAST_METHOD] : [FAST_METHOD, OLD_METHOD]; // מחליף את הסדר בכל חזרה.
        for (const method of order) { // מריץ את המתודה שנבחרה.
            const result = directBenchmark(method, position, directLoops); // מודד 400 אלף קריאות.
            (method === OLD_METHOD ? oldDirect : fastDirect).push(result.elapsedMs); // שומר זמן בקבוצה הנכונה.
        } // מסיים את שתי המתודות בסבב.
    } // מסיים מיקרו-מדידה.
    const oldDirectMedian = median(oldDirect); // מחשב חציון למתודה הישנה.
    const fastDirectMedian = median(fastDirect); // מחשב חציון למתודה החדשה.
    console.log("בדיקה מבודדת — " + info.name + " " + JSON.stringify({ loops: directLoops, repeats: directRepeats, oldMedianMs: Number(oldDirectMedian.toFixed(3)), fastMedianMs: Number(fastDirectMedian.toFixed(3)), timeSavedPercent: Number(((oldDirectMedian - fastDirectMedian) / oldDirectMedian * 100).toFixed(2)) })); // מדווח את מהירות המתודה עצמה.

    api.ChessPosition.prototype.isInsufficientMaterial = OLD_METHOD; // מחזיר את המתודה הישנה כברירת מחדל לפני חימום החיפוש.
    fullSearch(OLD_METHOD, info.fen); // מחמם חיפוש עם המימוש הישן.
    fullSearch(FAST_METHOD, info.fen); // מחמם חיפוש עם המימוש החדש.
    const oldSearch = []; // אוסף זמני חיפוש ישנים.
    const fastSearch = []; // אוסף זמני חיפוש חדשים.
    let expected = null; // שומר תוצאה ראשונה להשוואת זהות מלאה.
    for (let round = 0; round < searchRepeats; round += 1) { // מבצע שבע חזרות מלאות לכל מתודה.
        const order = round % 2 === 0 ? ["old", "fast"] : ["fast", "old"]; // מחליף סדר כדי להפחית הטיות זמן.
        for (const version of order) { // מריץ את הגרסה הנוכחית.
            const method = version === "old" ? OLD_METHOD : FAST_METHOD; // בוחר את המתודה בלבד.
            const result = fullSearch(method, info.fen); // מריץ חיפוש באותה מחלקת מנוע ובאותה סביבת JavaScript.
            const stable = { move: result.move, score: result.score, depth: result.depth, nodes: result.nodes }; // שומר את תוצאת החיפוש שאינה תלויה בזמן.
            if (expected) assert.deepEqual(stable, expected, "המהלך, הציון, העומק או מספר הצמתים השתנו ב-" + info.name); // מוודא ששני המימושים חיפשו בדיוק אותו דבר.
            else expected = stable; // שומר את תוצאת החיפוש הראשונה להשוואה.
            (version === "old" ? oldSearch : fastSearch).push(result.elapsedMs); // שומר זמן בקבוצה הנכונה.
        } // מסיים הרצת שתי הגרסאות.
    } // מסיים חזרות חיפוש.
    const oldSearchMedian = median(oldSearch); // מחשב חציון חיפוש ישן.
    const fastSearchMedian = median(fastSearch); // מחשב חציון חיפוש חדש.
    console.log("חיפוש מלא — " + info.name + " " + JSON.stringify({ ...expected, oldMedianMs: Number(oldSearchMedian.toFixed(2)), fastMedianMs: Number(fastSearchMedian.toFixed(2)), timeSavedPercent: Number(((oldSearchMedian - fastSearchMedian) / oldSearchMedian * 100).toFixed(2)) })); // מדווח תוצאה וזמן של חיפוש אמיתי.
} // מסיים את כל עמדות הבדיקה.

api.ChessPosition.prototype.isInsufficientMaterial = OLD_METHOD; // משאיר את המימוש הישן במנוע לאחר המדידה.
console.log("אבחון הסתיים: שתי המתודות נבדקו באותה סביבת V24, והתוצאות בכל חיפוש אומתו כזהות."); // מאשר שהאבחון הושלם בתנאי השוואה שקולים.
