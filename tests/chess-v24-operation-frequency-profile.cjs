"use strict"; // מפעיל מצב JavaScript קפדני כדי לזהות טעויות בניסוי.

/* מודד קריאות אמיתיות למתודות ולפעולות Map בזמן חיפוש שחמט בעומק קבוע. */

const assert = require("node:assert/strict"); // מאפשר לוודא שהמדידה אינה משנה את תוצאת החיפוש.
const fs = require("node:fs"); // קורא את קובץ המשחק שמכיל את מנוע V24.
const path = require("node:path"); // בונה נתיב לקובץ המשחק בלי תלות במערכת ההפעלה.
const vm = require("node:vm"); // טוען כל מנוע בסביבת JavaScript נפרדת.
const { performance } = require("node:perf_hooks"); // מודד רק את משך הריצה הכולל לצורכי הקשר; לא מדרג פעולות לפי זמן זה.

const GAME_FILE = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V24-WITH-PONDER.html"); // מצביע לקובץ V24 שנבדק.
const html = fs.readFileSync(GAME_FILE, "utf8"); // קורא את קובץ המשחק בשלמותו.
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את JavaScript מתוך מסמך ה-HTML.
assert.ok(scriptMatch, "לא נמצא JavaScript בקובץ V24"); // עוצר אם מבנה הקובץ אינו תקין.
const source = scriptMatch[1]; // שומר את קוד המנוע המקורי ללא שינוי.

function loadEngine(label) { // טוען עותק עצמאי של המנוע עבור כל ריצת בסיס או מדידה.
    const gameModule = { exports: {} }; // מכין אובייקט module כדי לקבל את המחלקות שהמנוע מייצא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק לסביבת הבדיקה את ממשקי JavaScript שבהם המנוע משתמש.
    new vm.Script(source, { filename: label + ".js" }); // בודק תחביר לפני טעינת המנוע.
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 }); // מריץ את קוד המנוע בסביבה מבודדת.
    return gameModule.exports; // מחזיר את מחלקות השחמט לצורך המדידה.
} // מסיים טעינת מנוע.

function parseFen(api, fen) { // בונה לוח ונתוני עמדה מלאים ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד בין הלוח, התור, זכויות ההצרחה, יעד הכאה ומוני המשחק.
    const position = new api.ChessPosition(); // יוצר אובייקט עמדה שעליו ירוץ החיפוש.
    position.board = parts[0].split("/").map((rank) => { // מפענח כל אחת משמונה השורות של הלוח.
        const row = []; // מכין מערך משבצות לשורה הנוכחית.
        for (const symbol of rank) { // עובר על כל תו בשורת ה-FEN.
            if (/^[1-8]$/.test(symbol)) { // מזהה מספר שמציין רצף משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף את מספר המשבצות הריקות המתאים.
            } else row.push(symbol); // מוסיף כלי שחמט לפי הסמל שב-FEN.
        } // מסיים את פענוח השורה.
        assert.equal(row.length, 8, "שורת FEN אינה מכילה שמונה משבצות"); // מוודא שכל שורה מכילה בדיוק שמונה משבצות.
        return row; // מחזיר את השורה המפוענחת.
    }); // מסיים פענוח הלוח הדו-ממדי.
    position.turn = parts[1]; // קובע מי הצד שצריך לשחק.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע את ארבע זכויות ההצרחה האפשריות.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // מפענח יעד הכאה דרך הילוכו, אם קיים.
    position.halfmoveClock = Number(parts[4]); // טוען את מונה חצי-המהלכים לצורך כללי תיקו.
    position.fullmoveNumber = Number(parts[5]); // טוען את מספר המהלך המלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מיקומי מלכים כדי שהמנוע יבנה אותו לפי הצורך.
    position._zobristValid = false; // מבקש לחשב hash מחדש לפי הלוח שנטען.
    return position; // מחזיר עמדה מוכנה לחיפוש.
} // מסיים פענוח FEN.

function moveName(api, move) { // ממיר מהלך לשם קצר שאפשר להשוות בין שתי ריצות.
    return move ? api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || "") : "none"; // מחזיר מוצא, יעד וסוג הכתרה אם יש.
} // מסיים המרת מהלך לשם.

function addCount(counts, key, amount = 1) { // מוסיף יחידת ספירה למונה הפעולה המבוקשת.
    counts.set(key, (counts.get(key) || 0) + amount); // מעדכן את הספירה בלי לשנות שום מצב במנוע.
} // מסיים עדכון מונה.

function wrapMethods(target, label, counts) { // עוטף מתודות קיימות כך שכל קריאה תיספר לפני שהמתודה המקורית פועלת.
    const names = Object.getOwnPropertyNames(target); // אוסף את שמות המתודות והשדות הישירים של המחלקה או אב-הטיפוס.
    for (const name of names) { // עובר על כל שם שנמצא.
        if (name === "constructor") continue; // לא עוטף בנאים כי הם אינם מתודות רגילות.
        const descriptor = Object.getOwnPropertyDescriptor(target, name); // קורא את הגדרת המאפיין בלי להפעיל getter.
        if (!descriptor || typeof descriptor.value !== "function") continue; // מדלג על שדות רגילים ועל getters/setters.
        const original = descriptor.value; // שומר הפניה למתודה המקורית.
        const key = label + "." + name; // יוצר שם מלא שמבדיל בין מתודות בעלות אותו שם במחלקות שונות.
        Object.defineProperty(target, name, { ...descriptor, value: function (...args) { // מתקין עטיפה ששומרת על מאפייני המתודה המקורית.
            addCount(counts, key); // סופר את הקריאה לפני ביצוע הקוד המקורי.
            return Reflect.apply(original, this, args); // מפעיל את המתודה המקורית עם this והפרמטרים המקוריים.
        } }); // מסיים התקנת עטיפה שקופה מבחינת ערך ההחזרה.
    } // מסיים מעבר על כל המתודות במחלקה.
} // מסיים עטיפת מתודות.

class CountingMap extends Map { // יוצר Map רגיל מבחינת התנהגות, ובנוסף סופר פעולות גישה למטמון.
    constructor(source, label, counts) { // מקבל את המפה המקורית ואת שם המאגר.
        super(source); // מעתיק את הזוגות הקיימים למפה חדשה מאותו סוג.
        this.label = label; // שומר שם שמבדיל בין טבלת המצבים למפת החזרות.
        this.counts = counts; // שומר את מוני הפעולות המשותפים.
    } // מסיים יצירת מפה נספרת.
    get(key) { // עוטף קריאה לערך במפה.
        addCount(this.counts, this.label + ".get"); // סופר פעולת קריאה.
        return super.get(key); // משיב את הערך המקורי.
    } // מסיים get.
    set(key, value) { // עוטף כתיבה למפה.
        addCount(this.counts, this.label + ".set"); // סופר פעולת כתיבה.
        super.set(key, value); // מבצע את הכתיבה המקורית.
        return this; // שומר על התנהגות Map.set שמחזירה את המפה עצמה.
    } // מסיים set.
    has(key) { // עוטף בדיקת קיום מפתח.
        addCount(this.counts, this.label + ".has"); // סופר בדיקת קיום.
        return super.has(key); // מחזיר את התשובה המקורית.
    } // מסיים has.
    delete(key) { // עוטף מחיקת מפתח.
        addCount(this.counts, this.label + ".delete"); // סופר מחיקה.
        return super.delete(key); // מחזיר את תוצאת המחיקה המקורית.
    } // מסיים delete.
    clear() { // עוטף ניקוי מלא של המפה.
        addCount(this.counts, this.label + ".clear"); // סופר ניקוי.
        return super.clear(); // מבצע ניקוי רגיל.
    } // מסיים clear.
    keys() { // עוטף יצירת איטרטור של מפתחות.
        addCount(this.counts, this.label + ".keys"); // סופר מעבר על מפתחות.
        return super.keys(); // מחזיר איטרטור רגיל.
    } // מסיים keys.
} // מסיים מפת ספירה.

function installCounters(api, engine, counts) { // מתקין ספירה על מתודות המנוע ועל שתי מפות הנתונים החשובות.
    wrapMethods(api.ChessPiece, "ChessPiece.static", counts); // סופר קריאות למתודות עזר לזיהוי סוג וצבע של כלים.
    wrapMethods(api.ChessPosition.prototype, "ChessPosition", counts); // סופר יצירת מהלכים, בדיקות שח, ביצוע מהלכים ושחזורם.
    wrapMethods(api.ChessPosition, "ChessPosition.static", counts); // סופר גם מתודות עזר סטטיות של העמדה.
    wrapMethods(api.ChessSearchEngine.prototype, "ChessSearchEngine", counts); // סופר Negamax, Quiescence, הערכה, מיון, בדיקות מטמון ושעון.
    wrapMethods(api.ChessSearchEngine, "ChessSearchEngine.static", counts); // סופר מתודות סטטיות כגון קידוד מהלכים ומפתחות מטמון.
    engine.table = new CountingMap(engine.table, "TT", counts); // עוטף את טבלת המצבים כדי לספור get/set/delete שלה.
    engine.pathCounts = new CountingMap(engine.pathCounts, "Path", counts); // עוטף את מפת החזרות כדי לספור את פעולותיה.
} // מסיים התקנת מוני פעולות.

const positions = [ // בוחר כמה סוגי עמדות כדי שהמסקנה לא תהיה תלויה במבנה לוח יחיד.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // בודק את העמדה ההתחלתית עם הסתעפויות רגילות.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // בודק עמדה פתוחה עם פיתוח כלים.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // בודק עמדה צפופה עם הרבה אפשרויות תנועה.
    { name: "סיום חיילים", fen: "8/8/2k5/8/2p5/8/2P5/2K5 w - - 0 1" }, // בודק סיום פשוט שבו חשיבות החומר והמלכים גדלה.
]; // מסיים רשימת עמדות.

const DEPTH = 5; // משתמש באותו עומק לכל העמדות כדי שמספר הקריאות יהיה בר-השוואה.
const aggregate = new Map(); // אוסף את כל הקריאות מכל העמדות לצורך דירוג כללי.
let totalNodes = 0; // צובר את מספר הצמתים של כל ריצות החיפוש.

for (const info of positions) { // מריץ מדידה נפרדת לכל עמדה.
    const baselineApi = loadEngine("v24-profile-baseline-" + info.name); // טוען מנוע נקי שאינו עטוף במוני ספירה.
    const baselinePosition = parseFen(baselineApi, info.fen); // בונה את העמדה עבור ריצת הבסיס.
    const baselineEngine = new baselineApi.ChessSearchEngine(DEPTH, new Map(), 0); // יוצר חיפוש בעומק קבוע וללא מגבלת זמן.
    const baselineStarted = performance.now(); // מתחיל למדוד זמן כולל של ריצת הבסיס.
    const [baselineMove, baselineScore, baselineDepth, baselineNodes] = baselineEngine.search(baselinePosition); // מריץ חיפוש נקי לצורך השוואת תוצאה.
    const baselineElapsedMs = performance.now() - baselineStarted; // שומר זמן כולל של ריצת הבסיס בלבד.

    const api = loadEngine("v24-profile-counted-" + info.name); // טוען עותק מנוע שני לצורך ספירה.
    const position = parseFen(api, info.fen); // בונה מחדש את אותה עמדה באופן עצמאי.
    const engine = new api.ChessSearchEngine(DEPTH, new Map(), 0); // יוצר חיפוש זהה בעומק וללא מגבלת זמן.
    const counts = new Map(); // מאתחל מוני קריאות נקיים לעמדה הנוכחית.
    installCounters(api, engine, counts); // מתקין ספירה על המתודות ועל פעולות המטמון.
    const measuredStarted = performance.now(); // מתחיל למדוד את ריצת הספירה.
    const [move, score, completedDepth, nodes] = engine.search(position); // מריץ אותו חיפוש תחת מוני הקריאות.
    const measuredElapsedMs = performance.now() - measuredStarted; // מודד זמן כולל; הוא מוצג ליד התוצאות אך אינו משמש לדירוג תדירות.

    assert.equal(completedDepth, DEPTH, info.name + ": החיפוש לא השלים את העומק שנקבע"); // מוודא ששתי הריצות הגיעו לעומק זהה.
    assert.equal(baselineDepth, DEPTH, info.name + ": ריצת הבסיס לא השלימה את העומק"); // מאמת גם את ריצת הבסיס.
    assert.equal(moveName(api, move), moveName(baselineApi, baselineMove), info.name + ": ספירת הפעולות שינתה את המהלך שנבחר"); // מוודא שהעטיפות לא שינו את בחירת המהלך.
    assert.equal(score, baselineScore, info.name + ": ספירת הפעולות שינתה את ציון המהלך"); // מוודא שהציון נשאר זהה.
    assert.equal(nodes, baselineNodes, info.name + ": ספירת הפעולות שינתה את מספר הצמתים"); // מוודא שמבנה החיפוש נשאר זהה.

    const legal = baselinePosition.generateAllLegalMoves().some((candidate) => moveName(baselineApi, candidate) === moveName(api, move)); // בודק חוקיות בעותק הבסיס שאינו עטוף, כדי לא להוסיף קריאות בדיקה לספירות.
    assert.ok(legal, info.name + ": המנוע החזיר מהלך שאינו חוקי"); // עוצר אם המהלך אינו חוקי.
    totalNodes += nodes; // מוסיף את צומתי החיפוש של העמדה לסכום הכולל.
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]); // ממיין את הפעולות לפי מספר הפעמים שבוצעו.
    for (const [key, value] of counts) addCount(aggregate, key, value); // מוסיף את הספירות של העמדה לסיכום הכללי.
    console.log("PROFILE_POSITION " + JSON.stringify({ position: info.name, depth: completedDepth, nodes, move: moveName(api, move), score, baselineElapsedMs: Number(baselineElapsedMs.toFixed(2)), measuredElapsedMs: Number(measuredElapsedMs.toFixed(2)), topOperations: ranked.slice(0, 15).map(([operation, calls]) => ({ operation, calls })) })); // מדפיס את 15 הפעולות התכופות ביותר בעמדה זו.
} // מסיים מדידה לכל העמדות.

const overall = [...aggregate.entries()].sort((a, b) => b[1] - a[1]); // מדרג את הפעולות לפי סך הקריאות בכל העמדות.
console.log("PROFILE_TOTAL " + JSON.stringify({ positions: positions.length, depth: DEPTH, totalNodes, topOperations: overall.slice(0, 30).map(([operation, calls]) => ({ operation, calls })), keyOperations: ["ChessSearchEngine.search", "ChessSearchEngine.searchRoot", "ChessSearchEngine.negamax", "ChessSearchEngine.quiescence", "ChessSearchEngine.evaluate", "ChessSearchEngine.orderedMoves", "ChessSearchEngine.checkTime", "ChessPosition.generateAllLegalMoves", "ChessPosition.hasAnyLegalMove", "ChessPosition.makeMove", "ChessPosition.unmakeMove", "ChessPosition.isSquareAttacked"].map((operation) => ({ operation, calls: aggregate.get(operation) || 0 })) })); // מדפיס את 30 הפעולות התכופות ביותר בסך הכול.
console.log("PROFILE_OK: כל הריצות השלימו עומק זהה, החזירו מהלך חוקי, והפיקו אותם צמתים, ציונים ומהלכים כמו ריצת הבסיס."); // מאשר שהמדידה לא שינתה את תוצאת החיפוש.
