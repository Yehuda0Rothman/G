"use strict"; // מפעיל מצב קפדני כדי שכל כשל בניסוי יהיה גלוי.

/* מודד חלונות Aspiration שונים בחמש חזרות ובארבע עמדות, בלי לשנות את ההערכה. */

const assert = require("node:assert/strict"); // מאמת שהמהלך והציון נשארים זהים.
const fs = require("node:fs"); // קורא את המשחק.
const path = require("node:path"); // בונה נתיב קובץ.
const vm = require("node:vm"); // טוען מנועים בסביבות מבודדות.
const { performance } = require("node:perf_hooks"); // מודד זמני חיפוש.

const html = fs.readFileSync(path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V24-WITHOUT-PONDER.html"), "utf8"); // קורא את קובץ המשחק.
const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את קוד המנוע.
assert.ok(match, "לא נמצא קוד JavaScript במשחק"); // מאמת שהקובץ תקין.

function loadApi(source, label) { // טוען גרסת מנוע עם שינוי יחיד בחלון.
    const gameModule = { exports: {} }; // מכין אובייקט ייצוא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק ממשקי JavaScript למנוע.
    new vm.Script(source, { filename: label + ".js" }); // בודק תחביר.
    vm.runInNewContext(source, sandbox, { filename: label + ".js", timeout: 30000 }); // מריץ בסביבה מבודדת.
    return gameModule.exports; // מחזיר את מחלקות המשחק.
} // מסיים טעינת מנוע.

function parseFen(api, fen) { // מפענח FEN לעמדה מלאה.
    const parts = fen.split(" "); // מחלק את מחרוזת FEN לרכיבים.
    const position = new api.ChessPosition(); // יוצר עמדה בסיסית.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // מכין מערך שורה.
        for (const symbol of rank) { // עובר על תווי השורה.
            if (/^[1-8]$/.test(symbol)) { // ספרה מציינת משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף את המשבצות הריקות.
            } else row.push(symbol); // מוסיף כלי.
        } // מסיים את שורת הלוח.
        assert.equal(row.length, 8, "שורת FEN אינה תקינה"); // מוודא שמונה משבצות.
        return row; // מחזיר את השורה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד הכאה דרך הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לחשב מפתח עמדה מחדש.
    return position; // מחזיר עמדה.
} // מסיים פענוח FEN.

function moveName(api, move) { // ממיר מהלך לסימון קצר להשוואה.
    return move ? api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || "") : "none"; // מחזיר מוצא, יעד והכתרה.
} // מסיים המרת מהלך.

function median(values) { // מחזיר חציון של מערך מדידות.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק בסדר עולה.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חישוב חציון.

const originalSource = match[1]; // שומר את קוד המנוע המקורי.
const windows = [ // מגדיר ארבעה מצבי חלון.
    { name: "45", code: originalSource }, // נקודת ייחוס: רוחב ברירת המחדל.
    { name: "90", code: originalSource.replace("let window = depth >= 3 ? 45 : ChessSearchEngine.INF;", "let window = depth >= 3 ? 90 : ChessSearchEngine.INF;") }, // חלון כפול.
    { name: "135", code: originalSource.replace("let window = depth >= 3 ? 45 : ChessSearchEngine.INF;", "let window = depth >= 3 ? 135 : ChessSearchEngine.INF;") }, // חלון רחב פי שלושה.
    { name: "מלא", code: originalSource.replace("let window = depth >= 3 ? 45 : ChessSearchEngine.INF;", "let window = ChessSearchEngine.INF;") }, // בלי Aspiration.
]; // מסיים חלונות.

for (const variant of windows.slice(1)) assert.notEqual(variant.code, originalSource, "לא בוצע שינוי חלון עבור " + variant.name); // מוודא שכל וריאציה שאינה נקודת הייחוס שינתה את חלון החיפוש.
const positions = [ // בודק פתיחה, אמצע פתוח, מרכז סגור וסיום.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // 20 מהלכים חוקיים.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // עמדה פתוחה.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // עמדה צפופה.
    { name: "סיום חיילים", fen: "8/5pk1/6p1/3p4/3P4/6P1/5PK1/8 w - - 0 1" }, // מעט כלים.
]; // מסיים עמדות.
const repeats = 5; // חמש חזרות לכל חלון.

for (const positionInfo of positions) { // בודק כל עמדה.
    const samples = new Map(windows.map((variant) => [variant.name, []])); // מכין מערך זמני לכל חלון.
    const results = new Map(); // שומר תוצאת חיפוש קבועה לכל חלון.
    let crossWindowBaseline = null; // שומר את המהלך והציון של חלון הבסיס להשוואה בין החלונות.
    const apis = new Map(windows.map((variant) => [variant.name, loadApi(variant.code, "aspiration-" + variant.name)])); // טוען כל חלון פעם אחת בסביבה נפרדת.
    for (let round = 0; round < repeats + 1; round += 1) { // מריץ חימום ועוד חמש חזרות.
        const order = round % 2 ? windows.slice().reverse() : windows; // הופך סדר לסירוגין כדי להפחית הטיית חימום.
        for (const variant of order) { // מודד את החלון הנוכחי.
            const api = apis.get(variant.name); // שולף ממשק מנוע מתאים.
            const position = parseFen(api, positionInfo.fen); // יוצר עמדה חדשה.
            const engine = new api.ChessSearchEngine(5); // קובע עומק קבוע.
            const startedAt = performance.now(); // מתחיל מדידת זמן.
            const [move, score, depth, nodes] = engine.search(position); // מחפש בעומק חמש.
            const elapsedMs = performance.now() - startedAt; // עוצר מדידת זמן.
            assert.equal(depth, 5, variant.name + " לא השלים עומק 5 ב-" + positionInfo.name); // מבטיח שכל הגרסאות השלימו אותו עומק.
            const result = { move: moveName(api, move), score, depth, nodes }; // שומר תוצאת חיפוש שאינה תלויה בזמן.
            const comparableResult = { move: result.move, score: result.score, depth: result.depth }; // משאיר רק נתונים שאמורים להיות זהים גם בין חלונות שונים.
            if (crossWindowBaseline) assert.deepEqual(comparableResult, crossWindowBaseline, variant.name + " שינה את המהלך או הציון ב-" + positionInfo.name); // מוודא שכל חלונות החיפוש מסיימים באותו מהלך ובאותו ציון.
            else crossWindowBaseline = comparableResult; // שומר את תוצאת חלון 45 כנקודת הייחוס.
            if (results.has(variant.name)) assert.deepEqual(result, results.get(variant.name), variant.name + " אינו עקבי בין חזרות ב-" + positionInfo.name); // מוודא שהמהלך, הציון, העומק ומספר הצמתים קבועים בכל חלון.
            else results.set(variant.name, result); // שומר את תוצאת החיפוש הראשונה עבור החלון.
            if (round > 0) samples.get(variant.name).push(elapsedMs); // שומר חמש חזרות אחרי החימום.
        } // מסיים סבב חלונות.
    } // מסיים חימום וחזרות.
    const baseMs = median(samples.get("45")); // מחשב חציון של חלון 45 כנקודת ייחוס.
    console.log("Aspiration — " + positionInfo.name); // מציג שם עמדה.
    for (const variant of windows) { // מדפיס את מדדי כל חלון.
        const time = median(samples.get(variant.name)); // מחשב חציון זמן.
        console.log(JSON.stringify({ window: variant.name, ...results.get(variant.name), medianMs: Number(time.toFixed(2)), savedPercent: Number(((baseMs - time) / baseMs * 100).toFixed(2)) })); // מדווח חציון ושיפור מול ברירת המחדל.
    } // מסיים הצגת חלונות.
} // מסיים את כל העמדות.
console.log("בדיקת Aspiration הושלמה: כל החלונות החזירו אותו מהלך וציון, וכל חלון היה עקבי בחמש חזרות."); // מאשר עקביות.
