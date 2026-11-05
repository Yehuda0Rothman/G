"use strict"; // מפעיל מצב JavaScript קפדני כדי לזהות טעויות בניסוי.

/* משווה צווארי בקבוק בחיפוש בלי לשנות את קובץ המנוע עצמו. */

const assert = require("node:assert/strict"); // מאפשר לעצור אם וריאציה מחזירה מהלך לא חוקי או אינה משלימה עומק.
const fs = require("node:fs"); // קורא את קובץ V24 שנבדק.
const path = require("node:path"); // בונה נתיב לקובץ באופן שאינו תלוי במערכת ההפעלה.
const vm = require("node:vm"); // טוען כל וריאציה של המנוע בסביבת JavaScript מבודדת.
const { performance } = require("node:perf_hooks"); // מודד את זמן החיפוש במילישניות.

const GAME_FILE = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V24-WITHOUT-PONDER.html"); // מבודד את מנוע החיפוש מהוצאות חישוב Ponder.
const html = fs.readFileSync(GAME_FILE, "utf8"); // קורא את המשחק המלא.
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את קוד JavaScript מתוך ה-HTML.
assert.ok(scriptMatch, "לא נמצא קוד JavaScript בקובץ V24"); // עוצר אם קובץ המשחק פגום.
const originalSource = scriptMatch[1]; // שומר את קוד המנוע המקורי לניסויי השוואה.

function loadEngine(source, label) { // טוען גרסת מנוע נפרדת בלי לשתף מטמון או מצב בין ניסויים.
    const gameModule = { exports: {} }; // מכין ממשק ייצוא למחלקות המשחק.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק את ממשקי JavaScript שהמנוע דורש.
    new vm.Script(source, { filename: label + ".js" }); // בודק תחביר לפני הרצה.
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 }); // מריץ את המנוע בסביבה מבודדת.
    return gameModule.exports; // מחזיר מחלקות שאפשר למדוד.
} // מסיים טעינת מנוע.

function replaceExactlyOnce(source, pattern, replacement, label) { // מאפשר ליצור וריאציה שמשנה מנגנון יחיד בלבד.
    const matches = source.match(pattern) || []; // סופר התאמות לפני שינוי.
    assert.equal(matches.length, 1, "לא נמצאה התאמה יחידה עבור " + label + ": " + matches.length); // מונע ניסוי על קוד שאינו תואם לתבנית הצפויה.
    return source.replace(pattern, replacement); // מחזיר עותק מקור עם השינוי היחיד.
} // מסיים שינוי מקור מבוקר.

function parseFen(api, fen) { // בונה עמדה מלאה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד לוח, תור, הצרחות, יעד הכאה ומונים.
    const position = new api.ChessPosition(); // יוצר עמדה בסיסית.
    position.board = parts[0].split("/").map((rank) => { // מפענח שמונה שורות.
        const row = []; // מכין מערך למשבצות השורה.
        for (const symbol of rank) { // עובר על סמלי השורה.
            if (/^[1-8]$/.test(symbol)) { // מספר מייצג משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף את המשבצות הריקות.
            } else row.push(symbol); // מוסיף כלי שחמט.
        } // מסיים שורה.
        assert.equal(row.length, 8, "שורה ב-FEN אינה מכילה שמונה משבצות"); // מאמת מבנה לוח.
        return row; // מחזיר את השורה.
    }); // מסיים פענוח לוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד הכאה דרך הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לחשב מפתח עמדה מחדש.
    return position; // מחזיר עמדה מוכנה.
} // מסיים פענוח FEN.

function moveName(api, move) { // ממיר מהלך לסימון קצר להשוואה.
    return move ? api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || "") : "none"; // מחזיר מוצא, יעד והכתרה.
} // מסיים יצירת שם מהלך.

const positions = [ // בוחר עמדות בעלות אופי שונה כדי שלא נדרג שיפור לפי עמדה יחידה.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // בודק מספר מהלכים רגיל בעמדה התחלתית.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // בודק עמדה פתוחה עם פיתוח כלים.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // בודק עמדה צפופה עם הרבה הסתעפויות.
]; // מסיים רשימת עמדות.

const noAspiration90 = replaceExactlyOnce(originalSource, /let window = depth >= 3 \? 45 : ChessSearchEngine\.INF;/, "let window = depth >= 3 ? 90 : ChessSearchEngine.INF;", "חלון aspiration 90"); // יוצר גרסה עם חלון התחלתי רחב יותר.
const noAspiration135 = replaceExactlyOnce(originalSource, /let window = depth >= 3 \? 45 : ChessSearchEngine\.INF;/, "let window = depth >= 3 ? 135 : ChessSearchEngine.INF;", "חלון aspiration 135"); // יוצר גרסה עם חלון רחב יותר נוסף.
const fullWindow = replaceExactlyOnce(originalSource, /let window = depth >= 3 \? 45 : ChessSearchEngine\.INF;/, "let window = ChessSearchEngine.INF;", "ללא aspiration"); // יוצר גרסה שבודקת כל עומק בחלון מלא.

const variants = [ // כל וריאציה מבטלת או משנה מנגנון אחד בלבד.
    { name: "מנוע מלא", source: originalSource, configure: () => {} }, // נקודת הייחוס.
    { name: "ללא מיון מהלכים", source: originalSource, configure: (engine) => { engine.orderedMoves = (position, moves) => moves; } }, // בודק את התרומה של TT move, MVV-LVA, Killer והיסטוריה לסדר החיפוש.
    { name: "ללא טבלת מצבים", source: originalSource, configure: (engine) => { engine.storeTT = () => {}; } }, // משבית שמירת TT; הטבלה מתחילה ריקה ולכן לא יהיו פגיעות מטמון.
    { name: "מיון Array.sort", source: originalSource, configure: (engine) => { engine.orderedMoves = function (position, moves, ttMove, ply) { const ranked = moves.map((move) => ({ move, score: this.moveOrderScore(position, move, ttMove, ply) })); ranked.sort((a, b) => b.score - a.score); return ranked.map((item) => item.move); }; } }, // משווה מיון מובנה יציב למיון ההכנסה הקיים.
    { name: "חלון aspiration 90", source: noAspiration90, configure: () => {} }, // בודק אם חלון רחב מקטין חיפושים חוזרים.
    { name: "חלון aspiration 135", source: noAspiration135, configure: () => {} }, // בודק חלון רחב יותר.
    { name: "ללא aspiration", source: fullWindow, configure: () => {} }, // בודק חלון מלא בכל עומק.
]; // מסיים את רשימת הווריאציות.

const depth = 5; // משווה את כל המנועים באותו עומק כדי שמספר הצמתים יהיה בר-השוואה.
for (const positionInfo of positions) { // מריץ כל וריאציה בכל אחת מהעמדות.
    const results = []; // שומר נתונים לעמדה הנוכחית.
    for (const variant of variants) { // מודד גרסה אחת בכל פעם.
        const api = loadEngine(variant.source, "v24-benchmark-" + variant.name.replaceAll(" ", "-")); // טוען גרסה נקייה של המנוע.
        const position = parseFen(api, positionInfo.fen); // בונה את העמדה המתאימה לגרסה זו.
        const engine = new api.ChessSearchEngine(depth); // יוצר מנוע עם אותו עומק חיפוש.
        variant.configure(engine, api); // מיישם את השינוי הניסויי על המנוע בלבד.
        const startedAt = performance.now(); // מתחיל מדידת זמן אחרי אתחול המנוע.
        const [move, score, completedDepth, nodes] = engine.search(position); // מריץ חיפוש ושומר את התוצאה.
        const elapsedMs = performance.now() - startedAt; // מודד זמן ביצוע בפועל.
        const legal = position.generateAllLegalMoves().some((candidate) => moveName(api, candidate) === moveName(api, move)); // מאמת שהמהלך חוקי בעמדה המקורית.
        assert.ok(legal, variant.name + " החזיר מהלך לא חוקי ב-" + positionInfo.name); // עוצר אם הווריאציה פגעה בחוקיות.
        assert.equal(completedDepth, depth, variant.name + " לא השלים עומק " + depth + " ב-" + positionInfo.name); // דורש עומק זהה.
        results.push({ variant: variant.name, move: moveName(api, move), score, nodes, elapsedMs: Math.round(elapsedMs) }); // שומר את נתוני הניסוי.
    } // מסיים מדידת וריאציות לעמדה.
    const baseline = results[0]; // משתמש במנוע המלא כנקודת ייחוס.
    console.log("צווארי בקבוק — " + positionInfo.name + " — עומק " + depth); // מציג כותרת למדידה.
    for (const result of results) console.log(JSON.stringify({ ...result, nodeChangePercent: Math.round((result.nodes / baseline.nodes - 1) * 1000) / 10, timeChangePercent: Math.round((result.elapsedMs / baseline.elapsedMs - 1) * 1000) / 10 })); // מדפיס שינוי צמתים וזמן מול הבסיס.
} // מסיים את כל המדידות.
console.log("בדיקת צווארי הבקבוק הסתיימה: כל הווריאציות החזירו מהלך חוקי והשלימו עומק זהה."); // מאשר שההשוואה הושלמה בתנאים שקולים.
