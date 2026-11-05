"use strict"; // מפעיל מצב JavaScript קפדני כדי שכל בעיה בניסוי תתגלה.

/* משווה חלופות לזיהוי צבע וסוג כלי בחיפוש מלא, בלי לשנות את קובץ המשחק. */

const assert = require("node:assert/strict"); // מאמת שהחלופות אינן משנות את תוצאות השחמט.
const fs = require("node:fs"); // קורא את קובץ המשחק.
const path = require("node:path"); // בונה נתיב נייד לקובץ.
const vm = require("node:vm"); // טוען כל וריאציה בסביבת JavaScript עצמאית.
const { performance } = require("node:perf_hooks"); // מודד זמן חיפוש.

const html = fs.readFileSync(path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V24-WITH-PONDER.html"), "utf8"); // קורא את קוד V24 המקורי.
const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את JavaScript מתוך ה-HTML.
assert.ok(match, "לא נמצא קוד JavaScript במשחק"); // עוצר אם הקובץ אינו מכיל את המנוע.
const source = match[1]; // שומר את קוד המקור ללא שינוי.

function loadApi(label) { // טוען גרסת מנוע נקייה עבור וריאציה אחת.
    const gameModule = { exports: {} }; // מכין אובייקט ייצוא למחלקות המשחק.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק את ממשקי JavaScript שהמנוע דורש.
    new vm.Script(source, { filename: label + ".js" }); // בודק תחביר לפני ההרצה.
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 }); // טוען את קוד המשחק בסביבה מבודדת.
    return gameModule.exports; // מחזיר גישה למחלקות המנוע.
} // מסיים טעינת API.

function parseFen(api, fen) { // בונה לוח מלא ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד לוח, תור, הצרחות, יעד הכאה ומונים.
    const position = new api.ChessPosition(); // יוצר עמדה חדשה.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה השורות.
        const row = []; // מכין מערך משבצות לשורה.
        for (const symbol of rank) { // עובר על סמלי השורה.
            if (/^[1-8]$/.test(symbol)) { // מספר מציין משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף את מספר המשבצות הריקות.
            } else row.push(symbol); // מוסיף כלי לפי קודו.
        } // מסיים פענוח שורה.
        assert.equal(row.length, 8, "שורת FEN אינה מכילה שמונה משבצות"); // מוודא רוחב תקין.
        return row; // מחזיר את השורה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // טוען זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // טוען יעד הכאה דרך הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לחשב מחדש מפתח עמדה.
    return position; // מחזיר עמדה מוכנה לחיפוש.
} // מסיים פענוח FEN.

function moveName(api, move) { // ממיר מהלך לסימון UCI קצר להשוואה.
    return move ? api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || "") : "none"; // מחזיר מוצא, יעד והכתרה.
} // מסיים המרת מהלך.

function median(values) { // מחשב חציון מתוך מדידות הזמן.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק כדי לא לשנות את סדר המדידות המקורי.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את המדידה האמצעית.
} // מסיים חישוב חציון.

const colorLookup = new Array(128); // מכין טבלת צבעים לפי קוד התו של כלי שחמט.
for (const piece of ["P", "N", "B", "R", "Q", "K"]) colorLookup[piece.charCodeAt(0)] = "w"; // ממלא את קודי הכלים הלבנים.
for (const piece of ["p", "n", "b", "r", "q", "k"]) colorLookup[piece.charCodeAt(0)] = "b"; // ממלא את קודי הכלים השחורים.

const typeLookup = Object.freeze({ P: "p", N: "n", B: "b", R: "r", Q: "q", K: "k", p: "p", n: "n", b: "b", r: "r", q: "q", k: "k" }); // ממפה את 12 קודי הכלים לסוג שלהם באות קטנה.

const variants = [ // כל וריאציה משנה מתודה אחת בלבד לעומת מנוע הבסיס.
    { name: "מקור", setup: () => {} }, // נקודת ייחוס ללא שינוי.
    { name: "color-lookup", setup: (api) => { api.ChessPiece.color = function (piece) { if (!piece) return null; const code = piece.charCodeAt(0); return colorLookup[code] || (code < 97 ? api.COLORS.WHITE : api.COLORS.BLACK); }; } }, // בודק טבלת צבעים עם fallback ששומר על התנהגות הקוד עבור תווים לא מוכרים.
    { name: "type-lookup", setup: (api) => { api.ChessPiece.type = function (piece) { return piece ? (typeLookup[piece] || piece.toLowerCase()) : null; }; } }, // בודק טבלת סוגים עם fallback ששומר על התנהגות הקוד עבור תווים לא מוכרים.
    { name: "inside-literal-bounds", setup: (api) => { api.ChessPosition.inside = function (row, col) { return row >= 0 && row <= 7 && col >= 0 && col <= 7; }; } }, // בודק החלפת בדיקת BOARD_SIZE בבדיקת גבול קבועה, בלי לשנות את התוצאה גם בקלטים לא שלמים.
]; // מסיים את הווריאציות.

const positions = [ // משתמש באותן ארבע עמדות כדי להשוות לכל התוצאות הקודמות.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // בודק פתיחה רגילה.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // בודק עמדה פתוחה.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // בודק עמדה צפופה.
    { name: "סיום חיילים", fen: "8/5pk1/6p1/3p4/3P4/6P1/5PK1/8 w - - 0 1" }, // בודק סיום עם מעט כלים.
]; // מסיים רשימת העמדות.

const DEPTH = 5; // קובע עומק קבוע לכל הגרסאות.
const REPEATS = 9; // מודד תשע חזרות אחרי חימום כדי לצמצם רעש.
const apis = new Map(variants.map((variant) => [variant.name, loadApi("v24-frequency-" + variant.name)])); // טוען כל מנוע פעם אחת כדי לאפשר ל-V8 להתחמם באופן עקבי.
for (const variant of variants) variant.setup(apis.get(variant.name)); // מחיל שינוי יחיד בכל סביבה, בלי לגעת במנוע המקורי.

const boundaryInputs = [-100000, -8, -1, -0.5, 0, 0.25, 1, 6.999, 7, 7.999, 8, 100000, NaN, Infinity, -Infinity, null, undefined, "0", "7", "8"]; // בודק גם ערכים גבוליים וערכי JavaScript שאינם מספר שלם רגיל.
const insideBaseApi = apis.get("מקור"); // שומר את בדיקת הגבולות המקורית כנקודת ייחוס.
const insideCandidateApi = apis.get("inside-literal-bounds"); // שומר את בדיקת הגבולות החלופית.
for (const row of boundaryInputs) for (const col of boundaryInputs) assert.equal(insideCandidateApi.ChessPosition.inside(row, col), insideBaseApi.ChessPosition.inside(row, col), "בדיקת הגבולות החלופית שינתה תוצאה עבור " + String(row) + "," + String(col)); // דורש שקילות בכל צירופי הקלט לפני מדידת מהירות.

function run(variantName, fen) { // מריץ חיפוש מלא בגרסה שנבחרה ובעמדה שנבחרה.
    const api = apis.get(variantName); // שולף את סביבת המנוע המתאימה.
    const position = parseFen(api, fen); // בונה עמדה נקייה לכל חזרה.
    const engine = new api.ChessSearchEngine(DEPTH, new Map(), 0); // יוצר מנוע בעומק חמש וללא הגבלת זמן.
    const startedAt = performance.now(); // מתחיל למדוד לאחר יצירת העמדה והמנוע.
    const [move, score, completedDepth, nodes] = engine.search(position); // מבצע את החיפוש המלא.
    return { move: moveName(api, move), score, depth: completedDepth, nodes, elapsedMs: performance.now() - startedAt }; // מחזיר תוצאה, צמתים וזמן.
} // מסיים חיפוש.

for (const position of positions) { // בודק כל עמדה בנפרד.
    const warmResults = new Map(); // שומר תוצאת חימום עבור כל גרסה.
    for (const variant of variants) warmResults.set(variant.name, run(variant.name, position.fen)); // מריץ חיפוש חימום בכל גרסה.
    const baseline = warmResults.get("מקור"); // מגדיר את מנוע הבסיס כנקודת השוואה.
    for (const variant of variants) { // מאמת את כל הווריאציות מול מנוע הבסיס.
        const result = warmResults.get(variant.name); // שולף תוצאת חימום.
        assert.deepEqual({ move: result.move, score: result.score, depth: result.depth, nodes: result.nodes }, { move: baseline.move, score: baseline.score, depth: baseline.depth, nodes: baseline.nodes }, variant.name + " שינה את תוצאת החיפוש ב-" + position.name); // דורש מהלך, ציון, עומק ומספר צמתים זהים.
    } // מסיים אימות חימום.

    const samples = new Map(variants.map((variant) => [variant.name, []])); // מכין מערך זמנים לכל גרסה.
    for (let round = 0; round < REPEATS; round += 1) { // מבצע תשע חזרות מלאות.
        const order = round % 2 === 0 ? variants : variants.slice().reverse(); // מחליף את סדר הגרסאות בכל סבב כדי להפחית הטיית חימום וסדר.
        for (const variant of order) { // מודד גרסה אחת.
            const result = run(variant.name, position.fen); // מריץ את החיפוש.
            assert.deepEqual({ move: result.move, score: result.score, depth: result.depth, nodes: result.nodes }, { move: baseline.move, score: baseline.score, depth: baseline.depth, nodes: baseline.nodes }, variant.name + " שינה את החיפוש ב-" + position.name + " בסבב " + round); // מוודא שהתוצאה נשארת זהה בכל חזרה.
            samples.get(variant.name).push(result.elapsedMs); // שומר את הזמן בקבוצת הגרסה המתאימה.
        } // מסיים מדידת גרסה.
    } // מסיים חזרות לעמדה.

    const baseMedian = median(samples.get("מקור")); // מחשב חציון של מנוע הבסיס.
    console.log("OP_PROFILE_COMPARE " + JSON.stringify({ position: position.name, depth: DEPTH, repeats: REPEATS, nodes: baseline.nodes, move: baseline.move, score: baseline.score, variants: variants.map((variant) => { const value = median(samples.get(variant.name)); return { name: variant.name, medianMs: Number(value.toFixed(2)), savedPercent: Number(((baseMedian - value) / baseMedian * 100).toFixed(2)) }; }) })); // מדפיס השוואת חציון וזמן שנחסך בכל עמדה.
} // מסיים את כל העמדות.

console.log("OP_PROFILE_COMPARE_OK: כל החלופות החזירו את אותו מהלך, ציון, עומק ומספר צמתים כמו מנוע הבסיס בכל החזרות."); // מאשר שהמדידה הושלמה ללא שינוי בהתנהגות השחמט.
