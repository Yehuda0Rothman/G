"use strict"; // מפעיל מצב קפדני כדי ששגיאות בניסוי יופיעו מיד.

/* משווה את בדיקת חוסר החומר החדשה מול המימוש הקודם, בלי לשנות שום חלק אחר במנוע. */

const assert = require("node:assert/strict"); // מאפשר לאמת שהתוצאות והמהלכים נשארים זהים.
const fs = require("node:fs"); // קורא את קובצי V23 ו-V24.
const path = require("node:path"); // בונה נתיבים ניידים לקובצי הפרויקט.
const vm = require("node:vm"); // טוען כל מימוש מנוע בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מודד זמני חיפוש מדויקים.

const ROOT = path.join(__dirname, ".."); // מצביע לתיקיית השורש של הפרויקט.
const V23_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-V23-WITHOUT-PONDER.html"); // מגדיר את קובץ המנוע הקודם שממנו נלקחת הבדיקה הישנה.
const V24_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-V24-WITHOUT-PONDER.html"); // מגדיר את קובץ המנוע החדש שאותו בודקים.
const OLD_HTML = fs.readFileSync(V23_FILE, "utf8"); // קורא את קוד V23.
const NEW_HTML = fs.readFileSync(V24_FILE, "utf8"); // קורא את קוד V24.
const OLD_SCRIPT = OLD_HTML.match(/<script>([\s\S]*?)<\/script>/i); // שולף JavaScript מ-V23.
const NEW_SCRIPT = NEW_HTML.match(/<script>([\s\S]*?)<\/script>/i); // שולף JavaScript מ-V24.
assert.ok(OLD_SCRIPT && NEW_SCRIPT, "לא נמצא קוד JavaScript באחד מקובצי המשחק"); // עוצר אם אחד מקובצי המשחק אינו תקין.

const METHOD_PATTERN = /    isInsufficientMaterial\(\) \{[\s\S]*?\n    \}/; // מזהה רק את המתודה שאותה משווים.
const OLD_METHOD = OLD_SCRIPT[1].match(METHOD_PATTERN); // שולף את המתודה הקודמת בשלמותה.
assert.ok(OLD_METHOD, "לא נמצאה בדיקת חוסר החומר של V23"); // מוודא שקוד המקור הישן תואם לתבנית הצפויה.
assert.equal((NEW_SCRIPT[1].match(METHOD_PATTERN) || []).length, 1, "לא נמצאה מתודת חוסר חומר יחידה ב-V24"); // מוודא שאפשר להחליף את המתודה החדשה פעם אחת בלבד.
const OLD_METHOD_SOURCE = NEW_SCRIPT[1].replace(METHOD_PATTERN, OLD_METHOD[0]); // יוצר גרסת ביקורת שבה רק בדיקת חוסר החומר היא מ-V23.

function loadApi(source, label) { // טוען מנוע נפרד כדי למנוע זליגה של מטמונים בין שתי הגרסאות.
    const gameModule = { exports: {} }; // מכין אובייקט ייצוא למחלקות המשחק.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק למנוע את ממשקי JavaScript שבהם הוא משתמש.
    new vm.Script(source, { filename: label + ".js" }); // בודק תחביר לפני הפעלת המנוע.
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 }); // מריץ את המנוע בסביבה מבודדת.
    return gameModule.exports; // מחזיר את מחלקות המשחק לצורך הבדיקה.
} // מסיים טעינת מנוע.

function parseFen(api, fen) { // בונה עמדה מלאה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד בין הלוח, התור, ההצרחות ושדות המונים.
    const position = new api.ChessPosition(); // יוצר עמדה התחלתית.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // מכין מערך למשבצות של השורה.
        for (const symbol of rank) { // עובר על כל תו בשורת FEN.
            if (/^[1-8]$/.test(symbol)) { // ספרה מייצגת רצף משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף את המשבצות הריקות ללוח.
            } else row.push(symbol); // מוסיף את הכלי המתאים למשבצת.
        } // מסיים פענוח שורה.
        assert.equal(row.length, 8, "שורה ב-FEN אינה כוללת שמונה משבצות"); // מאמת את רוחב הלוח.
        return row; // מחזיר את השורה שפוענחה.
    }); // מסיים פענוח כל השורות.
    position.turn = parts[1]; // קובע מי בתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד הכאה דרך הילוכו אם קיים.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי־מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע את מספר המהלך המלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מיקומי מלכים.
    position._zobristValid = false; // דורש חישוב מחדש של מפתח העמדה.
    return position; // מחזיר עמדה מוכנה לחיפוש.
} // מסיים בניית עמדה מ-FEN.

function moveName(api, move) { // ממיר מהלך לכתיב UCI כדי להשוות בין הגרסאות.
    return move ? api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || "") : "none"; // מחזיר משבצת מוצא, יעד והכתרה.
} // מסיים המרת מהלך.

function median(values) { // מחשב חציון כדי לצמצם השפעת קפיצות רגעיות בזמן.
    const sorted = values.slice().sort((first, second) => first - second); // ממיין עותק של זמני המדידה.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חישוב חציון.

const positions = [ // בוחר עמדות שבהן יש כלי כבד מוקדם, עמדה צפופה וסיום דל כלים.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // בפתיחה יש צריח במשבצת הראשונה ולכן בדיקה מהירה אמורה לצאת מיד.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // בודק עמדה רגילה עם הרבה כלים.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // בודק עמדה צפופה שבה יש ענפים רבים.
    { name: "סיום חיילים", fen: "8/5pk1/6p1/3p4/3P4/6P1/5PK1/8 w - - 0 1" }, // בודק עמדה שבה אין כלי כבד והסריקה עשויה להימשך.
]; // מסיים רשימת עמדות.

const oldApi = loadApi(OLD_METHOD_SOURCE, "V24-old-insufficient-material"); // טוען V24 עם בדיקת החומר הישנה בלבד.
const newApi = loadApi(NEW_SCRIPT[1], "V24-fast-insufficient-material"); // טוען את V24 עם בדיקת החומר החדשה.
const depth = 5; // משווה את שתי הגרסאות באותו עומק חיפוש.
const repeats = 5; // מודד חמש חזרות אחרי חימום אחד.

function run(api, fen) { // מריץ חיפוש אחיד ומודד כמה פעמים בוצעה בדיקת החומר.
    const position = parseFen(api, fen); // יוצר עמדה חדשה לכל ניסיון.
    const engine = new api.ChessSearchEngine(depth); // יוצר מנוע נקי בעומק קבוע.
    let materialChecks = 0; // מונה את מספר הקריאות לבדיקת חוסר החומר.
    const originalCheck = api.ChessPosition.prototype.isInsufficientMaterial; // שומר את המתודה המקורית של אותה גרסה.
    api.ChessPosition.prototype.isInsufficientMaterial = function () { // עוטף את המתודה בלי לשנות את תוצאתה.
        materialChecks += 1; // סופר כל הפעלה של בדיקת החומר.
        return originalCheck.call(this); // מפעיל את המימוש המקורי ומחזיר את תוצאתו ללא שינוי.
    }; // מסיים את עטיפת המונה.
    const startedAt = performance.now(); // מתחיל מדידת זמן לפני החיפוש.
    const [move, score, completedDepth, nodes] = engine.search(position); // מבצע חיפוש מלא ושומר את תוצאותיו.
    const elapsedMs = performance.now() - startedAt; // מודד את זמן החיפוש הכולל.
    api.ChessPosition.prototype.isInsufficientMaterial = originalCheck; // משחזר את המתודה כדי לא להשפיע על ניסויים נוספים.
    return { move: moveName(api, move), score, completedDepth, nodes, materialChecks, elapsedMs }; // מחזיר תוצאה, מונה וזמן.
} // מסיים הרצת חיפוש.

for (const info of positions) { // מודד כל עמדה בנפרד.
    const oldTimes = []; // אוסף זמני חיפוש עם המימוש הישן.
    const newTimes = []; // אוסף זמני חיפוש עם המימוש החדש.
    let baseline = null; // שומר את תוצאת הבסיס להשוואת תקינות.
    for (let round = 0; round <= repeats; round += 1) { // מריץ חימום ועוד חמש מדידות.
        const order = round % 2 === 0 ? ["old", "new"] : ["new", "old"]; // מחליף סדר כדי לצמצם הטיה מחימום או עומס מערכת.
        for (const version of order) { // מריץ את אחת הגרסאות.
            const result = version === "old" ? run(oldApi, info.fen) : run(newApi, info.fen); // מפעיל את המימוש שנבחר.
            assert.equal(result.completedDepth, depth, version + " לא השלים עומק " + depth + " ב-" + info.name); // דורש עומק זהה בשתי הגרסאות.
            const stable = { move: result.move, score: result.score, completedDepth: result.completedDepth, nodes: result.nodes, materialChecks: result.materialChecks }; // שומר נתונים שחייבים להיות זהים.
            if (baseline) assert.deepEqual(stable, baseline, "שינוי בדיקת החומר שינה את החיפוש ב-" + info.name); // מוודא שלא השתנו מהלך, ציון, עומק, צמתים או מספר בדיקות.
            else baseline = stable; // שומר את תוצאת ההרצה הראשונה כנקודת ייחוס.
            if (round > 0) (version === "old" ? oldTimes : newTimes).push(result.elapsedMs); // אוסף רק את חמש מדידות הזמן שאחרי החימום.
        } // מסיים את שתי הגרסאות בסבב.
    } // מסיים חימום וחמש חזרות.
    const oldMedian = median(oldTimes); // מחשב חציון זמן למימוש הקודם.
    const newMedian = median(newTimes); // מחשב חציון זמן למימוש החדש.
    const savedPercent = (oldMedian - newMedian) / oldMedian * 100; // מחשב את אחוז החיסכון בזמן.
    console.log(JSON.stringify({ position: info.name, depth, ...baseline, oldMedianMs: Number(oldMedian.toFixed(2)), newMedianMs: Number(newMedian.toFixed(2)), timeSavedPercent: Number(savedPercent.toFixed(2)) })); // מדפיס את הנתונים ואת השינוי בזמן.
} // מסיים השוואת כל העמדות.
console.log("בדיקת חוסר החומר הושלמה: התוצאות, העומק, מספר הצמתים ומספר הקריאות זהים בכל חזרה."); // מאשר שהשינוי היחיד שנבדק הוא מהירות המתודה.
