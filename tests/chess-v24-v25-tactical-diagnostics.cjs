"use strict"; // מפעיל מצב קפדני כדי שטעויות בבדיקת האבחון לא יוסתרו.
const assert = require("node:assert/strict"); // מאמת את תקינות נתוני המשחק והמהלכים.
const fs = require("node:fs"); // קורא את קובצי המשחק ואת תוצאות הטורניר.
const path = require("node:path"); // בונה נתיבים לקבצים.
const vm = require("node:vm"); // טוען כל גרסת מנוע בסביבה מבודדת.
const { Worker } = require("node:worker_threads"); // מריץ מנועי שחמט ב-thread נפרד כדי לאפשר Ponder במקביל.
const { performance } = require("node:perf_hooks"); // מודד את זמן החיפוש בפועל.

const V24_FILE = process.env.CHESS_V24_FILE; // נתיב לקובץ V24 היציב שה-workflow יוריד.
const V25_FILE = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html"); // נתיב לקובץ V25.
const INPUT_FILE = path.join(__dirname, "fixtures", "chess-v24-v25-head-to-head-results.json"); // תוצאות 48 המשחקים שמכילים את העמדות לאבחון.
const OUTPUT_FILE = path.join(__dirname, "chess-v24-v25-tactical-diagnostics-results.json"); // קובץ הפלט המפורט של בדיקת האבחון.
const MOVE_TIME_MS = 1000; // משתמש באותה שניית חשיבה כמו בטורניר המקורי.
const MAX_DEPTH = 64; // משתמש באותו גבול עומק טכני כמו בטורניר.
const SEARCH_TIMEOUT_MS = MOVE_TIME_MS + 10000; // מונע המתנה אינסופית במקרה של תקלה במנוע.
const PONDER_WAIT_MS = 1000; // נותן ל-Ponder זמן הכנה הזהה לזמן החשיבה של היריב במשחק המקורי.

function loadGame(file, label) { // טוען את מחלקות המשחק מתוך קובץ HTML.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ המשחק בשלמותו.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את קוד JavaScript המוטמע במשחק.
    assert.ok(match, "לא נמצא JavaScript בקובץ " + label); // עוצר אם קובץ המשחק פגום.
    const gameModule = { exports: {} }; // מכין אובייקט ייצוא למחלקות.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק לקוד את ממשקי JavaScript הדרושים.
    new vm.Script(match[1], { filename: label + ".js" }); // בודק את התחביר לפני ההרצה.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 30000 }); // טוען את הקוד בסביבה מבודדת.
    assert.ok(gameModule.exports.ChessGame && gameModule.exports.ChessPosition && gameModule.exports.ChessSearchEngine, "מחלקות " + label + " לא יוצאו"); // מוודא שמחלקות המשחק והמנוע זמינות.
    return gameModule.exports; // מחזיר את ממשק הגרסה.
} // מסיים טעינת גרסת מנוע.

const api24 = loadGame(V24_FILE, "V24"); // טוען את מנוע V24 היציב.
const api25 = loadGame(V25_FILE, "V25"); // טוען את מנוע V25.
const rulesApi = api25; // משתמש במימוש החוקים של V25 לשחזור משותף של אותן עמדות.

const OPENINGS = { // שומר את רצפי 24 הפתיחות ששימשו בטורניר.
    "הפתיחה הרגילה": [], // העמדה ההתחלתית.
    "פתיחה איטלקית": ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"], // פיתוח איטלקי קלאסי.
    "גמביט המלכה": ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6"], // מבנה גמביט המלכה הנדחה.
    "הגנה סיציליאנית": ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4"], // מבנה סיציליאני פתוח.
    "הגנה צרפתית": ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3", "f8b4"], // וריאציה עם ריתוק הפרש.
    "פתיחה אנגלית": ["c2c4", "e7e5", "b1c3", "g8f6", "g2g3", "d7d5"], // מבנה אנגלי מול ...e5.
    "גמביט המלכה המקובל": ["d2d4", "d7d5", "c2c4", "d5c4", "g1f3", "g8f6"], // השחור מקבל את הגמביט.
    "מערך לונדון": ["d2d4", "d7d5", "c1f4", "g8f6", "e2e3", "e7e6"], // פיתוח לונדוני יציב.
    "הגנה הודית של המלך": ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "f8g7"], // פיאנקטו שחור.
    "הגנת גרינפלד": ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "d7d5"], // מאבק מרכזי חד.
    "פתיחת קטלאנית": ["d2d4", "g8f6", "c2c4", "e7e6", "g2g3", "d7d5"], // פיתוח הבישוף ל-g2.
    "פתיחה ספרדית": ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6"], // רוי לופז.
    "פתיחה סקוטית": ["e2e4", "e7e5", "g1f3", "b8c6", "d2d4", "e5d4"], // פתיחת המרכז בסקוטית.
    "ארבעת הפרשים": ["e2e4", "e7e5", "g1f3", "b8c6", "b1c3", "g8f6"], // פיתוח סימטרי של הפרשים.
    "הגנת פטרוב": ["e2e4", "e7e5", "g1f3", "g8f6", "f3e5", "d7d6"], // התקפת פטרוב.
    "סיציליאנית ניידורף": ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6"], // מבנה ניידורף מוקדם.
    "הדרקון הסיציליאני": ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g7g6"], // פיאנקטו בהגנה הסיציליאנית.
    "הגנת קארו-קאן": ["e2e4", "c7c6", "d2d4", "d7d5", "b1c3", "d5e4"], // מבנה קארו-קאן.
    "הגנת פירץ": ["e2e4", "d7d6", "d2d4", "g8f6", "b1c3", "g7g6"], // פיתוח פיאנקטו.
    "הגנה סקנדינבית": ["e2e4", "d7d5", "e4d5", "d8d5", "b1c3", "d5a5"], // המלכה יוצאת ל-a5.
    "הגנת אליוכין": ["e2e4", "g8f6", "e4e5", "f6d5", "d2d4", "d7d6"], // הפרש מותקף במרכז.
    "אנגלית סימטרית": ["c2c4", "c7c5", "b1c3", "b8c6", "g2g3", "g7g6"], // מבנה סימטרי באגף המלכה.
    "פתיחת נימצו-לרסן": ["b2b3", "d7d5", "c1b2", "g8f6", "e2e3", "e7e6"], // פיאנקטו מוקדם של הלבן.
    "הגנה הולנדית": ["d2d4", "f7f5", "g2g3", "g8f6", "f1g2", "e7e6"], // מבנה הולנדי.
}; // מסיים את מיפוי הפתיחות.

function squareName(square) { // ממיר משבצת למחרוזת שחמט.
    return "abcdefgh"[square.col] + String(8 - square.row); // מחזיר אות טור ומספר שורה.
} // מסיים המרה.

function moveUci(move) { // ממיר מהלך לאותיות UCI.
    return squareName(move.from) + squareName(move.to) + (move.promotion || ""); // מחבר מוצא, יעד והכתרה.
} // מסיים יצירת UCI.

function findMove(position, uci) { // מאתר מהלך חוקי לפי UCI.
    const from = { row: 8 - Number(uci[1]), col: "abcdefgh".indexOf(uci[0]) }; // מפענח משבצת מוצא.
    const to = { row: 8 - Number(uci[3]), col: "abcdefgh".indexOf(uci[2]) }; // מפענח משבצת יעד.
    const promotion = uci.length > 4 ? uci[4] : null; // מפענח הכתרה אם קיימת.
    return position.generateAllLegalMoves().find((move) => move.from.row === from.row && move.from.col === from.col && move.to.row === to.row && move.to.col === to.col && (move.promotion || null) === promotion); // מחזיר מהלך חוקי תואם.
} // מסיים איתור מהלך.

function snapshot(position) { // יוצר עותק עצמאי להעברה ל-Worker.
    return JSON.parse(JSON.stringify(position)); // מעביר נתונים פשוטים בלי הפניות משותפות.
} // מסיים יצירת עותק.

function parseRecord(record) { // מפרק שורת היסטוריה של הטורניר.
    const parts = record.split(" "); // מחלק צד, גרסה, מהלך ונתוני חיפוש.
    assert.ok(parts.length >= 3, "רשומת מהלך פגומה: " + record); // מוודא שיש לפחות צד, גרסה ומהלך.
    return { side: parts[0], version: parts[1], uci: parts[2] }; // מחזיר את הנתונים הדרושים לשחזור.
} // מסיים פירוק רשומת מהלך.

function applyUci(position, counts, uci) { // מבצע מהלך ומעדכן היסטוריית חזרות.
    const move = findMove(position, uci); // מאתר את המהלך החוקי בעמדה הנוכחית.
    assert.ok(move, "מהלך לא חוקי בזמן שחזור: " + uci); // עוצר אם ההיסטוריה אינה ניתנת לשחזור.
    position.applyMove(move); // מבצע את המהלך על הלוח.
    const key = position.positionKey(); // מחשב מפתח לעמדה החדשה.
    counts.set(key, (counts.get(key) || 0) + 1); // מעדכן כמה פעמים הופיעה העמדה.
    return move; // מחזיר את המהלך שבוצע.
} // מסיים שחזור מהלך.

function replayBeforeLosingMove(game) { // משחזר את העמדה לפני המהלך האחרון של המנוע שהפסיד.
    const openingMoves = OPENINGS[game.opening]; // שולף את רצף הפתיחה של המשחק.
    assert.ok(openingMoves, "פתיחה לא מוכרת בנתוני המשחק: " + game.opening); // מוודא שהפתיחה קיימת.
    const records = game.history.map(parseRecord); // מפרק את כל רשומות המהלכים.
    assert.ok(records.length >= 4, "משחק קצר מדי לשחזור: " + game.game); // מוודא שיש היסטוריה מספקת.
    const losingIndex = records.length - 2; // המהלך של המפסיד הוא הלפני-אחרון; המהלך האחרון הוא המט.
    const losingRecord = records[losingIndex]; // שולף את המהלך האחרון שהמפסיד ביצע.
    const matingRecord = records[records.length - 1]; // שולף את המהלך שנתן מט.
    const losingVersion = game.winner === "V24" ? "V25" : "V24"; // מזהה איזו גרסה הפסידה במשחק שהסתיים במט.
    assert.equal(losingRecord.version, losingVersion, "המהלך הלפני-אחרון אינו שייך לגרסה שהפסידה במשחק " + game.game); // מוודא שהזיהוי עקבי.
    assert.equal(game.reason, "מט", "העמדה אינה ממשחק שהסתיים במט"); // מוודא שסיבת הסיום היא מט.
    const position = new rulesApi.ChessPosition(); // יוצר לוח פתיחה.
    const counts = new Map([[position.positionKey(), 1]]); // רושם את העמדה ההתחלתית בהיסטוריית החזרות.
    for (const uci of openingMoves) applyUci(position, counts, uci); // משחזר את רצף הפתיחה.
    const previousOpponentIndex = losingIndex - 1; // המהלך הקודם הוא מהלך היריב שהוביל לתור האחרון של המפסיד.
    for (let index = 0; index < previousOpponentIndex; index += 1) applyUci(position, counts, records[index].uci); // משחזר את כל המהלכים עד רגע לפני מהלך היריב הקודם.
    const ponderPosition = snapshot(position); // שומר את העמדה שבה היריב חושב והפסיד היה אמור לבצע Ponder.
    const ponderCounts = new Map(counts); // שומר את היסטוריית החזרות שהייתה ידועה לפני מהלך היריב.
    applyUci(position, counts, records[previousOpponentIndex].uci); // מבצע את מהלך היריב בפועל כדי להגיע לעמדת החיפוש של המפסיד.
    assert.equal(position.turn, losingRecord.side === "לבן" ? "w" : "b", "התור בעמדה המשוחזרת אינו של המפסיד במשחק " + game.game); // מאמת שהתור נכון.
    return { position, counts, ponderPosition, ponderCounts, losingVersion, actualLosingMove: losingRecord.uci, matingMove: matingRecord.uci }; // מחזיר את העמדה ואת נתוני ההכנה המוקדמת.
} // מסיים שחזור עמדה.

function findMateInOne(position) { // בודק אם לצד שבתור יש מהלך שמסיים את המשחק במט מיד.
    const legalMoves = position.generateAllLegalMoves(); // יוצר את כל המהלכים החוקיים של הצד התוקף.
    for (const move of legalMoves) { // בודק כל מהלך תוקף אפשרי.
        const probe = new rulesApi.ChessPosition(snapshot(position)); // יוצר לוח ניסוי עצמאי.
        probe.applyMove(move); // מבצע את המהלך החשוד.
        if (probe.generateAllLegalMoves().length === 0 && probe.isInCheck(probe.turn)) return moveUci(move); // מזהה מט אם אין תגובה חוקית והמלך בשח.
    } // מסיים בדיקת כל המהלכים.
    return null; // אין לצד שבתור מט מיידי.
} // מסיים בדיקת מט במהלך אחד.

function classifySafeMoves(position) { // מזהה אילו מהלכים מונעים מט במהלך הבא.
    const legalMoves = position.generateAllLegalMoves(); // מקבל את כל המהלכים החוקיים בעמדה.
    const safeMoves = []; // ישמור מהלכים שאינם מאפשרים מט מיידי.
    const unsafeMoves = []; // ישמור מהלכים שמאפשרים ליריב מט מיידי.
    for (const move of legalMoves) { // בודק כל מהלך מועמד.
        const probe = new rulesApi.ChessPosition(snapshot(position)); // מעתיק את העמדה כדי לא לשנות את הלוח המקורי.
        probe.applyMove(move); // מבצע את המהלך המועמד.
        const matingReply = findMateInOne(probe); // בודק אם ליריב יש מט מיידי לאחר המהלך.
        if (matingReply) unsafeMoves.push({ move: moveUci(move), matingReply }); // מתעד מהלך שמאפשר מט ואת תגובת המט.
        else safeMoves.push(moveUci(move)); // מתעד מהלך שמונע מט מיידי.
    } // מסיים בדיקת כל המהלכים.
    return { legalMoveCount: legalMoves.length, safeMoves, unsafeMoves, forcedMateInOne: safeMoves.length === 0 }; // מחזיר תמונת מצב טקטית מלאה.
} // מסיים סיווג מהלכים בטוחים.

const workerBootstrap = [ // מגדיר מעטפת Worker שתואמת למבנה ההודעות של שתי הגרסאות.
    '"use strict";', // מפעיל מצב קפדני בתוך ה-Worker.
    'const { parentPort, workerData } = require("node:worker_threads");', // מקבל ערוץ הודעות ונתוני אתחול.
    'const vm = require("node:vm");', // יוצר סביבת JavaScript נפרדת למנוע.
    'const { performance } = require("node:perf_hooks");', // מספק שעון למדידת חיפוש.
    'const self = { postMessage(message) { parentPort.postMessage(message); } };', // מחבר הודעות שהמנוע מחזיר להורה.
    'const sandbox = { self, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise };', // מספק למנוע ממשקי JavaScript הדרושים.
    'const context = vm.createContext(sandbox);', // יוצר סביבת הרצה מבודדת.
    'vm.runInContext(workerData.source, context, { filename: workerData.label + ".worker.js", timeout: 30000 });', // טוען את קוד ה-Worker של הגרסה הנבדקת.
    'parentPort.postMessage({ ready: true });', // מודיע שהמנוע מוכן לקבל פקודות.
    'parentPort.on("message", (command) => {', // מאזין לפקודות מהתהליך הראשי.
    '    try {', // מגן מפני שגיאות בזמן פקודה.
    '        if (command.kind === "ponder") {', // מטפל בהכנה מוקדמת של מהלכי היריב.
    '            const data = workerData.label === "V24" ? ["ponder", command.id, command.position, command.counts, command.maxDepth, command.budgetMs] : ["ponder", command.id, command.position, command.counts, command.maxDepth];', // מתאים את מבנה הודעת Ponder לכל גרסה.
    '            context.self.onmessage({ data });', // מעביר את פקודת Ponder למנוע.
    '        } else if (command.kind === "search") {', // מטפל בבקשת חיפוש רגילה.
    '            context.self.onmessage({ data: ["search", command.id, command.position, command.counts, command.maxDepth, command.timeMs] });', // מעביר את בקשת החיפוש למנוע.
    '        }', // מסיים בחירה לפי סוג הפקודה.
    '    } catch (error) { parentPort.postMessage([command.id, 2, String(error && error.stack || error)]); }', // מחזיר שגיאה להורה אם הפקודה נכשלה.
    '});', // מסיים האזנה לפקודות.
].join("\n"); // מחבר את שורות המעטפת לקוד Worker אחד.

function createAgent(api, label) { // יוצר מנוע עצמאי עם אפשרות Ponder.
    const source = new api.ChessGame(null).workerSource(); // מפיק את אותו קוד Worker שבו משתמש המשחק.
    const worker = new Worker(workerBootstrap, { eval: true, workerData: { source, label } }); // מפעיל את המנוע ב-thread נפרד.
    const pending = new Map(); // שומר חיפושים שממתינים לתשובה.
    const errors = []; // אוסף שגיאות Ponder שהתרחשו ברקע.
    let id = 1; // מאתחל מזהי בקשות.
    let readyResolve; // ישמור פונקציית השלמת אתחול.
    let readyReject; // ישמור פונקציית כשל אתחול.
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; }); // יוצר הבטחה לטעינה מלאה.
    worker.on("message", (message) => { // מקבל הודעות מהמנוע.
        if (message && message.ready) { readyResolve(); return; } // מסמן שהמנוע מוכן.
        if (!Array.isArray(message)) return; // מתעלם מהודעות שאינן תוצאות מנוע.
        const entry = pending.get(message[0]); // מאתר בקשת חיפוש לפי מזהה.
        if (!entry) { if (message[1] === 2) errors.push(message[2]); return; } // מתעד שגיאת רקע שאינה שייכת לחיפוש.
        if (message[1] === 1) { clearTimeout(entry.timer); pending.delete(message[0]); entry.resolve(message); } // משלים חיפוש מוצלח.
        else if (message[1] === 2) { clearTimeout(entry.timer); pending.delete(message[0]); entry.reject(new Error(String(message[2]))); } // דוחה חיפוש שנכשל.
    }); // מסיים האזנה להודעות.
    worker.on("error", (error) => { // מטפל בכשל Worker.
        readyReject(error); // מסמן כשל אתחול אם עוד לא הסתיים.
        for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(error); } // נכשל בכל החיפושים שממתינים.
        pending.clear(); // מנקה את בקשות החיפוש.
    }); // מסיים טיפול בכשל Worker.
    return {
        errors, // חושף שגיאות רקע שנאספו.
        waitReady: () => ready, // מאפשר להמתין לטעינה.
        ponder(position, counts) { // מתחיל הכנה מקדימה לעמדה עתידית.
            worker.postMessage({ kind: "ponder", id: id++, position, counts, maxDepth: MAX_DEPTH, budgetMs: PONDER_WAIT_MS }); // שולח הודעת Ponder עם התקציב המתאים.
        }, // מסיים שליחת Ponder.
        async search(position, counts) { // מבקש מהלך בתקציב קבוע.
            const requestId = id++; // מקצה מזהה לבקשת החיפוש.
            const result = new Promise((resolve, reject) => { // יוצר הבטחה לקבלת התוצאה.
                const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(label + " חרג מתקציב החיפוש")); }, SEARCH_TIMEOUT_MS); // עוצר המתנה במקרה של חיפוש תקוע.
                pending.set(requestId, { resolve, reject, timer }); // שומר פעולות השלמה.
            }); // מסיים יצירת הבטחה.
            worker.postMessage({ kind: "search", id: requestId, position, counts, maxDepth: MAX_DEPTH, timeMs: MOVE_TIME_MS }); // שולח את העמדה למנוע.
            return result; // מחזיר את ההבטחה לתוצאת החיפוש.
        }, // מסיים חיפוש.
        close: () => worker.terminate(), // סוגר את Worker בתום הניסוי.
    }; // מחזיר ממשק מנוע.
} // מסיים יצירת מנוע.

function delay(ms) { // יוצר השהיה קצרה בזמן ש-Ponder פועל ברקע.
    return new Promise((resolve) => setTimeout(resolve, ms)); // משלים לאחר מספר המילישניות שנקבע.
} // מסיים יצירת השהיה.

async function runTrial(api, label, position, counts, ponderInput, usePonder) { // מריץ חיפוש זהה עם או בלי Ponder.
    const agent = createAgent(api, label); // יוצר Worker חדש כדי שלא יישאר מטמון מניסוי קודם.
    try { // מבטיח סגירת Worker גם במקרה של שגיאה.
        await agent.waitReady(); // ממתין לטעינת קוד המנוע.
        if (usePonder) { // מפעיל הכנה מוקדמת רק במצב Ponder.
            agent.ponder(snapshot(ponderInput.position), new Map(ponderInput.counts)); // נותן למנוע את העמדה שלפני מהלך היריב.
            await delay(PONDER_WAIT_MS); // מאפשר למנוע להכין ענף במשך שניית חשיבה אחת של היריב.
        } // מסיים שלב הכנה מקדימה.
        const started = performance.now(); // מתחיל מדידת זמן החיפוש בפועל.
        const response = await agent.search(snapshot(position), new Map(counts)); // מחפש מהלך בעמדה הממשית של המפסיד.
        const elapsedMs = Math.round(performance.now() - started); // מודד כמה זמן ארך החיפוש.
        const move = response[2]; // שולף את המהלך שנבחר.
        assert.ok(move, label + " לא החזיר מהלך"); // מוודא שהמנוע החזיר מהלך.
        return {
            version: label, // שומר את שם הגרסה.
            mode: usePonder ? "Ponder" : "ללא Ponder", // מסמן באיזה מצב נערך החיפוש.
            move: moveUci(move), // שומר את המהלך בפורמט UCI.
            score: Number(response[3]) || 0, // שומר את ציון המהלך שנבחר.
            depth: Number(response[4]) || 0, // שומר את עומק החיפוש שהושלם.
            nodes: Number(response[5]) || 0, // שומר את מספר הצמתים שנבדקו.
            elapsedMs, // שומר את זמן החיפוש.
            ponderHit: Boolean(response[7]), // בודק אם נעשה שימוש בענף שהוכן מראש.
            preparedDepth: Number(response[8]) || 0, // שומר את עומק הענף שהוכן מראש.
            backgroundErrors: agent.errors.slice(), // שומר שגיאות שהתרחשו בזמן ההכנה.
        }; // מחזיר את נתוני החיפוש.
    } finally { // מבטיח סגירת מנוע.
        await agent.close(); // מסיים את ה-Worker.
    } // מסיים ניקוי.
} // מסיים הרצת ניסיון.

function summarize(results) { // מחשב מדדים מסכמים לגרסאות ולמצבי החיפוש.
    const summary = {}; // יוצר אובייקט סיכום.
    for (const version of ["V24", "V25"]) { // עובר על שתי הגרסאות.
        summary[version] = {}; // פותח סיכום לגרסה.
        for (const mode of ["ללא Ponder", "Ponder"]) { // מפריד בין חיפוש רגיל לחיפוש שהוכן מראש.
            const rows = results.filter((item) => item.version === version && item.mode === mode); // מסנן את כל הניסויים המתאימים.
            const safe = rows.filter((item) => item.selectedMoveSafe).length; // סופר בחירות שמונעות מט מיידי.
            const blunders = rows.filter((item) => item.selectedMoveAllowsMate && item.safeMoveCount > 0).length; // סופר בחירות שמאפשרות מט אף שקיימת הגנה.
            const forced = rows.filter((item) => item.safeMoveCount === 0).length; // סופר עמדות שבהן אין הגנה מפני מט במהלך הבא.
            summary[version][mode] = {
                positions: rows.length, // מספר העמדות שנבדקו.
                safeChoices: safe, // מספר בחירות בטוחות.
                immediateMateBlunders: blunders, // מספר בחירות שמאפשרות מט מיידי למרות שקיימת הגנה.
                forcedMatePositions: forced, // מספר עמדות שבהן כל המהלכים מאפשרים מט.
                ponderHits: rows.filter((item) => item.ponderHit).length, // מספר שימושים בפועל ב-Ponder.
                averageDepth: Number((rows.reduce((sum, item) => sum + item.depth, 0) / Math.max(1, rows.length)).toFixed(2)), // עומק ממוצע.
                averageNodes: Math.round(rows.reduce((sum, item) => sum + item.nodes, 0) / Math.max(1, rows.length)), // צמתים ממוצעים.
                averageTimeMs: Math.round(rows.reduce((sum, item) => sum + item.elapsedMs, 0) / Math.max(1, rows.length)), // זמן ממוצע.
            }; // מסיים סיכום לגרסה ולמצב.
        } // מסיים מעבר על מצבי החיפוש.
    } // מסיים מעבר על הגרסאות.
    return summary; // מחזיר את הסיכום.
} // מסיים חישוב סיכום.

async function main() { // מפעיל את בדיקת האבחון על כל המשחקים שהסתיימו במט.
    assert.ok(V24_FILE && fs.existsSync(V24_FILE), "קובץ V24 חסר"); // מוודא שקובץ V24 היציב קיים.
    assert.ok(fs.existsSync(V25_FILE), "קובץ V25 חסר"); // מוודא שקובץ V25 קיים.
    assert.ok(fs.existsSync(INPUT_FILE), "קובץ תוצאות 48 המשחקים חסר"); // מוודא שנתוני הטורניר זמינים.
    const input = JSON.parse(fs.readFileSync(INPUT_FILE, "utf8")); // קורא את תוצאות הטורניר.
    assert.equal(input.games.length, 48, "קובץ הקלט אינו מכיל 48 משחקים"); // מוודא שהקובץ הוא הטורניר המלא.
    const mateGames = input.games.filter((game) => game.reason === "מט"); // בוחר משחקים שהסתיימו במט.
    assert.equal(mateGames.length, 37, "מספר משחקי המט שונה מהמצופה"); // מוודא שמספר עמדות האבחון ידוע.
    const results = []; // שומר תוצאות לכל גרסה ולכל מצב חיפוש.
    const cases = []; // שומר עמדות משוחזרות ונתוני רקע.
    for (const game of mateGames) { // משחזר כל משחק שהסתיים במט.
        const replay = replayBeforeLosingMove(game); // משחזר את העמדה לפני המהלך האחרון של המפסיד.
        const tactical = classifySafeMoves(replay.position); // מחשב אילו מהלכים היו מונעים מט מיידי.
        const actualUnsafe = tactical.unsafeMoves.find((item) => item.move === replay.actualLosingMove); // בודק אם המהלך ההיסטורי אכן אפשר מט מיידי.
        cases.push({
            game: game.game, // מספר המשחק המקורי.
            opening: game.opening, // שם הפתיחה.
            losingVersion: replay.losingVersion, // גרסת המנוע שהפסידה במשחק.
            actualLosingMove: replay.actualLosingMove, // המהלך ההיסטורי של המפסיד.
            actualMatingMove: replay.matingMove, // המהלך שבו היריב נתן מט.
            sideToMove: replay.position.turn, // צבע הצד שהיה צריך לבחור מהלך.
            inCheck: replay.position.isInCheck(replay.position.turn), // בודק אם המפסיד כבר היה בשח.
            legalMoveCount: tactical.legalMoveCount, // מספר המהלכים החוקיים.
            safeMoveCount: tactical.safeMoves.length, // מספר מהלכים שמונעים מט מיידי.
            safeMoves: tactical.safeMoves, // רשימת כל ההגנות מפני מט מיידי.
            unsafeMoves: tactical.unsafeMoves, // רשימת מהלכים שמאפשרים מט ותגובות המט.
            actualMoveAllowsMate: Boolean(actualUnsafe), // מסמן אם המהלך ההיסטורי אפשר מט מיידי.
            actualMoveMatingReply: actualUnsafe ? actualUnsafe.matingReply : null, // שומר את מהלך המט האפשרי.
            ponderInput: { position: replay.ponderPosition, counts: Array.from(replay.ponderCounts.entries()) }, // שומר את העמדה וההיסטוריה לצורך הכנת Ponder.
            position: snapshot(replay.position), // שומר את העמדה שבה המנוע אמור לבחור מהלך.
            counts: Array.from(replay.counts.entries()), // שומר את היסטוריית החזרות.
        }); // מסיים שמירת מקרה.
    } // מסיים שחזור עמדות המט.
    assert.equal(cases.length, 37, "לא שוחזרו כל עמדות המט"); // מוודא שכל העמדות שוחזרו.
    const historicalBlunders = cases.filter((item) => item.actualMoveAllowsMate && item.safeMoveCount > 0).length; // סופר כמה מהלכים היסטוריים אפשרו מט אף שהייתה הגנה.
    console.log("שוחזרו " + cases.length + " עמדות מט; " + historicalBlunders + " מהלכים היסטוריים אפשרו מט מיידי למרות שהייתה הגנה."); // מדווח ממצא ראשוני.

    let completed = 0; // מונה את מספר ניסויי המנועים שהסתיימו.
    for (const item of cases) { // בודק את שתי הגרסאות בכל עמדה.
        const position = new rulesApi.ChessPosition(item.position); // משחזר אובייקט עמדה עצמאי.
        const counts = new Map(item.counts); // משחזר היסטוריית חזרות.
        const ponderInput = { position: item.ponderInput.position, counts: new Map(item.ponderInput.counts) }; // משחזר את נתוני ההכנה המוקדמת.
        for (const [version, api] of [["V24", api24], ["V25", api25]]) { // בודק קודם V24 ואחר כך V25.
            for (const usePonder of [false, true]) { // מריץ חיפוש רגיל וחיפוש עם Ponder.
                const trial = await runTrial(api, version, position, counts, ponderInput, usePonder); // מריץ חיפוש על אותה עמדה.
                const unsafe = item.unsafeMoves.find((entry) => entry.move === trial.move); // בודק אם המהלך שנבחר מאפשר מט מיידי.
                const result = {
                    game: item.game, // מזהה את המשחק שממנו נלקחה העמדה.
                    opening: item.opening, // שומר את הפתיחה.
                    historicalLoser: item.losingVersion, // שומר מי הפסיד במשחק המקורי.
                    safeMoveCount: item.safeMoveCount, // שומר כמה הגנות קיימות.
                    selectedMoveSafe: !unsafe, // מסמן אם הבחירה מונעת מט מיידי.
                    selectedMoveAllowsMate: Boolean(unsafe), // מסמן אם הבחירה מאפשרת מט.
                    matingReply: unsafe ? unsafe.matingReply : null, // שומר את תגובת המט אם קיימת.
                    ...trial, // מוסיף עומק, צמתים, ציון וזמן.
                }; // מסיים יצירת תוצאה.
                results.push(result); // מוסיף תוצאה לרשימה.
                completed += 1; // מקדם את מונה הניסויים.
                console.log("אבחון " + completed + "/148 | משחק " + item.game + " | " + version + " | " + trial.mode + " | מהלך " + trial.move + " | בטוח=" + result.selectedMoveSafe + " | עומק=" + trial.depth + " | PonderHit=" + trial.ponderHit); // מציג התקדמות.
                fs.writeFileSync(OUTPUT_FILE, JSON.stringify({ summary: summarize(results), historicalBlunders, cases, results }, null, 2)); // שומר תוצאות ביניים אחרי כל חיפוש.
            } // מסיים בדיקת Ponder.
        } // מסיים בדיקת שתי הגרסאות.
    } // מסיים בדיקת כל העמדות.
    const finalSummary = summarize(results); // מחשב סיכום סופי.
    const output = { gamesAnalyzed: input.games.length, matePositions: cases.length, historicalBlunders, summary: finalSummary, cases, results }; // מכין קובץ סופי מלא.
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2)); // שומר את התוצאות המלאות.
    console.log("האבחון הסתיים בהצלחה: " + results.length + " חיפושים בארבעה מצבי השוואה."); // מאשר השלמה.
    console.log(JSON.stringify(finalSummary, null, 2)); // מדפיס סיכום נוח לקריאה.
} // מסיים את main.

main().catch((error) => { // מטפל בשגיאה שלא נתפסה.
    console.error(error.stack || error.message); // מציג פירוט שגיאה.
    process.exitCode = 1; // מסמן את ההרצה ככושלת.
}); // מפעיל את בדיקת האבחון.

// קובץ האבחון משחזר כל עמדה מקורית, בודק את כל ההגנות מפני מט מיידי ומשווה חיפוש רגיל מול Ponder.
