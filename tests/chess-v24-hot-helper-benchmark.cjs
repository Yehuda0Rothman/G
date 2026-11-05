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

function loadApi(label, transformedSource = source) { // טוען גרסת מנוע נקייה עבור וריאציה אחת.
    const gameModule = { exports: {} }; // מכין אובייקט ייצוא למחלקות המשחק.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק את ממשקי JavaScript שהמנוע דורש.
    new vm.Script(transformedSource, { filename: label + ".js" }); // בודק תחביר לפני ההרצה.
    vm.runInNewContext(transformedSource, sandbox, { filename: label + ".js", timeout: 30000 }); // טוען את קוד המשחק בסביבה מבודדת.
    return gameModule.exports; // מחזיר גישה למחלקות המנוע.
} // מסיים טעינת API.

function replaceEvery(sourceText, searchText, replacement, label) { // מחליף את כל המופעים הידועים ומאמת שהניסוי אכן שינה את הקוד.
    const count = sourceText.split(searchText).length - 1; // סופר כמה עותקים של הקטע קיימים במנוע ובקוד העובד.
    assert.ok(count > 0, label + ": קטע המקור לא נמצא; הניסוי לא בוצע"); // מונע מצב שבו שינוי שקט לא הוחל.
    return sourceText.split(searchText).join(replacement); // מחזיר עותק ניסויי בלי לשנות את קובץ המשחק.
} // מסיים החלפת מקטע מבוקרת.

function inlinePieceDecode(sourceText) { // בודק פענוח צבע וסוג באותו מקום בלי שתי קריאות מתודה.
    return replaceEvery(
        sourceText,
        '        const color = ChessPiece.color(piece); // מחשב את צבע הכלי.\n        const type = ChessPiece.type(piece); // מחשב את סוג הכלי באות קטנה.',
        '        const pieceCode = piece.charCodeAt(0); // קורא פעם אחת את קוד התו של הכלי.\n        const color = pieceCode < 97 ? COLORS.WHITE : COLORS.BLACK; // מפענח צבע לפי אות גדולה או קטנה בלי קריאה למתודת color.\n        const type = ChessPiece.TYPE_BY_CODE[pieceCode] || piece.toLowerCase(); // מפענח סוג מטבלת קוד התו בלי קריאה למתודת type.',
        "inline-piece-decode"
    );
} // מסיים וריאציית פענוח כלי משולב.

function passCachedSlidingColor(sourceText) { // בודק העברת צבע שכבר חושב אל סריקת הרץ, הצריח והמלכה.
    let result = replaceEvery(
        sourceText,
        'generateSlidingMoves(row, col, directions, tacticalOnly = false) {',
        'generateSlidingMoves(row, col, directions, tacticalOnly = false, movingColor = null) {',
        "cached-sliding-color signature"
    );
    result = replaceEvery(
        result,
        'const color = ChessPiece.color(board[row][col]); // מגלה את צבע הכלי שנמצא במשבצת המוצא.',
        'const color = movingColor || ChessPiece.color(board[row][col]); // משתמש בצבע שהתקבל מהקורא, או מחשב אותו כשקוראים למתודה ללא צבע.',
        "cached-sliding-color body"
    );
    result = replaceEvery(result,
        'this.generateSlidingMoves(row, col, ChessPosition.BISHOP_DIRECTIONS, tacticalOnly)',
        'this.generateSlidingMoves(row, col, ChessPosition.BISHOP_DIRECTIONS, tacticalOnly, color)',
        "cached-sliding-color bishop call"
    );
    result = replaceEvery(result,
        'this.generateSlidingMoves(row, col, ChessPosition.ROOK_DIRECTIONS, tacticalOnly)',
        'this.generateSlidingMoves(row, col, ChessPosition.ROOK_DIRECTIONS, tacticalOnly, color)',
        "cached-sliding-color rook call"
    );
    result = replaceEvery(result,
        '[...ChessPosition.BISHOP_DIRECTIONS, ...ChessPosition.ROOK_DIRECTIONS], tacticalOnly)',
        '[...ChessPosition.BISHOP_DIRECTIONS, ...ChessPosition.ROOK_DIRECTIONS], tacticalOnly, color)',
        "cached-sliding-color queen call"
    );
    return result; // מחזיר את העותק שבו צבע הכלי מועבר במקום להיקרא מחדש.
} // מסיים וריאציית העברת צבע.

function inlineTargetDecode(sourceText) { // בודק פענוח ישיר של צבע וסוג הכלי ביעד במקום קריאות color/type.
    let result = replaceEvery(sourceText,
        'if (ChessPiece.color(target) !== color) {',
        'if ((target.charCodeAt(0) < 97 ? COLORS.WHITE : COLORS.BLACK) !== color) {',
        "target decode sliding"
    );
    result = replaceEvery(result,
        'if (target && ChessPiece.color(target) !== color) {',
        'if (target && (target.charCodeAt(0) < 97 ? COLORS.WHITE : COLORS.BLACK) !== color) {',
        "target decode pawn"
    );
    result = replaceEvery(result,
        'if ((!target || ChessPiece.color(target) !== color) && (!tacticalOnly || Boolean(target))) {',
        'if ((!target || (target.charCodeAt(0) < 97 ? COLORS.WHITE : COLORS.BLACK) !== color) && (!tacticalOnly || Boolean(target))) {',
        "target decode leaper"
    );
    result = replaceEvery(result,
        '                    if (adjacent && ChessPiece.type(adjacent) === PIECE_TYPES.PAWN && ChessPiece.color(adjacent) !== color) { // מוודא שהכלי הסמוך אכן חייל של היריב.',
        '                    const adjacentCode = adjacent ? adjacent.charCodeAt(0) : 0; // קורא את קוד התו פעם אחת, ורק אם יש כלי סמוך.\n                    if (adjacent && ChessPiece.TYPE_BY_CODE[adjacentCode] === PIECE_TYPES.PAWN && (adjacentCode < 97 ? COLORS.WHITE : COLORS.BLACK) !== color) { // בודק סוג וצבע דרך קוד התו בלי שתי קריאות מתודה.',
        "target decode en passant"
    );
    return result; // מחזיר גרסה שבה בדיקות היעד מפענחות את התו ישירות.
} // מסיים פענוח ישיר של כלי יעד.

function inlineMoveOrderType(sourceText) { // בודק פענוח סוגי כלים ישירות בדירוג הכאות.
    return replaceEvery(sourceText,
        '        if (victim) score += 12000 + ChessSearchEngine.VALUES[ChessPiece.type(victim)] * 10 - ChessSearchEngine.VALUES[ChessPiece.type(attacker)]; // אם יש כלי שנלכד, מעניק בונוס גדול ומעדיף ללכוד כלי יקר בעזרת כלי זול; זהו סדר הכאות מסוג MVV-LVA.',
        '        if (victim) { // אם יש הכאה, מפענח את שני סוגי הכלים פעם אחת.\n            const victimType = ChessPiece.TYPE_BY_CODE[victim.charCodeAt(0)] || victim.toLowerCase(); // מזהה את סוג הכלי שנלכד בלי קריאה למתודת type.\n            const attackerType = ChessPiece.TYPE_BY_CODE[attacker.charCodeAt(0)] || attacker.toLowerCase(); // מזהה את סוג הכלי המכה בלי קריאה למתודת type.\n            score += 12000 + ChessSearchEngine.VALUES[victimType] * 10 - ChessSearchEngine.VALUES[attackerType]; // שומר בדיוק את נוסחת MVV-LVA המקורית.\n        } // מסיים ניקוד הכאה לאחר פענוח סוגי הכלים.',
        "move order type decode"
    );
} // מסיים פענוח ישיר בדירוג הכאות.

const variants = [ // משווה פענוח יעדים ופענוח דירוג הכאות בנפרד, ואז את שילובם.
    { name: "מקור-נוכחי", transform: (value) => value }, // מריץ את קובץ המשחק ללא שינוי כקו בסיס.
    { name: "פענוח-יעדי-כלים-ישיר", transform: inlineTargetDecode }, // מחליף קריאות צבע/סוג של כלי יעד בפענוח קוד תו.
    { name: "פענוח-סוגים-בדירוג-הכאות", transform: inlineMoveOrderType }, // מפענח את סוג הכלי התוקף והנתקף פעם אחת בכל ניקוד הכאה.
    { name: "שילוב-פענוח-חם", transform: (value) => inlineMoveOrderType(passCachedSlidingColor(inlinePieceDecode(inlineTargetDecode(value)))) }, // בודק שילוב של פענוח ישיר בכל האזורים שנמצאו חמים.
]; // מסיים את הווריאציות.

const positions = [ // משתמש באותן ארבע עמדות כדי להשוות לכל התוצאות הקודמות.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // בודק פתיחה רגילה.
    { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // בודק עמדה פתוחה.
    { name: "מרכז סגור", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9" }, // בודק עמדה צפופה.
    { name: "סיום חיילים", fen: "8/5pk1/6p1/3p4/3P4/6P1/5PK1/8 w - - 0 1" }, // בודק סיום עם מעט כלים.
]; // מסיים רשימת העמדות.

const DEPTH = 5; // קובע עומק קבוע לכל הגרסאות.
const REPEATS = 41; // מודד 41 חזרות בכל עמדה כדי לצמצם רעש במדידת החציון.
const apis = new Map(variants.map((variant) => [variant.name, loadApi("v24-frequency-" + variant.name, variant.transform(source))])); // טוען כל מנוע עם שינויו בלבד, בלי לגעת בקובץ המשחק.
const aggregateMedians = new Map(variants.map((variant) => [variant.name, []])); // שומר את חציון זמן החיפוש של כל עמדה כדי לחשב יתרון מצטבר בין כל העמדות.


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



const typeInputs = [null, undefined, "", "P", "N", "B", "R", "Q", "K", "p", "n", "b", "r", "q", "k", "X", "?", "abc"]; // בודק את 12 סוגי הכלים וגם מחרוזות חריגות.
const referenceType = apis.get("מקור-נוכחי").ChessPiece.type; // שומר את המימוש המקורי מלפני האופטימיזציה להשוואת התשובות.
for (const variant of variants.slice(1)) { // בודק כל חלופה לפני מדידת הזמן.
    const candidateType = apis.get(variant.name).ChessPiece.type; // שולף את המימוש החלופי.
    for (const piece of typeInputs) assert.equal(candidateType(piece), referenceType(piece), variant.name + " שינה את סוג הכלי עבור " + String(piece)); // דורש את אותה תוצאה בכל הקלטים.
} // מסיים בדיקת שקילות לזיהוי סוג הכלי.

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
    const baseline = warmResults.get("מקור-נוכחי"); // מגדיר את מנוע הבסיס כנקודת השוואה.
    for (const variant of variants) { // מאמת את כל הווריאציות מול מנוע הבסיס.
        const result = warmResults.get(variant.name); // שולף תוצאת חימום.
        assert.deepEqual({ move: result.move, score: result.score, depth: result.depth, nodes: result.nodes }, { move: baseline.move, score: baseline.score, depth: baseline.depth, nodes: baseline.nodes }, variant.name + " שינה את תוצאת החיפוש ב-" + position.name); // דורש מהלך, ציון, עומק ומספר צמתים זהים.
    } // מסיים אימות חימום.

    const samples = new Map(variants.map((variant) => [variant.name, []])); // מכין מערך זמנים לכל גרסה.
    for (let round = 0; round < REPEATS; round += 1) { // מבצע 21 חזרות מלאות.
        const order = round % 2 === 0 ? variants : variants.slice().reverse(); // מחליף את סדר הגרסאות בכל סבב כדי להפחית הטיית חימום וסדר.
        for (const variant of order) { // מודד גרסה אחת.
            const result = run(variant.name, position.fen); // מריץ את החיפוש.
            assert.deepEqual({ move: result.move, score: result.score, depth: result.depth, nodes: result.nodes }, { move: baseline.move, score: baseline.score, depth: baseline.depth, nodes: baseline.nodes }, variant.name + " שינה את החיפוש ב-" + position.name + " בסבב " + round); // מוודא שהתוצאה נשארת זהה בכל חזרה.
            samples.get(variant.name).push(result.elapsedMs); // שומר את הזמן בקבוצת הגרסה המתאימה.
        } // מסיים מדידת גרסה.
    } // מסיים חזרות לעמדה.

    const baseMedian = median(samples.get("מקור-נוכחי")); // מחשב חציון של מנוע הבסיס.
    const positionResults = variants.map((variant) => { // מסכם חציון אחד לכל גרסה בעמדה הנוכחית.
        const value = median(samples.get(variant.name)); // מחשב את חציון זמן החיפוש של הגרסה.
        aggregateMedians.get(variant.name).push(value); // שומר את החציון כדי לחשב בסוף את התוצאה המצטברת.
        return { name: variant.name, medianMs: Number(value.toFixed(2)), savedPercent: Number(((baseMedian - value) / baseMedian * 100).toFixed(2)) }; // מחזיר השוואה מול הבסיס.
    }); // מסיים איסוף תוצאות העמדה.
    console.log("OP_PROFILE_COMPARE " + JSON.stringify({ position: position.name, depth: DEPTH, repeats: REPEATS, nodes: baseline.nodes, move: baseline.move, score: baseline.score, variants: positionResults })); // מדפיס השוואת חציון וזמן שנחסך בכל עמדה.
} // מסיים את כל העמדות.

const aggregateBaseline = aggregateMedians.get("מקור-נוכחי").reduce((sum, value) => sum + value, 0); // מחבר את חציוני כל העמדות בקו הבסיס.
console.log("OP_PROFILE_AGGREGATE " + JSON.stringify({ depth: DEPTH, repeatsPerPosition: REPEATS, positions: positions.length, variants: variants.map((variant) => { const totalMs = aggregateMedians.get(variant.name).reduce((sum, value) => sum + value, 0); return { name: variant.name, summedPositionMediansMs: Number(totalMs.toFixed(2)), savedMs: Number((aggregateBaseline - totalMs).toFixed(2)), savedPercent: Number(((aggregateBaseline - totalMs) / aggregateBaseline * 100).toFixed(2)) }; }) })); // מציג הכרעה מצטברת לפי סכום חציוני זמני העמדות, ולא דורש ניצחון בכל עמדה בנפרד.
console.log("OP_PROFILE_COMPARE_OK: כל החלופות החזירו את אותו מהלך, ציון, עומק ומספר צמתים כמו מנוע הבסיס בכל החזרות."); // מאשר שהמדידה הושלמה ללא שינוי בהתנהגות השחמט.
