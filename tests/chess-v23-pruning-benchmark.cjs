"use strict"; // מפעיל מצב JavaScript קפדני כדי לזהות שגיאות במקום להמשיך איתן בשקט.

/* משווה את תרומת שלושת מנגנוני החיפוש האופציונליים: Null Move, LMR ו-Delta Pruning. */

const assert = require("node:assert/strict"); // מאפשר לוודא שכל גרסת מנוע מחזירה מהלך חוקי.
const fs = require("node:fs"); // קורא את קובץ המשחק שממנו נלקח מנוע החיפוש.
const path = require("node:path"); // בונה נתיב קובץ שעובד בכל מערכת הפעלה.
const vm = require("node:vm"); // מריץ כל וריאציה של המנוע בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מודד את זמן הריצה בפועל.

const GAME_FILE = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V23-WITHOUT-PONDER.html"); // משתמש בגרסה ללא Ponder כדי למדוד את מנוע החיפוש עצמו בלי הכנה מקדימה.
const html = fs.readFileSync(GAME_FILE, "utf8"); // קורא את המשחק המלא כטקסט UTF-8.
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i); // מחלץ את JavaScript מתוך קובץ ה-HTML.
assert.ok(scriptMatch, "לא נמצא קוד JavaScript בקובץ המשחק"); // עוצר אם לא ניתן לחלץ את מנוע המשחק.
const originalSource = scriptMatch[1]; // שומר את קוד המקור שממנו ניצור וריאציות להשוואה.

function loadEngine(source, label) { // טוען עותק נפרד של המנוע כדי ששינוי ניסויי לא ישפיע על וריאציה אחרת.
    const gameModule = { exports: {} }; // מכין אובייקט ייצוא למחלקות המשחק.
    const sandbox = { // מספק לסביבת המנוע את ממשקי JavaScript הדרושים.
        module: gameModule, // מאפשר לקובץ המשחק לייצא את המחלקות.
        exports: gameModule.exports, // שומר תאימות למנגנון הייצוא של Node.js.
        console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise, // מספק את הטיפוסים והשעון שהמנוע משתמש בהם.
    }; // מסיים את סביבת ההרצה המבודדת.
    new vm.Script(source, { filename: label + ".js" }); // בודק תחביר לפני הרצת המנוע.
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 }); // טוען את מחלקות המנוע בסביבה נפרדת.
    return gameModule.exports; // מחזיר גישה למחלקות של אותה וריאציה.
} // מסיים טעינת מנוע.

function replaceExactlyOnce(source, pattern, replacement, label) { // משנה הוראה יחידה ומוודא שקוד המקור תואם למה שנבדק.
    const matches = source.match(pattern) || []; // סופר את מספר ההתאמות לתבנית.
    assert.equal(matches.length, 1, "לא נמצאה התאמה יחידה עבור " + label + ": " + matches.length); // מונע השוואה לא תקפה אם מבנה הקוד השתנה.
    return source.replace(pattern, replacement); // מחזיר עותק מקור שבו רק המנגנון שנבחר שונה.
} // מסיים שינוי מבוקר של מקור.

function parseFen(api, fen) { // בונה עמדה מלאה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד בין הלוח, התור, זכויות ההצרחה, יעד הכאה ומוני המהלכים.
    const position = new api.ChessPosition(); // יוצר לוח בסיס שעליו נציב את העמדה שנבדקת.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // מכין מערך למשבצות השורה הנוכחית.
        for (const symbol of rank) { // עובר על כל תו בשורת FEN.
            if (/^[1-8]$/.test(symbol)) { // מזהה מספר שמציין רצף משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף כל משבצת ריקה בנפרד.
            } else row.push(symbol); // מוסיף כלי שחמט כפי שהוא מסומן ב-FEN.
        } // מסיים פענוח שורה.
        assert.equal(row.length, 8, "שורה ב-FEN אינה כוללת שמונה משבצות"); // מוודא שהשורה מלאה.
        return row; // מחזיר את השורה שפוענחה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע מי בתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // מעדכן את ארבע זכויות ההצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // ממיר יעד הכאה דרך הילוכו לאינדקסים.
    position.halfmoveClock = Number(parts[4]); // שומר כמה חצאי מהלכים עברו ללא חייל או הכאה.
    position.fullmoveNumber = Number(parts[5]); // שומר את מספר המהלך המלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מיקום מלכים כדי לחשב אותו מחדש בלוח הזה.
    position._zobristValid = false; // מבקש לחשב מחדש את מפתח העמדה.
    return position; // מחזיר עמדה מוכנה ליצירת מהלכים.
} // מסיים פענוח FEN.

function moveName(api, move) { // ממיר מהלך לשם UCI קצר כדי להשוות בין המנועים.
    return api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || ""); // מחבר משבצת מוצא, יעד וסוג הכתרה.
} // מסיים יצירת שם מהלך.

const positions = [ // אוסף עמדות מסוגים שונים כדי שלא נמדוד פתיחה אחת בלבד.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // מודד חיפוש מהעמדה ההתחלתית.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // מודד עמדה פתוחה עם פיתוח כלים.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // מודד עמדה אמצעית עם כלים רבים.
    { name: "סיום חיילים", fen: "8/5pk1/6p1/3p4/3P4/6P1/5PK1/8 w - - 0 1" }, // מודד עמדה פשוטה שבה טכניקות גיזום מסוימות עשויות שלא לעזור.
]; // מסיים את רשימת העמדות.

const variants = [ // מגדיר את המנוע המקורי ואת שלוש גרסאות ההסרה הניסיוניות.
    { name: "מלא", source: originalSource }, // שומר את כל מנגנוני החיפוש כפי שהם כיום.
    { name: "ללא Null Move", source: replaceExactlyOnce(originalSource, /if \(allowNull && depth >= 3 && !inCheck && this\.hasNullMoveMaterial\(position\)\) \{/, "if (false) {", "Null Move") }, // מבטל רק את ניסיון הדילוג על תור.
    { name: "ללא LMR", source: replaceExactlyOnce(originalSource, /const reduce = canReduce && !givesCheck \? 1 \+ \(index >= 10 && depth >= 5 \? 1 : 0\) : 0;/, "const reduce = 0;", "LMR") }, // מבטל רק הפחתת עומק למהלכים שקטים מאוחרים.
    { name: "ללא Delta Pruning", source: replaceExactlyOnce(originalSource, /const deltaPruningCandidate = [^;\n]+;/, "const deltaPruningCandidate = false;", "Delta Pruning") }, // מבטל רק סינון הכאות חלשות בחיפוש Quiescence.
]; // מסיים הגדרת וריאציות.

const depth = 5; // מחפש עד עומק חמש בכל מנוע, ללא מגבלת זמן, כדי להשוות את אותה משימה.
for (const positionInfo of positions) { // מריץ את כל הווריאציות על כל עמדה.
    const results = []; // אוסף תוצאות לאותה עמדה כדי להשוות אותן זו מול זו.
    for (const variant of variants) { // בודק כל וריאציה בנפרד.
        const api = loadEngine(variant.source, "benchmark-" + variant.name.replaceAll(" ", "-")); // טוען מנוע מבודד עבור הגרסה הנוכחית.
        const position = parseFen(api, positionInfo.fen); // בונה את אותה עמדה עבור המנוע הזה.
        const startedAt = performance.now(); // מתחיל מדידת זמן לפני החיפוש.
        const engine = new api.ChessSearchEngine(depth); // יוצר מנוע ללא מגבלת זמן ועד עומק חמש.
        const [move, score, completedDepth, nodes] = engine.search(position); // מבצע חיפוש ושומר מהלך, ציון, עומק ומספר צמתים.
        const elapsedMs = performance.now() - startedAt; // מודד את הזמן בפועל במילישניות.
        const legal = position.generateAllLegalMoves().some((candidate) => moveName(api, candidate) === moveName(api, move)); // מוודא שהמהלך שהמנוע החזיר חוקי בעמדה המקורית.
        assert.ok(legal, variant.name + " החזיר מהלך לא חוקי בעמדה " + positionInfo.name); // עוצר אם ניסוי פגע בחוקיות המהלך.
        assert.equal(completedDepth, depth, variant.name + " לא השלים עומק " + depth + " בעמדה " + positionInfo.name); // מבטיח שכל הגרסאות השלימו אותו עומק.
        results.push({ variant: variant.name, move: moveName(api, move), score, nodes, elapsedMs: Math.round(elapsedMs) }); // שומר נתוני השוואה עבור העמדה.
    } // מסיים מדידת כל גרסאות המנוע בעמדה.
    const baseline = results[0]; // משתמש בגרסה המלאה כנקודת הייחוס.
    const enriched = results.map((result) => ({ ...result, nodeChangePercent: Math.round((result.nodes / baseline.nodes - 1) * 1000) / 10, timeChangePercent: Math.round((result.elapsedMs / baseline.elapsedMs - 1) * 1000) / 10 })); // מחשב בכמה אחוזים השתנה מספר הצמתים והזמן מול המנוע המלא.
    console.log("השוואת חיפוש — " + positionInfo.name + " — עומק " + depth); // מציג כותרת לקבוצת המדידה.
    for (const result of enriched) console.log(JSON.stringify(result)); // מדפיס תוצאה קריאה לכל וריאציה.
} // מסיים את כל מדידות ההשוואה.
console.log("המדידה הושלמה: כל הגרסאות החזירו מהלך חוקי והשלימו עומק זהה."); // מאשר שכל ההשוואות בוצעו בתנאים שקולים.