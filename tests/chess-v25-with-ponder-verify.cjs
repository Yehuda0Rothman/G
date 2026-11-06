"use strict"; // מפעיל מצב קפדני כדי לזהות שגיאות גם בקובץ הבדיקות.

/* בדיקה רחבה ל-V25: חוקים, משחקים שלמים, שעון, מחשב, היסטוריה וממשק דפדפן. */

const assert = require("node:assert/strict"); // מאפשר לעצור בדיקה כאשר התוצאה אינה תואמת לציפייה.
const fs = require("node:fs"); // קורא את קובץ המשחק המקורי מהמאגר.
const http = require("node:http"); // מפעיל שרת מקומי קטן עבור דפדפן הבדיקה.
const path = require("node:path"); // בונה נתיבי קבצים באופן שאינו תלוי במערכת ההפעלה.
const vm = require("node:vm"); // טוען את מחלקות המשחק בסביבה מבודדת לבדיקת החוקים.
const { chromium } = require("playwright"); // מפעיל Chromium אמיתי כדי לבדוק את הממשק כפי שמשתמש רואה אותו.

const GAME_FILE = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html"); // מצביע לקובץ HTML העצמאי של v18.
const html = fs.readFileSync(GAME_FILE, "utf8"); // קורא את כל המשחק כמסמך UTF-8.
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i); // מאתר את קוד JavaScript היחיד שמוטמע במשחק.
assert.ok(scriptMatch, "לא נמצא קוד JavaScript בתוך קובץ המשחק"); // מוודא שהקובץ מכיל את מנוע המשחק.

const gameModule = { exports: {} }; // יוצר אובייקט ייצוא כדי לקבל גישה למחלקות לצורך בדיקות.
const sandbox = { // מגדיר לסביבת הקוד את ממשקי JavaScript הדרושים.
    module: gameModule, // מאפשר לקובץ המשחק לייצא את המחלקות שלו.
    exports: gameModule.exports, // שומר תאימות למנגנון הייצוא של Node.js.
    console, // מאפשר לקוד להציג הודעות בדיקה.
    performance: require("node:perf_hooks").performance, // מספק מדידת זמן מדויקת לחיפוש.
    setTimeout, // מספק תזמון רגיל לקוד המשחק.
    clearTimeout, // מאפשר לבטל תזמון שנוצר.
    setInterval, // מספק שעון מחזורי למחלקת השעון.
    clearInterval, // מאפשר לעצור שעון מחזורי.
    Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise, // מספק טיפוסים מובנים שבהם משתמש המשחק.
}; // מסיים את הגדרת סביבת ההרצה המבודדת.
new vm.Script(scriptMatch[1], { filename: "AI-STANDALONE-CHESS-V25-WITH-PONDER.js" }); // בודק את תחביר קוד המשחק לפני הרצה.
vm.runInNewContext(scriptMatch[1], sandbox, { filename: "AI-STANDALONE-CHESS-V25-WITH-PONDER.js", timeout: 20000 }); // מריץ את קוד המשחק מחוץ לדפדפן ומוודא שהטעינה מסתיימת.
const api = gameModule.exports; // שומר גישה למחלקות המשחק ולמנוע החיפוש.
assert.ok(api.ChessGame && api.ChessPosition && api.ChessSearchEngine, "מחלקות המשחק לא יוצאו לבדיקות"); // מוודא שקיבלנו את הרכיבים המרכזיים.

let passed = 0; // סופר בדיקות שעברו.
let failed = 0; // סופר בדיקות שנכשלו.

function test(name, body) { // מריץ בדיקה אחת ומאפשר להמשיך גם אם בדיקה אחרת נכשלת.
    try { // פותח אזור מוגן עבור הבדיקה.
        body(); // מריץ את תנאי הבדיקה.
        passed += 1; // מגדיל את מספר הבדיקות שעברו.
        console.log("עבר: " + name); // מדפיס שם בדיקה מוצלחת.
    } catch (error) { // תופס שגיאה כדי שלא להסתיר את שאר תוצאות הבדיקה.
        failed += 1; // מגדיל את מספר הבדיקות שנכשלו.
        console.error("נכשל: " + name + " — " + (error.stack || error.message)); // מדפיס את שם הבדיקה ואת פירוט התקלה.
    } // מסיים טיפול בתוצאה.
} // מסיים את פונקציית בדיקה.

test("איפוס בחירת כלי מנקה גם את היעדים", () => { // מוודא שהמתודה החדשה מאפסת את שני חלקי הבחירה יחד.
    const state = new api.ChessState(); // יוצר מצב משחק עצמאי לצורך בדיקת האיפוס.
    state.selected = { row: 6, col: 4 }; // מגדיר כלי שנבחר בלוח.
    state.selectedMoves = [{ to: { row: 5, col: 4 } }, { to: { row: 4, col: 4 } }]; // מוסיף יעדים שנשמרו עבור הכלי.
    state.clearSelection(); // מפעיל את פעולת האיפוס המשותפת.
    assert.equal(state.selected, null, "הכלי שנבחר לא אופס"); // מוודא שאין עוד כלי נבחר.
    assert.equal(state.selectedMoves.length, 0, "יעדי הבחירה לא נוקו"); // מוודא שלא נשארו יעדים מהבחירה הקודמת.
}); // מסיים בדיקת איפוס הבחירה.

// בודק שלקובץ העצמאי יש סמל שחמט שאינו תלוי בקובץ חיצוני.
test("לשונית הדפדפן מציגה סמל שחמט עצמאי", () => { // מגדיר בדיקה נפרדת לסמל שמופיע לצד שם הדף.
    const faviconMatch = html.match(/<link\s+rel="icon"\s+type="image\/svg\+xml"\s+href="(data:image\/svg\+xml,[^"]+)"\s*\/?>/i); // מאתר את קישור הסמל ומוודא שהוא מוטמע בתוך קובץ ה-HTML.
    assert.ok(faviconMatch, "לא הוגדר סמל לשונית עצמאי בפורמט SVG"); // נכשל אם אין סמל לשונית או שהוא תלוי בקובץ חיצוני.
    const faviconSvg = decodeURIComponent(faviconMatch[1].slice("data:image/svg+xml,".length)); // מפענח את נתוני ה-SVG מתוך כתובת הנתונים.
    assert.match(faviconSvg, /<svg\b/i, "נתוני הסמל אינם מכילים תג SVG"); // בודק שכתובת הסמל מכילה מסמך SVG.
    assert.ok(faviconSvg.includes("♞"), "סמל לשונית השחמט אינו מכיל סוס"); // מוודא שהסמל כולל צורת כלי שחמט.
}); // מסיים את בדיקת סמל הלשונית.

function parseFen(fen, target = new api.ChessPosition()) { // בונה עמדה מלאה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד לוח, תור, הצרחות, יעד הכאה ומונים.
    assert.equal(parts.length, 6, "מחרוזת FEN חייבת להכיל שישה חלקים"); // מוודא שמבנה המחרוזת מלא.
    target.board = parts[0].split("/").map((rank) => { // מפענח כל אחת משמונה שורות הלוח.
        const row = []; // מכין שורה חדשה.
        for (const symbol of rank) { // עובר על כל תו בשורת FEN.
            if (/^[1-8]$/.test(symbol)) { // מזהה מספר שמייצג משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף את מספר המשבצות הריקות.
            } else { // מטפל באות שמייצגת כלי שחמט.
                row.push(symbol); // מוסיף את הכלי לשורה.
            } // מסיים פענוח של תו אחד.
        } // מסיים פענוח של שורה אחת.
        assert.equal(row.length, 8, "שורה ב-FEN לא מכילה שמונה משבצות"); // בודק שכל שורה מלאה.
        return row; // מחזיר את שורת הלוח שפוענחה.
    }); // מסיים פענוח שמונה שורות.
    assert.equal(target.board.length, 8, "לוח FEN לא מכיל שמונה שורות"); // בודק את מספר שורות הלוח.
    target.turn = parts[1]; // קובע מי בתור לפי FEN.
    target.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // מעדכן את זכויות ההצרחה.
    target.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // ממיר יעד הכאה דרך הילוכו לאינדקסים.
    target.halfmoveClock = Number(parts[4]); // שומר את מספר חצאי המהלכים ללא חייל או הכאה.
    target.fullmoveNumber = Number(parts[5]); // שומר את מספר המהלך המלא.
    target.kingCache = { w: null, b: null }; // מאפס מטמון מלכים כדי שלא יישאר מיקום מהלוח הקודם.
    target._zobristValid = false; // מבקש לחשב מחדש את טביעת האצבע של העמדה.
    return target; // מחזיר עמדה שמוכנה לייצור מהלכים.
} // מסיים פענוח FEN.

function square(squareName) { // ממיר סימון שחמט כמו e4 למיקום במערך.
    return { row: 8 - Number(squareName[1]), col: "abcdefgh".indexOf(squareName[0]) }; // מחשב שורה ועמודה לפי סימון השחמט.
} // מסיים המרת משבצת.

function findMove(position, uci) { // מוצא מהלך חוקי לפי סימון UCI כגון e2e4 או a7a8q.
    const from = square(uci.slice(0, 2)); // ממיר את משבצת המוצא.
    const to = square(uci.slice(2, 4)); // ממיר את משבצת היעד.
    const promotion = uci.length === 5 ? uci[4] : null; // קורא סוג כלי הכתרה אם הוא נדרש.
    return position.generateAllLegalMoves().find((move) => move.from.row === from.row && move.from.col === from.col && move.to.row === to.row && move.to.col === to.col && (move.promotion || null) === promotion); // מחזיר רק מהלך שעומד בכל פרטי הסימון.
} // מסיים איתור מהלך חוקי.

function perft(position, depth) { // סופר את מספר רצפי המהלכים החוקיים עד לעומק המבוקש.
    if (depth === 0) return 1; // עמדה שהגיעה לעומק אפס נספרת פעם אחת.
    let nodes = 0; // מאתחל את מונה רצפי המהלכים.
    for (const move of position.generateAllLegalMoves()) { // עובר על כל המהלכים החוקיים בעמדה.
        const child = position.clone(); // מעתיק את העמדה כדי לא לשנות את המקור.
        child.applyMove(move); // מבצע את המהלך על העותק.
        nodes += perft(child, depth - 1); // מוסיף את מספר ההמשכים של המהלך.
    } // מסיים את כל המהלכים בעמדה.
    return nodes; // מחזיר את מספר המצבים שנמצאו.
} // מסיים ספירת Perft.

function moveKey(move) { // הופך מהלך למחרוזת יציבה לצורך בדיקות והשוואות.
    return api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || ""); // מחבר מוצא, יעד וסוג הכתרה.
} // מסיים יצירת מזהה מהלך.

function setGameFen(game, fen) { // מעביר משחק קיים לעמדת FEN בלי להחליף את מחלקת המצב.
    parseFen(fen, game.state); // טוען את הלוח ואת נתוני העמדה לתוך מצב המשחק.
    game.state.positionCounts.clear(); // מנקה היסטוריית חזרות מהמשחק הקודם.
    const legal = game.state.generateAllLegalMoves(); // מחשב מהלכים חוקיים בעמדה החדשה.
    game.state.positionCounts.set(game.state.positionKey(legal), 1); // רושם את העמדה הנוכחית כהופעה ראשונה.
    game.state.drawClaims = game.state.getDrawClaims(legal); // מחשב מחדש אפשרויות בקשת תיקו.
    game.history.reset(game.state); // מאתחל היסטוריה לעמדה החדשה.
} // מסיים טעינת FEN למשחק.

function newCoreGame(fen = null) { // מכין משחק מלא ללא ממשק כדי לבחון רצפי מהלכים וקביעת תוצאות.
    const game = new api.ChessGame(null); // יוצר משחק עם אותן מחלקות שמשמשות בדפדפן.
    game.setTimeControl(0, 0); // בוחר משחק ללא מגבלת זמן כדי שהבדיקות יהיו דטרמיניסטיות.
    if (fen) setGameFen(game, fen); // טוען עמדה מיוחדת אם הבדיקה דורשת אחת.
    game.startTimedGame(); // מפעיל את מצב המשחק בלי ליצור שעון מחזורי.
    return game; // מחזיר משחק פעיל שמוכן לקבל מהלכים.
} // מסיים יצירת משחק בדיקה.

function playUci(game, uci) { // מבצע מהלך במשחק דרך אותו מסלול commitMove של המשחק.
    const move = findMove(game.state, uci); // מחפש מהלך חוקי בעמדה הנוכחית.
    assert.ok(move, "המהלך " + uci + " אינו חוקי בעמדה הנוכחית"); // עוצר אם רצף הבדיקה ביקש מהלך לא חוקי.
    game.commitMove(move); // מבצע את המהלך ומפעיל עדכון היסטוריה, תיקו ותוצאת משחק.
} // מסיים ביצוע מהלך בדיקה.

function expectedPerft(fen, depths, expected, label) { // משווה ספירת מהלכים לתוצאות ייחוס ידועות.
    const position = parseFen(fen); // בונה את העמדה הנבדקת.
    const actual = depths.map((depth) => perft(position.clone(), depth)); // מחשב ספירה נפרדת לכל עומק.
    assert.deepEqual(actual, expected, label + ": תוצאות Perft אינן תואמות"); // מחייב התאמה מדויקת לתוצאות הייחוס.
} // מסיים בדיקת Perft.

test("Perft — עמדת פתיחה עד עומק 4", () => { // בודק תנועות בסיסיות, הכאות, הצרחות וחוקיות המלך בעמדת הפתיחה.
    expectedPerft("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", [1, 2, 3, 4], [20, 400, 8902, 197281], "פתיחה"); // משווה לארבע תוצאות הייחוס התקניות.
}); // מסיים בדיקת פתיחה.

test("Perft — Kiwipete עם הצרחות וריתוקים עד עומק 3", () => { // בודק עמדה מורכבת עם זכויות הצרחה, ריתוקים ואיומים.
    expectedPerft("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [1, 2, 3], [48, 2039, 97862], "Kiwipete"); // משווה לתוצאות הייחוס של העמדה.
}); // מסיים בדיקת Kiwipete.

test("Perft — עמדה טקטית שלישית עד עומק 4", () => { // בודק סיום עם מלכים, צריחים וחיילים חסומים.
    expectedPerft("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [1, 2, 3, 4], [14, 191, 2812, 43238], "עמדה שלישית"); // משווה לרצפי המהלכים הידועים.
}); // מסיים בדיקה טקטית שלישית.

test("Perft — עמדה רביעית עם הכתרות ומט עד עומק 3", () => { // בודק מצב צפוף עם הכתרות, שח ומהלכי מלך מוגבלים.
    expectedPerft("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [1, 2, 3], [6, 264, 9467], "עמדה רביעית"); // משווה לתוצאות הייחוס.
}); // מסיים בדיקה רביעית.

test("Perft — עמדה חמישית עם הכתרה וקידום חייל עד עומק 3", () => { // בודק הכתרה תוך כדי איומים טקטיים.
    expectedPerft("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [1, 2, 3], [44, 1486, 62379], "עמדה חמישית"); // משווה לתוצאות הייחוס.
}); // מסיים בדיקה חמישית.

test("Perft — עמדה שישית עם כלים רבים עד עומק 3", () => { // בודק מיקום אמצע משחק צפוף עם כל סוגי הכלים.
    expectedPerft("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", [1, 2, 3], [46, 2079, 89890], "עמדה שישית"); // משווה לתוצאות הייחוס.
}); // מסיים בדיקה שישית.

test("תנועת חייל כפולה, תנועה קדימה והכאה אלכסונית", () => { // בודק את שלושת סוגי הפעולה הבסיסיים של חייל.
    const position = new api.ChessPosition(); // יוצר עמדת פתיחה.
    assert.ok(findMove(position, "e2e4"), "חייל לא יכול להתקדם שתי משבצות מהפתיחה"); // בודק קידום כפול.
    assert.ok(findMove(position, "e2e3"), "חייל לא יכול להתקדם משבצת אחת"); // בודק קידום רגיל.
    assert.equal(findMove(position, "e2d3"), undefined, "חייל אינו אמור להכות באלכסון למשבצת ריקה"); // מוודא שאין הכאה בלי כלי.
}); // מסיים בדיקת תנועת חייל.

test("פרש קופץ מעל כלים ומוגבל לשמונה כיוונים חוקיים", () => { // בודק שהפרש אינו נתקע מאחורי כלים ומפיק את יעדיו התקניים.
    const position = new api.ChessPosition(); // יוצר עמדת פתיחה.
    const moves = Array.from(position.generateLegalMoves(7, 6), moveKey).sort(); // אוסף מהלכים מהפרש שב-g1.
    assert.deepEqual(moves, ["g1f3", "g1h3"], "מהלכי הפרש בפתיחה השתנו"); // דורש רק את שתי הקפיצות הפנויות.
}); // מסיים בדיקת פרש.

test("הכאה דרך הילוכו מסירה את החייל הנכון", () => { // בודק שהחייל שנתפס אינו נמצא במשבצת היעד.
    const position = parseFen("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"); // יוצר עמדה שבה הלבן יכול להכות דרך הילוכו.
    const move = findMove(position, "e5d6"); // מאתר את מהלך ההכאה דרך הילוכו.
    assert.ok(move && move.enPassant, "המהלך דרך הילוכו לא נוצר"); // מוודא שהמהלך מסומן בסוג הנכון.
    position.applyMove(move); // מבצע את המהלך.
    assert.equal(position.board[3][3], null, "החייל השחור ב-d5 לא הוסר"); // בודק שמשבצת d5 התרוקנה.
    assert.equal(position.board[2][3], "P", "החייל הלבן לא הגיע ל-d6"); // בודק שמשבצת d6 מכילה את החייל הלבן.
}); // מסיים בדיקת הכאה דרך הילוכו.

test("makeMove ו-unmakeMove משחזרים הכאה דרך הילוכו ואת מפתח Zobrist", () => { // בודק את מסלול החיפוש הזמני, ולא רק את עדכון הלוח הקבוע.
    const position = parseFen("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"); // יוצר עמדה שבה הלבן יכול להכות את החייל השחור ב-d5 דרך d6.
    const beforeBoard = position.board.map((row) => row.slice()); // שומר עותק של כל משבצות הלוח לפני המהלך.
    const beforeTurn = position.turn; // שומר את הצד שהיה בתור.
    const beforeEnPassant = { ...position.enPassant }; // שומר את יעד ההכאה דרך הילוכו.
    const beforeHalfmove = position.halfmoveClock; // שומר את מונה חצאי-המהלכים.
    const beforeFullmove = position.fullmoveNumber; // שומר את מספר המהלך המלא.
    const beforeKey = position.positionKey(); // מחשב ושומר את מפתח Zobrist לפני המהלך.
    const move = findMove(position, "e5d6"); // מאתר את ההכאה החוקית דרך הילוכו.
    assert.ok(move && move.enPassant, "לא נוצר מהלך הכאה דרך הילוכו"); // מוודא שזה אכן מהלך EP.
    const undo = position.makeMove(move); // מבצע את המהלך במסלול שבו משתמש מנוע החיפוש.
    assert.equal(position.board[3][4], null, "החייל הלבן לא יצא מ-e5"); // מוודא שמשבצת המוצא התרוקנה.
    assert.equal(position.board[3][3], null, "החייל השחור ב-d5 לא הוסר"); // מוודא שהחייל שנלכד הוסר ממשבצת סמוכה.
    assert.equal(position.board[2][3], "P", "החייל הלבן לא הגיע ל-d6"); // מוודא שהחייל הגיע ליעד דרך-הילוכו.
    assert.equal(position.halfmoveClock, 0, "מונה חצאי-המהלכים לא התאפס אחרי הכאה"); // הכאה חייבת לאפס את המונה.
    assert.equal(position.enPassant, null, "יעד דרך-הילוכו נשאר פעיל אחרי המהלך"); // אפשרות EP קודמת פגה אחרי המהלך.
    const expectedChild = parseFen("4k3/8/3P4/8/8/8/8/4K3 b - - 0 1"); // בונה את אותה עמדה צפויה באופן עצמאי מ-FEN.
    assert.equal(position.positionKey(), expectedChild.positionKey(), "מפתח Zobrist לאחר EP אינו תואם לעמדה שנוצרה"); // בודק שמפתח הכלים, התור והזכויות עודכנו לפי הלוח.
    position.unmakeMove(move, undo); // מבטל את המהלך הזמני ומחזיר את העמדה לשורש.
    assert.deepEqual(position.board, beforeBoard, "הלוח לא שוחזר במלואו אחרי unmakeMove"); // דורש שכל כלי יחזור למשבצת המקורית.
    assert.equal(position.turn, beforeTurn, "התור לא שוחזר"); // בודק את הצד שבתור.
    assert.deepEqual(position.enPassant, beforeEnPassant, "יעד דרך-הילוכו לא שוחזר"); // בודק שחזור מידע זמני.
    assert.equal(position.halfmoveClock, beforeHalfmove, "מונה חצאי-המהלכים לא שוחזר"); // בודק שחזור מונה.
    assert.equal(position.fullmoveNumber, beforeFullmove, "מספר המהלך המלא לא שוחזר"); // בודק שחזור מונה מהלכים.
    assert.equal(position.positionKey(), beforeKey, "מפתח Zobrist לא חזר בדיוק לערך המקורי"); // מוודא שהמפתח שוחזר ללא סטייה.
}); // מסיים בדיקת שחזור מלא של הכאה דרך הילוכו.

test("Quiescence מבחין בין מט לפט ואינו מחזיר ציון stand-pat במט", () => { // מוודא שחיפוש השקט מזהה נכון את שני מקרי הסיום.
    const engine = new api.ChessSearchEngine(1); // יוצר מנוע בדיקה קטן ללא מגבלת זמן.
    const checkmate = parseFen("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 2"); // טוען את עמדת המט לאחר Fool's Mate.
    assert.equal(checkmate.isInCheck("w"), true, "עמדת המט אינה מסומנת כשח"); // מוודא שהמלך באמת בשח.
    assert.equal(checkmate.generateAllLegalMoves().length, 0, "לעמדה שאמורה להיות מט יש מהלך חוקי"); // מוודא שאין התחמקות.
    const mateScore = engine.quiescence(checkmate, -api.ChessSearchEngine.INF, api.ChessSearchEngine.INF, 0, 1); // מריץ Quiescence ישירות על עמדת המט.
    assert.equal(mateScore, -api.ChessSearchEngine.MATE, "Quiescence לא החזיר ציון מט כאשר המלך בשח ואין התחמקות"); // דורש החזרת ציון מט ולא הערכה סטטית.
    const stalemate = parseFen("7k/5K2/6Q1/8/8/8/R7/8 b - - 0 1"); // טוען את עמדת הפט שנבדקה גם במשחק המלא.
    assert.equal(stalemate.isInCheck("b"), false, "עמדת הפט מסומנת בטעות כשח"); // מוודא שהמלך אינו מאוים.
    assert.equal(stalemate.generateAllLegalMoves().length, 0, "לעמדת הפט יש מהלך חוקי"); // מוודא שאין מהלך, אך אין שח.
    const stalemateScore = engine.quiescence(stalemate, -api.ChessSearchEngine.INF, api.ChessSearchEngine.INF, 0, 1); // מריץ Quiescence על עמדת פט.
    assert.equal(stalemateScore, 0, "Quiescence לא החזיר תיקו בעמדת פט"); // פט חייב להחזיר אפס ולא beta או stand-pat.
}); // מסיים בדיקות Quiescence למט ולפט.

test("הכאה דרך הילוכו אסורה אם היא חושפת את המלך לשח", () => { // בודק מקרה קצה שבו ההכאה פותחת קו צריח אל המלך.
    const position = parseFen("k7/8/8/4KPpr/8/8/8/8 w - g6 0 1"); // מציב מלך לבן, חיילים וצריח שחוסם את קו האיום.
    assert.equal(findMove(position, "f5g6"), undefined, "התקבלה הכאה דרך הילוכו שחושפת את המלך לשח"); // דורש שהמהלך הבלתי חוקי יוסר.
}); // מסיים בדיקת חוקיות דרך הילוכו.

test("הכתרה מציעה את כל ארבעת הכלים גם במהלך רגיל וגם בהכאה", () => { // בודק הכתרה למלכה, צריח, רץ ופרש.
    const position = parseFen("1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1"); // מציב חייל לבן בשורה השביעית וצריח שחור ב-b8.
    const promotions = position.generateAllLegalMoves().filter((move) => move.promotion); // אוסף את כל מהלכי ההכתרה.
    assert.equal(promotions.length, 8, "לא נמצאו שמונה אפשרויות הכתרה"); // מצפה לארבע הכתרות קדימה וארבע בהכאה.
    assert.deepEqual([...new Set(promotions.map((move) => move.promotion))].sort(), ["b", "n", "q", "r"], "סוגי ההכתרה אינם מלאים"); // מוודא שקיימים ארבעת סוגי הכלים.
}); // מסיים בדיקת הכתרה.

test("כל ארבע ההכתרות מבוצעות בפועל במהלך רגיל ובהכאה", () => { // בודק שלא רק נוצרים מהלכי הכתרה, אלא גם שהכלי החדש נשמר בלוח.
    const fen = "1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1"; // מציב חייל לבן ב-a7 וצריח שחור ב-b8 כדי לאפשר הכתרה קדימה ובהכאה.
    for (const promotion of ["q", "r", "b", "n"]) { // עובר על מלכה, צריח, רץ ופרש.
        const game = newCoreGame(fen); // מתחיל משחק חדש מהעמדה המיוחדת.
        playUci(game, "a7a8" + promotion); // מבצע הכתרה רגילה דרך מנגנון המהלכים של המשחק.
        assert.equal(game.state.board[0][0], promotion.toUpperCase(), "הכתרה רגילה נכשלה עבור " + promotion); // מוודא שהכלי הנכון הוצב ב-a8.
        const captureGame = newCoreGame(fen); // מתחיל משחק נפרד כדי לבדוק גם הכתרה בהכאה.
        playUci(captureGame, "a7b8" + promotion); // מכה את הצריח השחור ומכתיר באותו מהלך.
        assert.equal(captureGame.state.board[0][1], promotion.toUpperCase(), "הכתרה בהכאה נכשלה עבור " + promotion); // מוודא שהכלי החדש נמצא ב-b8.
        assert.deepEqual(Array.from(captureGame.state.capturedBy.w), ["r"], "הצריח שנלקח לא נרשם כשבוי בהכתרה"); // בודק שהכאת הצריח נשמרה בניקוד השבויים.
    } // מסיים בדיקה של שמונה מסלולי הכתרה.
}); // מסיים בדיקת ביצוע ההכתרות.

test("הצרחה קצרה וארוכה מזיזות גם את הצריח ומסירות זכויות", () => { // בודק שתי אפשרויות ההצרחה של הלבן.
    const position = parseFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1"); // יוצר לוח ריק עם מלכים וצריחים בארבע הפינות.
    const moves = position.generateAllLegalMoves(); // מחשב מהלכים חוקיים.
    for (const [uci, kingSquare, rookSquare] of [["e1g1", "g1", "f1"], ["e1c1", "c1", "d1"]]) { // בודק כל צד של הצרחה בנפרד.
        const child = position.clone(); // משאיר את העמדה המקורית לבדיקה השנייה.
        const move = findMove(child, uci); // מוצא את מהלך ההצרחה החוקי.
        assert.ok(move && move.castle, "הצרחה " + uci + " לא נמצאה"); // מוודא שהמהלך סומן כהצרחה.
        child.applyMove(move); // מבצע את ההצרחה.
        assert.equal(child.board[square(kingSquare).row][square(kingSquare).col], "K", "המלך לא הגיע למשבצת ההצרחה"); // בודק את מיקום המלך.
        assert.equal(child.board[square(rookSquare).row][square(rookSquare).col], "R", "הצריח לא הועבר לצד המלך"); // בודק את מיקום הצריח.
        assert.equal(child.castling.wK, false, "זכות ההצרחה הקצרה לא הוסרה לאחר תנועת המלך"); // מוודא שאי אפשר להצריח שוב.
        assert.equal(child.castling.wQ, false, "זכות ההצרחה הארוכה לא הוסרה לאחר תנועת המלך"); // מוודא ששתי הזכויות הוסרו.
    } // מסיים בדיקת שתי ההצרחות.
    assert.equal(moves.filter((move) => move.castle).length, 2, "לא נוצרו שתי אפשרויות ההצרחה"); // מוודא ששתי ההצרחות היו זמינות.
}); // מסיים בדיקת הצרחה.

test("הצרחה אסורה כאשר המלך עובר במשבצת מותקפת", () => { // בודק שהמלך לא יכול לעבור דרך f1 תחת התקפת צריח.
    const position = parseFen("k4r2/8/8/8/8/8/8/4K2R w K - 0 1"); // ממקם צריח שחור על אותו טור של משבצת המעבר.
    assert.equal(findMove(position, "e1g1"), undefined, "הצרחה עברה דרך משבצת מותקפת"); // דורש שהצרחה לא תופיע ברשימת המהלכים.
}); // מסיים בדיקת הצרחה תחת איום.

test("מלך וצריח מרותקים אינם יכולים להשאיר את המלך בשח", () => { // בודק שהסינון החוקי מסיר תנועת כלי שחושפת את המלך.
    const position = parseFen("4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1"); // מציב צריח לבן בין מלך לבן לצריח שחור.
    assert.equal(findMove(position, "e2f2"), undefined, "התקבלה תנועת צריח שמשאירה את המלך תחת שח"); // בודק ריתוק אנכי.
}); // מסיים בדיקת ריתוק.

test("המלך לא יכול לנחות במשבצת שמותקפת בידי היריב", () => { // בודק חסימת תנועת מלך אל אזור מסוכן.
    const position = parseFen("k7/8/8/8/8/8/7r/4K3 w - - 0 1"); // מציב צריח שחור ב-h2 שתוקף את e2 לאורך השורה השנייה.
    assert.equal(findMove(position, "e1e2"), undefined, "המלך נכנס למשבצת מותקפת"); // מוודא שתנועת המלך נדחית.
}); // מסיים בדיקת הגנת המלך.

test("מפתח Zobrist נשאר מספר שלם בטוח של 53 ביט", () => { // בודק שאין גלישת מספרים כאשר מחברים את שני חצאי המפתח.
    const position = new api.ChessPosition(); // יוצר עמדה תקינה שממנה נוכל להציב ערכי קצה למפתח.
    position.zobristHi = 0xffffffff; // מציב את הערך המרבי האפשרי בחצי העליון של Zobrist.
    position.zobristLo = 0xffffffff; // מציב את הערך המרבי האפשרי בחצי התחתון של Zobrist.
    position._zobristValid = true; // מסמן שהערכים שהצבנו הם המקור שה-positionKey צריך לארוז.
    const key = position.positionKey(); // מפעיל את פעולת האריזה ללא חישוב hash מחדש.
    assert.equal(key, Number.MAX_SAFE_INTEGER, "מפתח Zobrist לא הגיע לערך הבטוח המרבי הצפוי"); // הגבול העליון אמור להיות בדיוק 2 בחזקת 53 פחות 1.
    assert.ok(Number.isSafeInteger(key), "מפתח Zobrist יצא מתחום המספרים השלמים הבטוחים של JavaScript"); // מוודא שהמספר מדויק ואינו מעוגל.
}); // מסיים בדיקת טווח בטוח למפתח Zobrist.

test("צבעי המשבצות נשמרים גם כשהלוח מתהפך לשחור", () => { // בודק מתמטית את זוגיות הצבעים אחרי סיבוב של 180 מעלות.
    for (let displayRow = 0; displayRow < 8; displayRow += 1) { // עובר על כל שורות התצוגה.
        for (let displayCol = 0; displayCol < 8; displayCol += 1) { // עובר על כל עמודות התצוגה.
            const row = 7 - displayRow; // ממפה שורת תצוגה לשורה האמיתית כשהלוח הפוך.
            const col = 7 - displayCol; // ממפה עמודת תצוגה לעמודה האמיתית כשהלוח הפוך.
            assert.equal((row + col) % 2, (displayRow + displayCol) % 2, "צבע משבצת השתנה לאחר היפוך ב-" + displayRow + "," + displayCol); // סיבוב 180 מעלות שומר על זוגיות row+col.
        } // מסיים מעבר עמודות.
    } // מסיים מעבר שורות.
}); // מסיים בדיקת צבעי הלוח בהיפוך.

test("הפרשי מפתח עמדה משתנים כאשר התור או הצרחה משתנים", () => { // בודק שמפתח Zobrist מבחין בין מצבי לוח שנראים דומים.
    const white = parseFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1"); // טוען עמדה כשהלבן בתור וכל זכויות ההצרחה קיימות.
    const black = parseFen("r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1"); // טוען אותו לוח כשהשחור בתור.
    const noCastle = parseFen("r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1"); // טוען אותו לוח ללא זכויות הצרחה.
    assert.notEqual(white.positionKey(white.generateAllLegalMoves()), black.positionKey(black.generateAllLegalMoves()), "מפתח העמדה לא הבדיל בין תורות"); // דורש הבחנה בין לבן לשחור.
    assert.notEqual(white.positionKey(white.generateAllLegalMoves()), noCastle.positionKey(noCastle.generateAllLegalMoves()), "מפתח העמדה לא הבדיל בין זכויות הצרחה"); // דורש הבחנה בזכויות הצרחה.
}); // מסיים בדיקת מפתחות עמדה.

test("משחק מלא מסתיים במט של שחור — Fool's Mate", () => { // משחק רצף מלא דרך ממשק ניהול המשחק ומוודא תוצאת מט.
    const game = newCoreGame(); // פותח משחק אמיתי ללא DOM.
    ["f2f3", "e7e5", "g2g4", "d8h4"].forEach((uci) => playUci(game, uci)); // מבצע את ארבעת המהלכים של מט החובבים.
    assert.equal(game.state.gameOver, true, "המשחק לא הסתיים לאחר מט"); // דורש דגל סיום משחק.
    assert.match(game.state.result, /מט/); // דורש תוצאת מט מפורשת.
    assert.match(game.state.result, /השחור ניצח/); // מוודא שהמנצח זוהה נכון.
    assert.equal(game.state.moveLog.length, 4, "היסטוריית המשחק לא שמרה את כל ארבעת המהלכים"); // מוודא שכל המהלכים נרשמו.
}); // מסיים משחק בדיקת מט.

test("משחק מלא מסתיים בפט ולא במט", () => { // בודק שמהלך חוקי אמיתי יוצר פט.
    const game = newCoreGame("7k/5K2/6Q1/8/8/8/8/R7 w - - 0 1"); // טוען עמדה שבה הלבן יכול להזיז צריח בלי לתת שח למלך השחור.
    playUci(game, "a1a2"); // מבצע את המהלך דרך commitMove ולא מסמן תוצאה ידנית.
    assert.equal(game.state.gameOver, true, "המשחק לא הסתיים לאחר יצירת פט"); // דורש שמנהל המשחק יזהה את הסיום.
    assert.equal(game.state.isInCheck("b"), false, "המלך השחור נמצא בשח במקום בפט"); // מוודא שהמלך אינו מאוים.
    assert.match(game.state.result, /פט — תיקו/); // מוודא שתוצאת הסיום נכונה.
    assert.equal(game.state.moveLog.length, 1, "מהלך הפט לא נשמר בהיסטוריה"); // מוודא שהמהלך נרשם.
}); // מסיים בדיקת פט.

test("חזרה משולשת מאפשרת בקשת תיקו ולא מסיימת אוטומטית", () => { // בודק את ההבדל בין זכות לבקש תיקו לבין סיום כפוי.
    const game = newCoreGame(); // פותח משחק חדש.
    const cycle = ["g1f3", "g8f6", "f3g1", "f6g8"]; // מגדיר מחזור פרשים שמחזיר בדיוק לעמדה ההתחלתית.
    cycle.concat(cycle).forEach((uci) => playUci(game, uci)); // מבצע שני מחזורים מלאים לקבלת שלוש הופעות של העמדה.
    assert.equal(game.state.gameOver, false, "המשחק הסתיים אוטומטית במקום לאפשר בקשת תיקו"); // חזרה משולשת מאפשרת בקשה בלבד.
    assert.equal(game.state.drawClaims.current, "repetition", "לא זוהתה זכות לבקשת תיקו בגלל חזרה משולשת"); // בודק את סיבת בקשת התיקו.
    game.finishDrawClaim("repetition"); // מגיש בקשת תיקו לפי הכלל.
    assert.equal(game.state.gameOver, true, "בקשת התיקו לא סיימה את המשחק"); // מוודא שהבקשה התקבלה.
    assert.match(game.state.result, /חזרה משולשת/); // מוודא שהסיבה מוצגת נכון.
}); // מסיים בדיקת חזרה משולשת.

test("כלל 50 המהלכים מאפשר בקשת תיקו", () => { // בודק בקשת תיקו אחרי 100 חצאי-מהלכים ללא תנועת חייל או הכאה.
    const game = newCoreGame("7k/8/8/8/8/8/8/R3K3 w - - 99 1"); // יוצר עמדה שמונה 99 חצאי-מהלכים.
    playUci(game, "a1a2"); // מבצע תנועת צריח שאינה חייל ואינה הכאה.
    assert.equal(game.state.halfmoveClock, 100, "מונה חצאי-המהלכים לא הגיע ל-100"); // בודק את מונה כלל 50 המהלכים.
    assert.equal(game.state.drawClaims.current, "fifty", "לא נוצרה זכות לבקשת תיקו לפי כלל 50 המהלכים"); // מוודא שהבקשה זמינה.
    game.finishDrawClaim("fifty"); // מגיש את בקשת התיקו.
    assert.match(game.state.result, /50 המהלכים/); // מוודא שהסיבה נשמרה בתוצאה.
}); // מסיים בדיקת כלל 50 המהלכים.

test("כלל 75 המהלכים מסיים משחק באופן אוטומטי", () => { // בודק את סף 150 חצאי-המהלכים ללא חייל או הכאה.
    const game = newCoreGame("7k/8/8/8/8/8/8/R3K3 w - - 149 1"); // יוצר עמדה שחסרה לה תנועה אחת עד לסף.
    playUci(game, "a1a2"); // מבצע מהלך צריח רגיל.
    assert.equal(game.state.gameOver, true, "המשחק לא הסתיים בכלל 75 המהלכים"); // דורש סיום אוטומטי.
    assert.match(game.state.result, /75 המהלכים/); // מוודא שסיבת הסיום נכונה.
}); // מסיים בדיקת כלל 75 המהלכים.

test("חוסר חומר מזוהה נכון בכל מקרי החומר הבסיסיים", () => { // בודק מקרי חוסר חומר בלי לשנות את אלגוריתם הסריקה.
    const cases = [ // כל שורה כוללת FEN ותוצאה צפויה לפי כללי חוסר חומר בסיסיים.
        ["7k/8/8/8/8/8/8/4K3 w - - 0 1", true, "מלכים בלבד"], // אין אף כלי נוסף.
        ["7k/8/8/8/8/8/8/2B1K3 w - - 0 1", true, "מלך מול רץ יחיד"], // רץ יחיד אינו יכול לכפות מט.
        ["7k/8/8/8/8/8/8/2N1K3 w - - 0 1", true, "מלך מול פרש יחיד"], // פרש יחיד אינו יכול לכפות מט.
        ["7k/8/8/8/4B3/8/8/3BK3 w - - 0 1", true, "שני רצים על אותו צבע משבצות"], // שני רצים על צבע אחד אינם יכולים לכפות מט.
        ["7k/8/8/8/8/5B2/8/2B1K3 w - - 0 1", false, "שני רצים על צבעי משבצות שונים"], // רץ בכל צבע יכול לכפות מט.
        ["7k/8/8/8/8/8/5N2/2N1K3 w - - 0 1", false, "שני פרשים"], // שני פרשים יכולים ליצור מט.
        ["7k/8/8/8/8/8/5N2/2B1K3 w - - 0 1", false, "רץ ופרש"], // רץ ופרש יכולים לכפות מט.
        ["7k/8/8/8/8/8/4P3/4K3 w - - 0 1", false, "חייל"], // חייל שולל חוסר חומר.
        ["7k/8/8/8/8/8/8/R3K3 w - - 0 1", false, "צריח"], // צריח שולל חוסר חומר.
        ["7k/8/8/8/8/8/8/Q3K3 w - - 0 1", false, "מלכה"], // מלכה שוללת חוסר חומר.
    ]; // מסיים את מקרי הבדיקה.
    for (const [fen, expected, label] of cases) { // מריץ כל מקרה בנפרד.
        assert.equal(parseFen(fen).isInsufficientMaterial(), expected, "זיהוי שגוי: " + label); // משווה לתוצאה הצפויה.
    } // מסיים בדיקת כל מקרי החומר.
}); // מסיים בדיקת חוסר חומר.

test("שעון מנכה זמן מהצד הנכון ומעניק תוספת לאחר מהלך", () => { // בודק את החישוב בלי להמתין בזמן אמת.
    const clock = new api.ChessClock(60, 2); // יוצר שעון של דקה עם שתי שניות תוספת.
    clock.start(() => {}); // מפעיל את השעון.
    const start = clock.lastTick; // שומר נקודת התחלה מדויקת.
    assert.equal(clock.settle("w", start + 1500), true, "שעון הלבן פקע מוקדם מדי"); // מנכה שנייה וחצי מהלבן.
    assert.equal(clock.remaining.w, 58500, "השעון לא ניכה 1500 מילישניות מהלבן"); // מוודא יתרה מדויקת.
    assert.equal(clock.remaining.b, 60000, "שעון השחור השתנה בתור הלבן"); // מוודא ששעון היריב לא השתנה.
    clock.completeMove("w", false); // מסיים מהלך לבן ומעניק תוספת.
    assert.equal(clock.remaining.w, 60500, "תוספת הזמן לא ניתנה לשחקן שביצע מהלך"); // בודק את יתרת הזמן לאחר תוספת.
    assert.equal(clock.format(clock.remaining.w), "01:01", "הצגת שעון לא עיגלה נכון"); // בודק עיצוב זמן.
    clock.stop(); // עוצר את השעון כדי שלא יישאר טיימר פתוח בתהליך.
}); // מסיים בדיקת שעון.

test("פקיעת זמן מסיימת משחק וחוסמת מהלך נוסף", () => { // בודק שהשעון יכול להכריע משחק גם ללא ביצוע מהלך.
    const game = new api.ChessGame(null); // יוצר משחק ללא ממשק.
    game.setTimeControl(0, 0); // מגדיר קודם שעון ללא הגבלה כדי לא להפעיל interval.
    game.clock = new api.ChessClock(1, 0); // מחליף לשעון בדיקה קצר של שנייה אחת.
    game.startTimedGame(); // מתחיל את המשחק.
    game.clock.lastTick = Date.now() - 1100; // מדמה שעברה יותר משנייה אחת.
    assert.equal(game.settleClock(), false, "המשחק המשיך לאחר פקיעת הזמן"); // דורש שהשעון יחסום את הפעולה.
    assert.equal(game.state.gameOver, true, "המשחק לא סומן כמסתיים"); // בודק דגל סיום.
    assert.match(game.state.result, /זמן/); // מוודא שתוצאת הזמן מוצגת.
    game.clock.stop(); // מבטל כל משאב שעון שנותר.
}); // מסיים בדיקת פקיעת זמן.

test("הערכת חיילים חופשיים זהה בחזרות ואינה משנה את הלוח", () => { // בודק מבני חיילים שונים ואת יציבות ההערכה לאחר החלפת הלולאה הפנימית.
    const fens = [ // מגדיר עמדות עם חיילים חופשיים וחיילים חסומים.
        "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", // סיום עם מבני חיילים מגוונים.
        "8/8/8/2pP4/8/8/8/4K2k w - - 0 1", // חייל יריב באותו טור.
        "8/8/8/1pP5/8/8/8/4K2k w - - 0 1", // חייל יריב בטור סמוך משמאל.
        "8/8/8/3Pp3/8/8/8/4K2k w - - 0 1", // חייל יריב בטור סמוך מימין.
    ]; // מסיים רשימת עמדות ההערכה.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע להערכות חוזרות.
    for (const fen of fens) { // בודק כל מבנה חיילים.
        const position = parseFen(fen); // טוען את העמדה.
        const originalBoard = position.board.map((row) => row.slice()); // שומר עותק של הלוח המקורי.
        const score = engine.evaluate(position); // מחשב ציון ייחוס.
        for (let i = 0; i < 100; i += 1) assert.equal(engine.evaluate(position), score, "הערכת חיילים השתנתה בחזרה " + i); // דורש ציון זהה במאה חזרות.
        assert.deepEqual(position.board, originalBoard, "הערכת החיילים שינתה את הלוח"); // מוודא שהערכת המנוע אינה מזיזה כלים.
    } // מסיים בדיקת מבני החיילים.
}); // מסיים בדיקת יציבות הערכת החיילים.

test("מנוע המחשב מחזיר מהלך חוקי בעומק חיפוש רגיל", () => { // בודק שהמחשב מסוגל להפיק מהלך אמיתי מהפתיחה.
    const position = new api.ChessPosition(); // יוצר עמדה ראשונית.
    const engine = new api.ChessSearchEngine(3); // יוצר מנוע שמחפש עד עומק שלוש.
    const result = engine.search(position); // מריץ חיפוש ומקבל מהלך, ציון, עומק ומספר צמתים.
    assert.ok(result[0], "מנוע החיפוש לא החזיר מהלך"); // דורש בחירת מהלך.
    assert.ok(position.generateAllLegalMoves().some((move) => moveKey(move) === moveKey(result[0])), "המנוע החזיר מהלך לא חוקי"); // מוודא שהמהלך נמצא ברשימת החוקיים.
    assert.ok(result[3] > 0, "המנוע לא בדק אף עמדה"); // מוודא שהתבצע חיפוש בפועל.
}); // מסיים בדיקת מנוע.

test("Ponder שומר מנוע מלא וממשיך את אותו חיפוש אחרי מהלך היריב", () => { // בודק שההכנה המקדימה משתמשת בלוח אחד ובמהלכים שכבר יצרה.
    const worker = new api.ChessGame(null).workerSource(); // מפיק את קוד העובד העצמאי שבו פועל Ponder.
    const start = worker.indexOf("async function preparePonder("); // מאתר את תחילת פונקציית ההכנה.
    const end = worker.indexOf("self.onmessage", start); // מאתר את סוף פונקציית ההכנה לפני מאזין ההודעות.
    assert.ok(start >= 0 && end > start, "לא נמצאה פונקציית Ponder בעובד"); // מוודא שהקוד שנבדק קיים.
    const ponderCode = worker.slice(start, end); // מבודד את קוד ההכנה.
    assert.doesNotMatch(ponderCode, /position\.clone\(\)/, "Ponder עדיין מעתיק את הלוח בכל ענף"); // דורש שימוש באותו לוח עם make/unmake.
    assert.match(ponderCode, /branch\.engine\.search\(position, null, branch\.childMoves\)/, "Ponder לא ממשיך את אותו מנוע וממחזר את רשימת המהלכים"); // דורש שמירת מנוע ורשימת תגובות בין סבבים.
    assert.match(ponderCode, /branch = \{ engine, childMoves, done: false \}/, "מצב הענף אינו שומר את מנוע החיפוש המלא"); // דורש שמירת אותו מנוע ולא העתקת שדות נפרדים בלבד.
    assert.doesNotMatch(ponderCode, /branch\.(?:table|bestMove|bestScore|completedDepth) =/, "נשארו עותקים נפרדים של שדות המנוע"); // מוודא שכל המצב נשאר בתוך מנוע יחיד.
    assert.match(ponderCode, /while \(generation === ponderGeneration && unfinishedBranches > 0\)/, "Ponder אינו ממשיך בסבבים עד לביטול או להשלמת הענפים"); // דורש חישוב מתמשך במקום מעבר יחיד.
    assert.match(ponderCode, /new ChessSearchEngine\(maxDepth, branchPathCounts, branchBudget, PONDER_TABLE_LIMIT, true\)/, "מקטע Ponder אינו מוגבל בזמן או בזיכרון"); // דורש מקטע קצר לכל ענף ומטמון מוגבל.
    assert.match(ponderCode, /Math\.max\(15, Math\.min\(85, Math\.floor\(1000 \/ Math\.max\(1, humanMoves\.length\)\)\)\)/, "חלוקת הזמן אינה מתחשבת במספר הענפים"); // דורש חלוקת מקטעים שמאפשרת לעבור על כל התגובות בסבבים קצרים.
    assert.doesNotMatch(ponderCode, /totalBudgetMs|const deadline =/, "נשארה תקרת זמן כוללת להכנה המקדימה"); // מוודא שהחישוב אינו מסתיים לפי זמן החשיבה שהוגדר למחשב.
    assert.doesNotMatch(ponderCode, /new ChessSearchEngine\(1, positionCounts, 0\)/, "נשאר מנוע עזר רק לצורך מפתח עמדה"); // מוודא שמפתח הענף מחושב ישירות.
    assert.match(ponderCode, /branchPathCounts = new Map\(positionCounts\)/, "לא נוצר עותק היסטוריה יחיד"); // דורש העתקה אחת במקום אחת לכל ענף.
    const searchStart = worker.indexOf("const prepared = ponderBranches.get(branchKey)"); // מאתר את הקוד שמוסר את הענף שנבחר לחיפוש האמיתי.
    const handoffCode = worker.slice(searchStart); // מבודד את העברת מצב Ponder לחיפוש הרגיל.
    assert.match(handoffCode, /const engine = cached \? cached\.engine : new ChessSearchEngine\(maxDepth, positionCounts, timeLimitMs\)/, "החיפוש האמיתי אינו ממשיך באותו מנוע Ponder"); // דורש שימוש באותו אובייקט מנוע שניתח את תגובת היריב.
    assert.match(handoffCode, /engine\.pathCounts = new Map\(positionCounts\)/, "היסטוריית החזרות לא מתעדכנת לפי המשחק האמיתי"); // מונע שימוש בהיסטוריית חזרות זמנית של ענף אחר.
    assert.match(handoffCode, /engine\.tableCapacity = ChessSearchEngine\.TT_CAPACITY/, "טבלת המצבים נשארת מוגבלת לקיבולת Ponder אחרי שהמשחק מתחיל"); // מרחיב את אותה טבלה לקיבולת הרגילה בלי למחוק את הרשומות.
    assert.match(handoffCode, /engine\.search\(position, \(depth, nodes\) => self\.postMessage\(\[requestId, 0, depth, nodes\]\), cached \? cached\.childMoves : null\)/, "רשימת המהלכים של הענף נוצרת מחדש בחיפוש האמיתי"); // דורש מחזור של המהלכים החוקיים שכבר חושבו מראש.
    assert.doesNotMatch(handoffCode, /engine\.table = cached\.table|engine\.bestMove = cached\.bestMove/, "הקוד עדיין מעתיק רק חלק ממצב המנוע"); // מוודא שהמנוע עצמו מועבר ולא רק חלק מהשדות שלו.
}); // מסיים בדיקת צמצום הקצאות Ponder.

test("רשימת מהלכי שורש מוכנה מונעת יצירה כפולה בלי לשנות את תוצאת החיפוש", () => { // בודק שמחזור רשימת השורש חוסך יצירה אחת ושומר על אותה תוצאה.
    function run(usePrepared) { // מריץ חיפוש בעמדת פתיחה עם או בלי רשימת מהלכים מוכנה.
        const position = new api.ChessPosition(); // יוצר עמדה זהה לשתי החלופות.
        const prepared = usePrepared ? position.generateAllLegalMoves() : null; // מכין רשימה מראש רק לחלופה שבודקת מחזור.
        const original = api.ChessPosition.prototype.generateAllLegalMoves; // שומר את המתודה המקורית.
        let calls = 0; // סופר יצירות רשימות מהלכים במהלך החיפוש.
        api.ChessPosition.prototype.generateAllLegalMoves = function (...args) { // עוטף זמנית את המחולל לצורך מדידה.
            calls += 1; // מגדיל את המונה בכל יצירה של רשימה.
            return original.apply(this, args); // מפעיל את המחולל המקורי עם אותם פרמטרים.
        }; // מסיים עטיפת מדידה.
        try { // דואג להחזיר את המתודה גם במקרה של כשל.
            const result = new api.ChessSearchEngine(1).search(position, null, prepared); // מבצע חיפוש עומק אחד עם הרשימה המוכנה או בלעדיה.
            return { result, calls }; // מחזיר את המהלך, הציון ומספר הקריאות למחולל.
        } finally { // מבטיח שלא להשאיר שינוי גלובלי בבדיקות.
            api.ChessPosition.prototype.generateAllLegalMoves = original; // מחזיר את המחולל המקורי.
        } // מסיים שחזור.
    } // מסיים את פונקציית המדידה.
    const normal = run(false); // מודד חיפוש שיוצר את רשימת השורש בעצמו.
    const reused = run(true); // מודד חיפוש שמקבל רשימה שכבר הוכנה.
    assert.equal(moveKey(reused.result[0]), moveKey(normal.result[0]), "מחזור רשימת מהלכים שינה את המהלך הנבחר"); // המהלך חייב להישאר זהה.
    assert.equal(reused.result[1], normal.result[1], "מחזור רשימת מהלכים שינה את ציון החיפוש"); // גם ציון החיפוש חייב להישאר זהה.
    assert.equal(reused.calls, normal.calls - 1, "לא נחסכה יצירה אחת של רשימת השורש"); // דורש חיסכון מדויק של יצירת רשימה אחת.
}); // מסיים בדיקת מחזור רשימת מהלכים.

test("זמן החשיבה עובר ישירות משדה המשחק למנוע ללא פונקציית עטיפה", () => { // מוודא שזמן החשיבה נשמר בשדה הישיר ומועבר למנוע בלי מתודת תיווך מיותרת.
    const game = new api.ChessGame(null); // יוצר מנהל משחק ללא DOM.
    for (const milliseconds of [1, 10, 49, 50, 375, 1375, 5000, 120000]) { // בודק ערכים קצרים, לא עגולים, ארוכים ואת הגבול העליון.
        game.aiTimeMs = milliseconds; // מגדיר את זמן החשיבה שהמשתמש בחר.
        assert.equal(game.aiTimeMs, milliseconds, "זמן החשיבה לא נשמר: " + milliseconds); // מוודא שהמשחק שומר את הערך המדויק שנבחר.
        const engine = new api.ChessSearchEngine(api.ChessSearchEngine.MAX_DEPTH, new Map(), game.aiTimeMs); // מעביר את השדה ישירות לבנאי מנוע החיפוש.
        assert.equal(engine.timeLimitMs, milliseconds, "תקציב הזמן לא הגיע למנוע: " + milliseconds); // מוודא שהמנוע מקבל בדיוק את מספר המילישניות שנבחר.
    } // מסיים בדיקת כל ערכי הזמן.
}); // מסיים בדיקת זמן החשיבה הישיר.

test("חיפוש המנוע נעצר לפי תקציב הזמן שנבחר", () => { // מוודא שחיפוש של רבע שנייה ממשיך להעמיק עד שתם הזמן ולא נעצר בעומק של רמה מסוימת.
    const position = new api.ChessPosition(); // יוצר עמדה רגילה שבה יש מספיק מהלכים להמשך חיפוש.
    const budgetMs = 250; // בוחר את תקציב הזמן של רמת המתחיל.
    const timer = require("node:perf_hooks").performance; // משתמש בשעון מונוטוני למדידת משך החיפוש בפועל.
    const startedAt = timer.now(); // שומר את זמן תחילת החיפוש.
    const engine = new api.ChessSearchEngine(api.ChessSearchEngine.MAX_DEPTH, new Map(), budgetMs); // נותן למנוע את גבול הבטיחות המשותף ואת תקציב הזמן בלבד.
    const [move, , depth, , reportedElapsed] = engine.search(position); // מחפש מהלך ושומר את העומק שהושלם ואת זמן החיפוש המדווח.
    const actualElapsed = timer.now() - startedAt; // מודד מבחוץ כמה זמן החיפוש ארך בפועל.
    const legal = position.generateAllLegalMoves().some((candidate) => api.ChessSearchEngine.moveKey(candidate) === api.ChessSearchEngine.moveKey(move)); // מוודא שהמהלך שהוחזר חוקי בעמדה המקורית.
    assert.ok(legal, "החיפוש בזמן מוגבל לא החזיר מהלך חוקי"); // דורש תוצאה חוקית גם כאשר הזמן מסתיים באמצע העמקה.
    assert.ok(depth > 0 && depth <= api.ChessSearchEngine.MAX_DEPTH, "העומק שהוחזר חרג מגבול הבטיחות"); // בודק שנשמר עומק שהושלם ושלא עברנו את הגבול הטכני.
    assert.ok(actualElapsed >= 200 && actualElapsed < 3000, "החיפוש לא נעצר בסמוך לתקציב הזמן: " + actualElapsed.toFixed(1) + "ms"); // מאפשר סטייה עקב בדיקת שעון תקופתית אך מונע חיפוש בלתי מוגבל.
    assert.ok(reportedElapsed >= 200, "המנוע דיווח על סיום מוקדם מדי"); // מוודא שגם זמן החיפוש הפנימי משקף את תקציב הזמן.
}); // מסיים בדיקת עצירה לפי זמן.

test("היסטוריית מהלכים משחזרת עמדה קודמת וחוזרת למצב הנוכחי", () => { // בודק עיון בהיסטוריה בלי למחוק מהלכים.
    const game = newCoreGame(); // פותח משחק חדש.
    ["e2e4", "e7e5", "g1f3"].forEach((uci) => playUci(game, uci)); // מבצע שלושה חצאי-מהלכים.
    assert.equal(game.history.currentPly(), 3, "ההיסטוריה לא שמרה שלושה מהלכים"); // בודק מיקום נוכחי.
    game.showHistoryPosition(1); // מציג את העמדה אחרי מהלך אחד.
    assert.equal(game.history.isReviewing(), true, "המשחק לא עבר למצב צפייה בהיסטוריה"); // בודק מצב צפייה.
    assert.equal(game.history.getDisplayedPosition(game.state).turn, "b", "העמדה ההיסטורית הציגה תור שגוי"); // בודק שהעמדה ההיסטורית שוחזרה.
    game.showHistoryPosition(3); // חוזר לעמדה הנוכחית.
    assert.equal(game.history.isReviewing(), false, "חזרה למצב הנוכחי לא הצליחה"); // מוודא שהמשחק שוב פעיל.
    assert.equal(game.state.moveLog.length, 3, "מעבר בהיסטוריה מחק מהלכים"); // מוודא שהרשימה המקורית נשמרה.
}); // מסיים בדיקת היסטוריה.

function assertBrowser(condition, message) { // מספק בדיקת תנאי פשוטה לתרחישי הדפדפן.
    assert.ok(condition, message); // מפעיל בדיקת assert רגילה.
} // מסיים בדיקת דפדפן.

async function startNoClock(page) { // מתחיל משחק דרך הכפתורים כפי שמשתמש היה עושה.
    await page.locator("label.time-option").filter({ hasText: "ללא שעון" }).click(); // לוחץ על התווית הגלויה של אפשרות ללא שעון, גם כשה-radio עצמו מוסתר בעיצוב.
    await page.locator("#start-game").click(); // לוחץ על תחילת משחק.
    await page.locator("#new-game").waitFor({ state: "visible" }); // מוודא שהמשחק התחיל ושכפתור משחק חדש מופיע.
} // מסיים התחלת משחק ללא שעון.

async function clickMove(page, from, to) { // מבצע מהלך דרך לחיצה על שתי משבצות אמיתיות.
    const fromSelector = "#square-" + square(from).row + "-" + square(from).col; // בונה מזהה DOM למשבצת המוצא.
    const toSelector = "#square-" + square(to).row + "-" + square(to).col; // בונה מזהה DOM למשבצת היעד.
    await page.locator(fromSelector).click(); // בוחר את הכלי בלוח.
    const legal = await page.locator(toSelector).evaluate((element) => element.classList.contains("legal-target") || element.classList.contains("capture-target")); // בודק שהממשק סימן את היעד כחוקי.
    assertBrowser(legal, "היעד " + to + " לא סומן כחוקי אחרי בחירת " + from); // נכשל אם הממשק הציג יעד שגוי.
    await page.locator(toSelector).click(); // משלים את המהלך בלחיצה על היעד.
} // מסיים ביצוע מהלך בממשק.

async function browserTest(name, body) { // מריץ תרחיש דפדפן וממשיך גם כאשר תרחיש אחר נכשל.
    try { // פותח אזור מוגן לתרחיש.
        await body(); // מריץ את פעולות הדפדפן.
        passed += 1; // מגדיל את מספר התרחישים שעברו.
        console.log("עבר בדפדפן: " + name); // מדפיס תרחיש מוצלח.
    } catch (error) { // תופס כשל בדפדפן.
        failed += 1; // מגדיל את מספר הכשלים.
        console.error("נכשל בדפדפן: " + name + " — " + (error.stack || error.message)); // מדפיס את פרטי הכשל.
    } // מסיים טיפול בתרחיש.
} // מסיים מריץ תרחישי דפדפן.

async function runBrowserSuite() { // פותח דפדפן אמיתי ומריץ בו תרחישים דרך ה-DOM.
    const server = http.createServer((request, response) => { // יוצר שרת HTTP מקומי כדי לאפשר ל-Worker לפעול מאותו מקור.
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); // מחזיר את קובץ המשחק כ-HTML ללא מטמון.
        response.end(html); // שולח את כל מסמך המשחק לדפדפן.
    }); // מסיים יצירת שרת מקומי.
    await new Promise((resolve) => server.listen(4173, "127.0.0.1", resolve)); // ממתין עד שהשרת המקומי מאזין.
    let browser; // שומר הפניה לדפדפן רק לאחר שההפעלה הצליחה.
    try { // מגן גם על שלב פתיחת הדפדפן מפני השארת שרת פתוח.
        browser = await chromium.launch({ headless: true }); // מפעיל Chromium במצב ללא חלון.
    } catch (error) { // תופס בעיית התקנה או הפעלה של Chromium.
        await new Promise((resolve) => server.close(resolve)); // סוגר את השרת המקומי אם הדפדפן לא הצליח להיפתח.
        throw error; // מעביר את התקלה לשכבת ההרצה כדי לסמן את הבדיקה כנכשלת.
    } // מסיים טיפול בכשל פתיחת הדפדפן.
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); // פותח חלון בדיקה רחב.
    const pageErrors = []; // שומר שגיאות JavaScript בלתי מטופלות בדפדפן.
    page.on("pageerror", (error) => pageErrors.push(error.message)); // אוסף כל שגיאת דף שמתרחשת בזמן הבדיקה.
    try { // פותח אזור שמבטיח סגירת הדפדפן והשרת גם בכשל.
        await page.goto("http://127.0.0.1:4173", { waitUntil: "load" }); // טוען את המשחק מהשרת המקומי.
        await browserTest("טעינה ראשונית, 64 משבצות וסידור כלי פתיחה", async () => { // בודק שהלוח והכלים הראשוניים נבנו בדפדפן.
            assertBrowser(await page.locator("#chessboard .square").count() === 64, "הלוח לא מכיל 64 משבצות"); // דורש לוח מלא.
            const initialKingDebug = await page.locator("#square-7-4 .chess-piece").evaluate((element) => ({ symbol: element.textContent.trim(), classes: element.className, color: getComputedStyle(element).color })); // קורא את סמל הכלי, מחלקת הצבע וצבע התצוגה בפועל.
            assertBrowser(initialKingDebug.symbol === "♚" && initialKingDebug.classes.includes("white-piece"), "המלך הלבן אינו מוצג בגוף בהיר ב-e1: " + JSON.stringify(initialKingDebug)); // בודק שהסמל בעל הצורה המלאה נצבע לפי צד הלבן.
            assertBrowser(initialKingDebug.color === "rgb(255, 249, 237)", "צבע המלך הלבן אינו צבע השנהב שנקבע בעיצוב: " + JSON.stringify(initialKingDebug)); // מוודא ש-CSS אכן צובע את הכלי בלבן.
            assertBrowser(await page.locator("#square-0-4 .chess-piece").textContent() === "♚", "המלך השחור אינו ב-e8"); // בודק את מיקום המלך השחור.
            const initialPawn = await page.locator("#square-6-4 .chess-piece").evaluate((element) => ({ symbol: element.textContent.trim(), classes: element.className, color: getComputedStyle(element).color })); // קורא את צורת סמל החייל ואת צבעו בפועל.
            assertBrowser(initialPawn.symbol === "♟" && initialPawn.classes.includes("white-piece") && initialPawn.color === "rgb(255, 249, 237)", "החייל הלבן אינו מוצג בצבע הנכון ב-e2: " + JSON.stringify(initialPawn)); // מוודא שסמל אחיד מקבל צבע שנהב בצד הלבן.
            assertBrowser(await page.locator("#start-game").isVisible(), "כפתור התחלת משחק לא מופיע"); // מוודא שאפשר להתחיל.
        }); // מסיים בדיקת טעינה.

        await browserTest("בחירת כלי, סימון יעדים, דחיית מהלך לא חוקי וביצוע מהלכים", async () => { // בודק את מנגנון הלחיצות מול המשחק.
            await startNoClock(page); // מתחיל משחק לשני שחקנים.
            await page.locator("#square-6-4").click(); // בוחר את החייל הלבן ב-e2.
            assertBrowser(await page.locator("#square-4-4").evaluate((element) => element.classList.contains("legal-target")), "e4 לא סומן כיעד חוקי"); // בודק מהלך כפול.
            await page.locator("#square-3-4").click(); // מנסה ללחוץ על e5 שאינו יעד חוקי.
            assertBrowser((await page.locator("#move-count").textContent()).trim() === "0", "מהלך לא חוקי שינה את מספר המהלכים"); // מוודא שהמהלך לא בוצע.
            assertBrowser(await page.locator("#square-6-4 .chess-piece").count() === 1, "החייל נעלם אחרי לחיצה לא חוקית"); // מוודא שהחייל נשאר במקומו.
            await page.locator("#square-4-4").click(); // משלים את המהלך e2-e4.
            assertBrowser((await page.locator("#move-count").textContent()).trim() === "1", "המהלך החוקי הראשון לא נשמר"); // בודק עדכון מונה המהלכים.
            await clickMove(page, "e7", "e5"); // מבצע את המהלך השחור e7-e5.
            assertBrowser((await page.locator("#move-count").textContent()).trim() === "2", "מהלך שחור לא נשמר"); // מוודא שהמשחק המשיך בתור הנכון.
            await page.locator("#history-first").click(); // חוזר לעמדת הפתיחה דרך כפתור ההיסטוריה.
            assertBrowser(await page.locator("#square-6-4 .chess-piece").count() === 1, "היסטוריה לא החזירה את החייל ל-e2"); // בודק את העמדה ההיסטורית.
            assertBrowser(await page.locator("#history-live").isEnabled(), "כפתור חזרה למצב הנוכחי לא הופעל"); // מוודא שאפשר לצאת מצפייה בהיסטוריה.
            await page.locator("#history-live").click(); // חוזר למצב האחרון של המשחק.
            assertBrowser(await page.locator("#square-4-4 .chess-piece").count() === 1, "חזרה למצב הנוכחי לא החזירה את החייל ל-e4"); // בודק שהעמדה הפעילה שוחזרה.
        }); // מסיים בדיקת בחירה ומהלכים.

        await browserTest("ניווט מקלדת, Enter וביטול בחירה עם Escape", async () => { // בודק את הפעולות הנגישות בלוח.
            await page.reload({ waitUntil: "load" }); // טוען משחק חדש כדי שמיקוד המקלדת יתחיל ב-e2.
            await startNoClock(page); // מתחיל משחק חדש ללא שעון.
            await page.locator("#chessboard").focus(); // נותן מיקוד ללוח.
            await page.keyboard.press("ArrowLeft"); // מזיז את המשבצת הפעילה מ-e2 ל-d2.
            assertBrowser(await page.locator("#chessboard").getAttribute("aria-activedescendant") === "square-6-3", "חץ שמאלה לא הזיז את מיקוד הלוח ל-d2"); // בודק את מיקום המיקוד.
            await page.keyboard.press("Enter"); // בוחר את הכלי שבמשבצת הממוקדת.
            assertBrowser(await page.locator("#square-6-3").evaluate((element) => element.classList.contains("selected")), "Enter לא בחר את הכלי"); // מוודא שהבחירה הופעלה.
            await page.keyboard.press("Escape"); // מבטל את בחירת הכלי.
            assertBrowser(!(await page.locator("#square-6-3").evaluate((element) => element.classList.contains("selected"))), "Escape לא ביטל את הבחירה"); // מוודא שהבחירה נוקתה.
        }); // מסיים בדיקת מקלדת.

        await browserTest("משחק פתיחה מלא הכולל הכאה, ניקוד שבויים והצרחה", async () => { // בודק רצף פתיחה ממשי דרך לחיצות משתמש.
            await page.once("dialog", (dialog) => dialog.accept()); // מאשר את בקשת האישור לפני איפוס המשחק הקודם.
            await page.locator("#new-game").click(); // פותח משחק חדש.
            await startNoClock(page); // מתחיל את המשחק מחדש.
            const moves = [["e2", "e4"], ["e7", "e5"], ["g1", "f3"], ["b8", "c6"], ["f1", "b5"], ["a7", "a6"], ["b5", "c6"], ["d7", "c6"], ["e1", "g1"]]; // מגדיר רצף פתיחה שבו הלבן מכה פרש ומבצע הצרחה.
            for (const [from, to] of moves) await clickMove(page, from, to); // מבצע את כל המהלכים ברצף דרך ממשק המשתמש.
            assertBrowser((await page.locator("#move-count").textContent()).trim() === "9", "לא נשמרו כל תשעת חצאי-המהלכים"); // בודק את ההיסטוריה.
            const castledKing = await page.locator("#square-7-6 .chess-piece").evaluate((element) => ({ symbol: element.textContent.trim(), classes: element.className, color: getComputedStyle(element).color })); // קורא את הסמל והצבע של המלך אחרי הצרחה.
            const castledRook = await page.locator("#square-7-5 .chess-piece").evaluate((element) => ({ symbol: element.textContent.trim(), classes: element.className, color: getComputedStyle(element).color })); // קורא את הסמל והצבע של הצריח אחרי הצרחה.
            assertBrowser(castledKing.symbol === "♚" && castledKing.classes.includes("white-piece"), "המלך לא הגיע ל-g1 או איבד צבע לבן בהצרחה: " + JSON.stringify(castledKing)); // בודק מיקום ואת צבע המלך.
            assertBrowser(castledRook.symbol === "♜" && castledRook.classes.includes("white-piece"), "הצריח לא עבר ל-f1 או איבד צבע לבן: " + JSON.stringify(castledRook)); // בודק מיקום ואת צבע הצריח.
            assertBrowser((await page.locator("#white-capture-score").textContent()).trim() === "0", "הפרש הניקוד לא שיקף לכידות שוות של פרש ורץ"); // שני הצדדים לכדו כלי בשווי שלוש נקודות ולכן ההפרש צריך להיות אפס.
        }); // מסיים בדיקת פתיחה והצרחה.

        await browserTest("מט מלא דרך הממשק וחסימת מהלכים לאחר סיום", async () => { // בודק שסיום משחק מוצג וחוסם תנועה נוספת.
            await page.once("dialog", (dialog) => dialog.accept()); // מאשר פתיחת משחק חדש.
            await page.locator("#new-game").click(); // מאפס את המשחק.
            await startNoClock(page); // מתחיל משחק חדש.
            const moves = [["f2", "f3"], ["e7", "e5"], ["g2", "g4"], ["d8", "h4"]]; // מגדיר את רצף מט החובבים.
            for (const [from, to] of moves) await clickMove(page, from, to); // משחק את רצף המט דרך הלוח.
            assertBrowser((await page.locator("#game-status").textContent()).includes("מט"), "המשחק לא הציג תוצאת מט"); // בודק שהממשק זיהה מט.
            assertBrowser((await page.locator("#move-count").textContent()).trim() === "4", "היסטוריית המט חסרה מהלכים"); // מוודא שכל מהלכי המט נשמרו.
            assertBrowser(await page.locator("#square-7-4").count() === 1 && await page.locator("#chessboard").getAttribute("aria-readonly") === "true", "הלוח לא עבר למצב קריאה בלבד לאחר מט"); // בודק שהלוח עדיין קיים לאחר הסיום.
        }); // מסיים בדיקת מט בממשק.

        await browserTest("הגדרת זמן חשיבה מדויק במילישניות והחזרת מהלך מחשב חוקי", async () => { // בודק שהזמן שהמשתמש מזין נשלח למנוע לצד בקשת החיפוש.
            await page.addInitScript(() => { // מתקין מעקב לפני טעינת המשחק כדי לתפוס את ההודעה לעובד.
                const NativeWorker = window.Worker; // שומר את בנאי העובד המקורי.
                window.__chessSearchMessages = []; // שומר את כל ההודעות שנשלחות למנוע לצורך אימות תקציב הזמן.
                window.Worker = new Proxy(NativeWorker, { // עוטף יצירת עובד בלי לשנות את החישוב שלו.
                    construct(target, args) { // מופעל כשמנהל המשחק יוצר עובד חיפוש.
                        const worker = Reflect.construct(target, args); // יוצר את העובד המקורי.
                        const postMessage = worker.postMessage.bind(worker); // שומר את פעולת השליחה המקורית.
                        worker.postMessage = (message, ...rest) => { // מתעד הודעה לפני העברתה לעובד.
                            if (Array.isArray(message)) window.__chessSearchMessages.push(message); // שומר את מערך הפרמטרים כדי לבדוק את זמן החשיבה.
                            return postMessage(message, ...rest); // מעביר את אותה הודעה למנוע בלי לשנותה.
                        }; // מסיים עטיפת שליחת הודעה.
                        return worker; // מחזיר את העובד הפעיל למשחק.
                    } // מסיים מעקב אחר יצירת עובד.
                }); // מסיים את עטיפת הבנאי.
            }); // מסיים התקנת מעקב.
            await page.reload({ waitUntil: "load" }); // טוען משחק נקי עם מעקב העובד.
            await page.locator("#game-mode").selectOption("computer"); // בוחר משחק נגד המחשב.
            await page.locator("#human-color").selectOption("w"); // מגדיר שהמשתמש משחק בלבן.
            await page.locator("#ai-time-ms").fill("1375"); // מזין זמן לא עגול כדי לוודא שהערך נשמר בדיוק ולא מעוגל לרמה מוכנה.
            await startNoClock(page); // מתחיל את המשחק.
            await clickMove(page, "e2", "e4"); // מבצע מהלך ראשון של האדם.
            await page.waitForFunction(() => Number(document.getElementById("move-count").textContent) >= 2, null, { timeout: 10000 }); // ממתין לתשובת המחשב עד עשר שניות.
            assertBrowser((await page.locator("#move-count").textContent()).trim() === "2", "המחשב לא ביצע מהלך אחד אחרי מהלך המשתמש"); // מוודא שהמחשב השיב בדיוק מהלך אחד.
            const sentBudget = await page.evaluate(() => window.__chessSearchMessages.find((message) => message[0] === "search")?.[5]); // שולף את תקציב המילישניות שנשלח בהודעת search.
            assertBrowser(sentBudget === 1375, "המנוע לא קיבל את זמן החשיבה שהמשתמש הזין: " + sentBudget); // מוודא ש-1375 מילישניות הגיעו למנוע ללא שינוי.
            assertBrowser(await page.locator("#square-4-4 .chess-piece").count() === 1, "המהלך של האדם נעלם אחרי תשובת המחשב"); // בודק שהמהלך האנושי נשאר על הלוח.
        }); // מסיים בדיקת זמן החשיבה והתגובה.

        await browserTest("אפשר להגדיר זמן חשיבה של מילישנייה אחת", async () => { // בודק שגם הערך המזערי החדש עובר מהשדה אל עובד המנוע ללא עיגול.
            await page.reload({ waitUntil: "load" }); // טוען משחק נקי עם שדה זמן ברירת מחדל.
            await page.locator("#game-mode").selectOption("computer"); // בוחר משחק נגד המחשב.
            await page.locator("#human-color").selectOption("w"); // מגדיר שהאדם משחק בלבן.
            const minimum = await page.locator("#ai-time-ms").getAttribute("min"); // קורא את הגבול התחתון שמוצהר בשדה.
            assertBrowser(minimum === "1", "שדה זמן החשיבה עדיין חוסם ערכים מתחת ל-50 מילישניות: " + minimum); // דורש שהדפדפן יאפשר מילישנייה אחת.
            await page.locator("#ai-time-ms").fill("1"); // מזין את הזמן הקצר ביותר האפשרי.
            await startNoClock(page); // מתחיל משחק ללא שעון שחמט.
            await clickMove(page, "e2", "e4"); // מבצע מהלך אנושי כדי להפעיל חיפוש מחשב.
            await page.waitForFunction(() => Number(document.getElementById("move-count").textContent) >= 2, null, { timeout: 10000 }); // ממתין לתשובת המחשב גם כשהתקציב קצר מאוד.
            const sentBudget = await page.evaluate(() => window.__chessSearchMessages.find((message) => message[0] === "search")?.[5]); // קורא את התקציב שנשלח בפועל לעובד.
            assertBrowser(sentBudget === 1, "המנוע לא קיבל תקציב של מילישנייה אחת: " + sentBudget); // מוודא שלא קיימת הגבלה נסתרת ל-50 מילישניות.
        }); // מסיים בדיקת זמן חשיבה מינימלי.

        await browserTest("עובד חיפוש אחד נשמר ומשמש בשני תורי מחשב רצופים", async () => { // בודק שחישוב מקדים נשמר בין התורות ולא נוצר Worker חדש לכל מהלך.
            await page.addInitScript(() => { // מתקין מעקב לפני טעינת המשחק.
                const NativeWorker = window.Worker; // שומר את הבנאי המקורי של עובד הרקע.
                window.__chessWorkers = []; // מתעד כמה עובדים נוצרו.
                window.__chessWorkerCommands = []; // מתעד אם נשלחו פקודות חיפוש והכנה.
                window.Worker = new Proxy(NativeWorker, { // עוטף את הבנאי בלי לשנות את פעולת העובד.
                    construct(target, args) { // מופעל בכל יצירת עובד חדש.
                        const worker = Reflect.construct(target, args); // יוצר עובד מקורי.
                        const postMessage = worker.postMessage.bind(worker); // שומר את פעולת השליחה האמיתית.
                        worker.postMessage = (message, ...rest) => { // מתעד את סוג הפקודה לפני שליחתה.
                            window.__chessWorkerCommands.push(Array.isArray(message) ? message[0] : "unknown"); // שומר את פקודת החיפוש או ההכנה.
                            return postMessage(message, ...rest); // שולח את ההודעה המקורית ללא שינוי.
                        }; // מסיים עטיפת שליחת הודעה.
                        window.__chessWorkers.push(worker); // שומר את העובד שנוצר.
                        return worker; // מחזיר את העובד המקורי למשחק.
                    } // מסיים מעקב יצירת עובד.
                }); // מסיים Proxy.
            }); // מסיים התקנת מעקב.
            await page.reload({ waitUntil: "load" }); // טוען משחק נקי עם המעקב.
            await page.locator("#game-mode").selectOption("computer"); // בוחר משחק נגד מחשב.
            await page.locator("#human-color").selectOption("w"); // מגדיר שהמשתמש משחק בלבן.
            await page.locator("#ai-time-ms").fill("250"); // מקצה 250 מילישניות לכל מהלך בבדיקה.
            await startNoClock(page); // מתחיל ללא שעון כדי שהבדיקה תהיה יציבה.
            await clickMove(page, "e2", "e4"); // מבצע את המהלך הראשון של האדם.
            await page.waitForFunction(() => Number(document.getElementById("move-count").textContent) >= 2, null, { timeout: 10000 }); // ממתין לתשובת המחשב הראשונה.
            await page.waitForFunction(() => window.__chessWorkerCommands.includes("ponder"), null, { timeout: 5000 }); // מוודא שהמחשב התחיל להכין תגובות מראש.
            await clickMove(page, "g1", "f3"); // מבצע מהלך אנושי שני בעמדה פתוחה.
            await page.waitForFunction(() => Number(document.getElementById("move-count").textContent) >= 4, null, { timeout: 10000 }); // ממתין לתשובת המחשב השנייה.
            const workerStats = await page.evaluate(() => ({ workerCount: window.__chessWorkers.length, searchCount: window.__chessWorkerCommands.filter((command) => command === "search").length, ponderCount: window.__chessWorkerCommands.filter((command) => command === "ponder").length })); // קורא את נתוני העובד מתוך הדפדפן.
            assertBrowser(workerStats.workerCount === 1, "נוצר יותר מעובד רקע אחד בין התורות: " + JSON.stringify(workerStats)); // דורש שימוש חוזר באותו Worker.
            assertBrowser(workerStats.searchCount === 2, "לא נשלחו שתי בקשות חיפוש לעובד השמור: " + JSON.stringify(workerStats)); // בודק שני חיפושים נפרדים.
            assertBrowser(workerStats.ponderCount >= 1, "לא נשלחה בקשת הכנה מקדימה בין התורות: " + JSON.stringify(workerStats)); // בודק הפעלת Ponder.
        }); // מסיים בדיקת שימוש חוזר בעובד ובהכנה מקדימה.

        await browserTest("המחשב פותח כאשר האדם בוחר לשחק בשחור והלוח מתהפך", async () => { // בודק צד מחשב לבן ואת כיוון הלוח לשחקן השחור.
            await page.reload({ waitUntil: "load" }); // טוען מצב משחק חדש.
            await page.locator("#game-mode").selectOption("computer"); // בוחר משחק נגד מחשב.
            await page.locator("#human-color").selectOption("b"); // מגדיר שהמשתמש משחק בשחור.
            await page.locator("#ai-time-ms").fill("250"); // מקצה 250 מילישניות כדי להשלים את בדיקת הפתיחה במהירות.
            await startNoClock(page); // מתחיל משחק.
            await page.waitForFunction(() => Number(document.getElementById("move-count").textContent) >= 1, null, { timeout: 10000 }); // ממתין למהלך הפתיחה של המחשב הלבן.
            assertBrowser((await page.locator("#move-count").textContent()).trim() === "1", "המחשב לא פתח במהלך אחד"); // בודק שהמחשב פתח.
            assertBrowser((await page.locator("#chessboard").getAttribute("aria-label")).includes("השחור נמצא בתחתית"), "הלוח לא התהפך עבור האדם המשחק בשחור"); // בודק כיוון לוח.
        }); // מסיים בדיקת פתיחה של מחשב.

        await browserTest("שעון המשחק מתחיל לספור לאחור", async () => { // בודק שעון ממשי בממשק הדפדפן.
            await page.reload({ waitUntil: "load" }); // טוען משחק חדש עם ברירת מחדל של עשר דקות.
            const before = (await page.locator("#white-clock").textContent()).trim(); // שומר את זמן הלבן לפני תחילת המשחק.
            await page.locator("#start-game").click(); // מתחיל משחק עם שעון.
            await page.waitForTimeout(1250); // ממתין מעט יותר משנייה.
            const after = (await page.locator("#white-clock").textContent()).trim(); // קורא את זמן הלבן לאחר ההמתנה.
            assertBrowser(before !== after, "שעון הלבן לא התחיל לספור לאחור"); // דורש שינוי בתצוגת השעון.
            assertBrowser(await page.locator("#black-clock").textContent().then((value) => value.trim()) === "10:00", "שעון השחור ירד בזמן תור הלבן"); // מוודא שרק השעון הפעיל סופר.
        }); // מסיים בדיקת שעון בממשק.

        await browserTest("התאמת ממשק לחלון צר ללא גלילה אופקית", async () => { // בודק שהדף יכול להיפתח ברוחב של טלפון.
            await page.setViewportSize({ width: 390, height: 844 }); // משנה את חלון הדפדפן לרוחב צר.
            await page.reload({ waitUntil: "load" }); // טוען מחדש כדי לחשב את העיצוב ברוחב החדש.
            const dimensions = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth })); // מודד את רוחב החלון ואת רוחב הדף בפועל.
            assertBrowser(dimensions.document <= dimensions.viewport + 2, "נוצרה גלילה אופקית ברוחב צר: " + JSON.stringify(dimensions)); // דורש שלא תהיה גלילה אופקית משמעותית.
            assertBrowser(await page.locator("#chessboard .square").count() === 64, "הלוח נעלם במצב תצוגה צר"); // מוודא שכל 64 המשבצות נשארו.
        }); // מסיים בדיקת תצוגה צרה.

        if (pageErrors.length) throw new Error("נמצאו שגיאות JavaScript בדפדפן: " + pageErrors.join(" | ")); // נכשל אם הדפדפן דיווח על שגיאה לא מטופלת.
        console.log("בדיקת הדפדפן הסתיימה ללא שגיאות JavaScript לא מטופלות."); // מדווח על היעדר חריגות בדפדפן.
    } finally { // מבטיח ניקוי משאבים בכל מצב.
        await browser.close(); // סוגר את Chromium.
        await new Promise((resolve) => server.close(resolve)); // סוגר את שרת הבדיקה המקומי.
    } // מסיים ניקוי.
} // מסיים את חבילת בדיקות הדפדפן.

const globalWatchdog = setTimeout(() => { // מונע מתהליך בדיקה שנתקע להמשיך בלי גבול.
    console.error("הבדיקות חרגו משתי דקות; התהליך נעצר כדי למנוע ריצה תקועה."); // מסביר מדוע התהליך מסומן כנכשל.
    process.exit(2); // עוצר את תהליך Node.js עם קוד כשל ברור.
}, 120000); // קובע מגבלת זמן של שתי דקות לכל חבילת הבדיקות.

async function main() { // מפעיל את כל הבדיקות ברצף ומחזיר קוד הצלחה או כישלון.
    console.log("מתחיל בדיקה מקיפה של AI Standalone Chess v18."); // מציג התחלת הרצה.
    test("מבנה FEN בסיסי ומפתח עמדה", () => { // בודק טעינה מחדש של עמדת שחמט מתוך מחרוזת.
        const position = parseFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"); // טוען את עמדת הפתיחה.
        assert.equal(position.findKing("w").row, 7, "מיקום המלך הלבן שגוי"); // בודק איתור מלך לבן.
        assert.equal(position.findKing("b").row, 0, "מיקום המלך השחור שגוי"); // בודק איתור מלך שחור.
        assert.ok(position.positionKey(position.generateAllLegalMoves()), "מפתח עמדה לא נוצר"); // בודק יצירת מפתח חזרה.
    }); // מסיים בדיקת FEN.

    test("עמדה מועתקת אינה משנה את הלוח המקורי", () => { // בודק שהעתקת עמדה מבודדת שינויים.
        const original = new api.ChessPosition(); // יוצר עמדת פתיחה מקורית.
        const copy = original.clone(); // יוצר עותק עצמאי.
        const move = findMove(copy, "e2e4"); // מאתר מהלך בעותק.
        copy.applyMove(move); // מבצע אותו בעותק.
        assert.equal(original.board[6][4], "P", "המהלך בעותק שינה את הלוח המקורי"); // דורש שהמקור לא ישתנה.
        assert.equal(copy.board[4][4], "P", "המהלך לא נשמר בעותק"); // בודק שהעותק כן השתנה.
    }); // מסיים בדיקת העתק.

    await runBrowserSuite(); // מריץ את בדיקות הממשק בדפדפן אמיתי.
    console.log("סיכום בדיקות: " + passed + " עברו, " + failed + " נכשלו, מתוך " + (passed + failed) + "."); // מציג סיכום מלא.
    if (failed > 0) process.exitCode = 1; // מסמן את ריצת GitHub Actions ככושלת אם נמצאה בדיקה אחת שנכשלה.
} // מסיים את פונקציית ההרצה הראשית.

main().catch((error) => { // תופס כשל כללי בהפעלת סביבת הבדיקה.
    console.error("שגיאה בהרצת חבילת הבדיקות: " + (error.stack || error.message)); // מדפיס את השגיאה הכללית.
    process.exitCode = 1; // מחזיר קוד כשל למערכת ההרצה.
}).finally(() => clearTimeout(globalWatchdog)); // מבטל את מגבלת הזמן אם כל הבדיקות הסתיימו.
