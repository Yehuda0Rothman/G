"use strict"; // מפעיל מצב קפדני כדי שטעויות בניסוי לא יוסתרו.
const assert = require("node:assert/strict"); // מאמת חוקיות ותוצאות.
const fs = require("node:fs"); // קורא קבצים.
const path = require("node:path"); // בונה נתיבים.
const vm = require("node:vm"); // טוען את מחלקות המשחק.
const { Worker } = require("node:worker_threads"); // מפריד את המנועים כדי ש-Ponder יפעל במקביל.
const { performance } = require("node:perf_hooks"); // מודד זמני חיפוש ומשחק.

const V24_FILE = process.env.CHESS_V24_FILE; // נתיב לגרסת V24 היציבה שה-workflow יוריד.
const V25_FILE = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V25-WITH-PONDER.html"); // נתיב לקובץ V25.
const MOVE_TIME_MS = 1000; // מקצה לכל מהלך שנייה אחת לשתי הגרסאות.
const MAX_DEPTH = 64; // משתמש באותו גבול עומק טכני.
const MAX_GAME_PLIES = 240; // מאפשר עד 120 מהלכים מלאים לפני תיקו טכני של הניסוי.
const SEARCH_TIMEOUT_MS = MOVE_TIME_MS + 10000; // נותן מרווח סביר לסגירת חיפוש.

function loadGame(file, label) { // טוען את קוד המשחק בלי לפתוח ממשק גרפי.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ המשחק.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את JavaScript המוטמע.
    assert.ok(match, "לא נמצא JavaScript בקובץ " + label); // עוצר אם הקובץ פגום.
    const gameModule = { exports: {} }; // מכין ייצוא מחלקות.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק טיפוסים וממשקים לקוד.
    new vm.Script(match[1], { filename: label + ".js" }); // בודק תחביר.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 30000 }); // מריץ את הקוד בסביבה מבודדת.
    assert.ok(gameModule.exports.ChessGame && gameModule.exports.ChessPosition, "מחלקות " + label + " לא יוצאו"); // מוודא טעינה תקינה.
    return gameModule.exports; // מחזיר את ממשק הגרסה.
} // מסיים טעינת משחק.

const api24 = loadGame(V24_FILE, "V24"); // טוען את V24 היציבה.
const api25 = loadGame(V25_FILE, "V25"); // טוען את V25.
const rulesApi = api25; // משתמש במחלקת חוקים אחת לניהול לוח משותף.

const workerBootstrap = [ // יוצר קוד ריצה מבודד לכל מנוע.
    '"use strict";',
    'const { parentPort, workerData } = require("node:worker_threads");',
    'const vm = require("node:vm");',
    'const { performance } = require("node:perf_hooks");',
    'const self = { postMessage(message) { parentPort.postMessage(message); } };',
    'const sandbox = { self, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise };',
    'const context = vm.createContext(sandbox);',
    'vm.runInContext(workerData.source, context, { filename: workerData.label + ".worker.js", timeout: 30000 });',
    'parentPort.postMessage({ ready: true });',
    'parentPort.on("message", (command) => {',
    '    try {',
    '        if (command.kind === "ponder") {',
    '            const data = workerData.label === "V24" ? ["ponder", command.id, command.position, command.counts, command.maxDepth, command.budgetMs] : ["ponder", command.id, command.position, command.counts, command.maxDepth];',
    '            context.self.onmessage({ data });',
    '        } else if (command.kind === "search") {',
    '            context.self.onmessage({ data: ["search", command.id, command.position, command.counts, command.maxDepth, command.timeMs] });',
    '        }',
    '    } catch (error) { parentPort.postMessage([command.id, 2, String(error && error.stack || error)]); }',
    '});',
].join("\n"); // מסיים את קוד ההפעלה של Worker.

function createAgent(api, label) { // יוצר נגן ממוחשב עם Worker עצמאי.
    const source = new api.ChessGame(null).workerSource(); // מפיק את אותו קוד Worker שמשמש במשחק.
    const worker = new Worker(workerBootstrap, { eval: true, workerData: { source, label } }); // מפעיל את המנוע ב-thread נפרד.
    const pending = new Map(); // שומר חיפושים שממתינים לתשובה.
    const errors = []; // שומר שגיאות Ponder.
    let id = 1; // מאתחל מזהי בקשות.
    let readyResolve; // ישמור פעולת השלמת אתחול.
    let readyReject; // ישמור פעולת כשל אתחול.
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; }); // מאפשר להמתין לטעינת המנוע.
    worker.on("message", (message) => { // מקבל הודעות מהמנוע.
        if (message && message.ready) { readyResolve(); return; } // מסמן שה-Worker מוכן.
        if (!Array.isArray(message)) return; // מתעלם מהודעות שאינן תוצאות מנוע.
        const entry = pending.get(message[0]); // מאתר את הבקשה המתאימה.
        if (!entry) { if (message[1] === 2) errors.push(message[2]); return; } // מתעד שגיאה שאינה שייכת לחיפוש.
        if (message[1] === 1) { clearTimeout(entry.timer); pending.delete(message[0]); entry.resolve(message); } // מחזיר תוצאת חיפוש.
        else if (message[1] === 2) { clearTimeout(entry.timer); pending.delete(message[0]); entry.reject(new Error(String(message[2]))); } // מחזיר שגיאת חיפוש.
    }); // מסיים האזנה להודעות.
    worker.on("error", (error) => { // מטפל בכשל Worker.
        readyReject(error); // מסמן כשל באתחול אם טרם הסתיים.
        for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(error); } // נכשל בכל החיפושים הממתינים.
        pending.clear(); // מנקה את רשימת החיפושים.
    }); // מסיים טיפול בכשל.

    return {
        label, // שומר את שם הגרסה.
        errors, // חושף שגיאות Ponder.
        waitReady: () => ready, // מאפשר להמתין לטעינה מלאה.
        ponder(position, counts) { // מתחיל הכנה בזמן שהיריב חושב.
            worker.postMessage({ kind: "ponder", id: id++, position, counts, maxDepth: MAX_DEPTH, budgetMs: MOVE_TIME_MS }); // שולח פקודת Ponder בפורמט המתאים לגרסה.
        }, // מסיים שליחת Ponder.
        async search(position, counts) { // מבקש מהלך אמיתי בתקציב קבוע.
            const requestId = id++; // מקצה מזהה לבקשה.
            const result = new Promise((resolve, reject) => { // יוצר הבטחת תוצאה.
                const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(label + " חרג מתקציב החיפוש")); }, SEARCH_TIMEOUT_MS); // מונע המתנה אינסופית.
                pending.set(requestId, { resolve, reject, timer }); // שומר פעולות השלמה.
            }); // מסיים יצירת הבטחה.
            worker.postMessage({ kind: "search", id: requestId, position, counts, maxDepth: MAX_DEPTH, timeMs: MOVE_TIME_MS }); // שולח את בקשת החיפוש.
            return result; // מחזיר את התוצאה.
        }, // מסיים חיפוש.
        close: () => worker.terminate(), // סוגר Worker בתום משחק.
    }; // מחזיר את הנגן.
} // מסיים יצירת נגן.

function squareName(square) { // ממיר משבצת למחרוזת שחמט.
    return "abcdefgh"[square.col] + String(8 - square.row); // מחזיר אות טור ומספר שורה.
} // מסיים המרה.
function moveUci(move) { // ממיר מהלך לתבנית UCI.
    return squareName(move.from) + squareName(move.to) + (move.promotion || ""); // מחבר מוצא, יעד והכתרה.
} // מסיים יצירת UCI.

function findMove(position, uci) { // מאתר מהלך חוקי לפי UCI.
    const from = { row: 8 - Number(uci[1]), col: "abcdefgh".indexOf(uci[0]) }; // מפענח משבצת מוצא.
    const to = { row: 8 - Number(uci[3]), col: "abcdefgh".indexOf(uci[2]) }; // מפענח משבצת יעד.
    const promotion = uci.length > 4 ? uci[4] : null; // מפענח הכתרה.
    return position.generateAllLegalMoves().find((move) => move.from.row === from.row && move.from.col === from.col && move.to.row === to.row && move.to.col === to.col && (move.promotion || null) === promotion); // מחזיר מהלך חוקי תואם.
} // מסיים איתור מהלך.

const OPENINGS = [ // מגוון פתיחות שממנו מתחילים כל זוג משחקים.
    { name: "הפתיחה הרגילה", moves: [] }, // העמדה ההתחלתית.
    { name: "פתיחה איטלקית", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"] }, // עמדה איטלקית.
    { name: "גמביט המלכה", moves: ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6"] }, // מבנה מרכזי.
    { name: "הגנה סיציליאנית", moves: ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4"] }, // משחק א-סימטרי.
    { name: "הגנה צרפתית", moves: ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3", "f8b4"] }, // מרכז סגור.
    { name: "פתיחה אנגלית", moves: ["c2c4", "e7e5", "b1c3", "g8f6", "g2g3", "d7d5"] }, // מבנה צדדי.
]; // מסיים רשימת פתיחות.

function buildOpening(opening) { // בונה לוח פתיחה והיסטוריית חזרות.
    const position = new rulesApi.ChessPosition(); // יוצר לוח התחלתי.
    const counts = new Map([[position.positionKey(), 1]]); // רושם את העמדה הראשונה.
    for (const uci of opening.moves) { // עובר על רצף הפתיחה.
        const move = findMove(position, uci); // מאתר את המהלך.
        assert.ok(move, "מהלך פתיחה לא חוקי: " + uci); // מוודא שהפתיחה תקינה.
        position.applyMove(move); // מבצע את המהלך.
        const key = position.positionKey(); // מזהה את העמדה החדשה.
        counts.set(key, (counts.get(key) || 0) + 1); // מעדכן היסטוריית חזרות.
    } // מסיים הכנת פתיחה.
    assert.equal(position.turn, "w", "הפתיחה חייבת להשאיר את הלבן בתור"); // מוודא תנאי זהה להחלפת צבעים.
    return { position, counts }; // מחזיר עמדה והיסטוריה.
} // מסיים בניית פתיחה.

function snapshot(position) { // יוצר נתונים להעברה ל-Worker.
    return JSON.parse(JSON.stringify(position)); // יוצר עותק שאינו חולק הפניות עם המשחק.
} // מסיים יצירת עותק.

function terminalResult(position, counts, plies) { // בודק תנאי סיום משחק.
    const legal = position.generateAllLegalMoves(); // מחשב מהלכים חוקיים.
    if (!legal.length) return position.isInCheck(position.turn) ? { winner: position.turn === "w" ? "b" : "w", reason: "מט" } : { winner: null, reason: "פט" }; // קובע מט או פט.
    if ((counts.get(position.positionKey()) || 0) >= 3) return { winner: null, reason: "חזרה משולשת" }; // קובע תיקו מחזרה.
    if (position.halfmoveClock >= 100) return { winner: null, reason: "כלל 50 המהלכים" }; // קובע תיקו לפי מונה חצאי מהלכים.
    const remaining = position.board.flat().filter((piece) => piece && piece.toLowerCase() !== "k"); // סופר כלים שאינם מלכים.
    if (remaining.length === 0 || (remaining.length === 1 && "bn".includes(remaining[0].toLowerCase()))) return { winner: null, reason: "חוסר חומר" }; // מזהה מצבי חומר בסיסיים.
    if (plies >= MAX_GAME_PLIES) return { winner: null, reason: "הגבלת אורך משחק" }; // מונע משחק שאורך מעבר לתקרת הניסוי.
    return null; // המשחק ממשיך.
} // מסיים בדיקת סיום.

function freshStats() { // מאתחל מדדים לגרסה.
    return { moves: 0, ponderHits: 0, preparedDepthSum: 0, depthSum: 0, nodesSum: 0, searchMsSum: 0, wins: 0, losses: 0, draws: 0 }; // כולל איכות משחק וניצול Ponder.
} // מסיים אתחול סטטיסטיקה.

async function playGame(opening, whiteVersion, blackVersion, gameNumber, totals) { // מריץ משחק כששתי הגרסאות מתחרות.
    const { position, counts } = buildOpening(opening); // מכין אותה עמדה לכל זוג משחקים.
    const versions = { w: whiteVersion, b: blackVersion }; // משייך גרסה לצבע.
    const apis = { V24: api24, V25: api25 }; // משייך מחלקות לגרסאות.
    const agents = { w: createAgent(apis[whiteVersion], whiteVersion), b: createAgent(apis[blackVersion], blackVersion) }; // יוצר שני מנועים עצמאיים.
    await Promise.all([agents.w.waitReady(), agents.b.waitReady()]); // ממתין ששני המנועים יהיו מוכנים.
    const history = []; // מתעד מהלכים לצורך ביקורת.
    const start = performance.now(); // מתחיל מדידת משך המשחק.
    let plies = 0; // מאתחל מונה חצאי מהלכים.
    let end = null; // ישמור סיבת סיום.
    try { // מבטיח סגירת Workers במקרה של שגיאה.
        while (!end) { // ממשיך עד שתנאי סיום מתקיים.
            const side = position.turn; // מזהה את הצד שצריך לבצע מהלך.
            const waitingSide = side === "w" ? "b" : "w"; // מזהה את הצד שיכול לנתח מראש.
            agents[waitingSide].ponder(snapshot(position), new Map(counts)); // מפעיל Ponder ב-thread מקביל בזמן שהיריב חושב.
            const started = performance.now(); // מתחיל מדידת תגובת המהלך.
            const response = await agents[side].search(snapshot(position), new Map(counts)); // מבקש מהלך בזמן קבוע.
            const elapsed = performance.now() - started; // מודד את זמן החיפוש בפועל.
            const move = response[2]; // שולף את המהלך שנבחר.
            const version = versions[side]; // מזהה את גרסת המנוע.
            const stat = totals[version]; // שולף את המדדים של הגרסה.
            stat.moves += 1; // סופר מהלך אמיתי.
            stat.depthSum += Number(response[4]) || 0; // צובר עומק שהושלם.
            stat.nodesSum += Number(response[5]) || 0; // צובר צמתים שנבדקו.
            stat.searchMsSum += elapsed; // צובר זמן תגובה.
            if (response[7]) stat.ponderHits += 1; // סופר שימוש אמיתי במטמון Ponder.
            stat.preparedDepthSum += Number(response[8]) || 0; // צובר עומק שהוכן מראש.
            assert.ok(move, version + " לא החזיר מהלך בעמדה פעילה"); // עוצר אם המנוע נכשל.
            const uci = moveUci(move); // ממיר את המהלך ל-UCI.
            const legal = findMove(position, uci); // מאמת אותו מול מהלכים חוקיים.
            assert.ok(legal, version + " החזיר מהלך לא חוקי: " + uci); // דורש חוקיות מלאה.
            position.applyMove(legal); // מעדכן את הלוח המשותף.
            plies += 1; // מקדם חצי מהלך.
            const key = position.positionKey(); // מזהה את הלוח החדש.
            counts.set(key, (counts.get(key) || 0) + 1); // מעדכן היסטוריית חזרות.
            history.push((side === "w" ? "לבן " : "שחור ") + version + " " + uci + " עומק=" + response[4] + " Ponder=" + Boolean(response[7])); // מתעד בחירה ונתוני חיפוש.
            end = terminalResult(position, counts, plies); // בודק אם המשחק הסתיים.
        } // מסיים לולאת משחק.
    } finally { // סוגר את משאבי המשחק.
        await Promise.all([agents.w.close(), agents.b.close()]); // מסיים את שני ה-Workers.
    } // מסיים ניקוי.
    const durationMs = Math.round(performance.now() - start); // מחשב משך משחק.
    const winnerVersion = end.winner ? versions[end.winner] : null; // מתרגם צבע מנצח לגרסה.
    if (winnerVersion) { totals[winnerVersion].wins += 1; totals[winnerVersion === "V25" ? "V24" : "V25"].losses += 1; } // מעדכן ניצחון והפסד.
    else { totals.V25.draws += 1; totals.V24.draws += 1; } // מעדכן תיקו.
    const result = { game: gameNumber, opening: opening.name, white: whiteVersion, black: blackVersion, winner: winnerVersion || "תיקו", reason: end.reason, plies, durationMs, history }; // בונה תיעוד משחק מלא.
    console.log("משחק " + gameNumber + ": " + opening.name + " | לבן " + whiteVersion + " | שחור " + blackVersion + " | " + result.winner + " | " + end.reason + " | " + plies + " חצאי מהלכים | " + durationMs + "ms"); // מציג תוצאה.
    return result; // מחזיר תיעוד משחק.
} // מסיים משחק.

async function main() { // מפעיל משחקים עם החלפת צבעים.
    assert.ok(V24_FILE && fs.existsSync(V24_FILE), "קובץ V24 לא נמצא ב-CHESS_V24_FILE"); // מוודא שנקודת הייחוס קיימת.
    assert.ok(fs.existsSync(V25_FILE), "קובץ V25 לא נמצא"); // מוודא שקובץ המטרה קיים.
    const totals = { V24: freshStats(), V25: freshStats() }; // מאתחל מדדים לשתי הגרסאות.
    const games = []; // ישמור את תוצאות הטורניר.
    let gameNumber = 0; // מאתחל מספר משחק.
    for (const opening of OPENINGS) { // עובר על שש פתיחות.
        gameNumber += 1; // מקדם מספר משחק.
        games.push(await playGame(opening, "V25", "V24", gameNumber, totals)); // V25 משחקת בלבן.
        gameNumber += 1; // מקדם מספר משחק נוסף.
        games.push(await playGame(opening, "V24", "V25", gameNumber, totals)); // מחליפים צבעים באותה פתיחה.
    } // מסיים את כל הזוגות.
    assert.ok(totals.V24.moves && totals.V25.moves, "לא נאספו מהלכים משתי הגרסאות"); // מוודא ששתי הגרסאות שיחקו.
    assert.ok(totals.V24.ponderHits && totals.V25.ponderHits, "Ponder לא הופעל בפועל בשתי הגרסאות"); // מוודא שהמבחן כולל שימוש ב-Ponder.
    const summary = { games: games.length, moveTimeMs: MOVE_TIME_MS, openings: OPENINGS.map((item) => item.name), totals: {} }; // מכין סיכום השוואה.
    for (const version of ["V24", "V25"]) { // מחשב מדדים מסכמים.
        const stat = totals[version]; // שולף סטטיסטיקה.
        summary.totals[version] = { ...stat, points: stat.wins + stat.draws / 2, scorePercent: Math.round((stat.wins + stat.draws / 2) / games.length * 1000) / 10, avgDepth: Math.round(stat.depthSum / stat.moves * 100) / 100, avgNodes: Math.round(stat.nodesSum / stat.moves), avgSearchMs: Math.round(stat.searchMsSum / stat.moves), ponderHitPercent: Math.round(stat.ponderHits / stat.moves * 1000) / 10, avgPreparedDepth: Math.round(stat.preparedDepthSum / Math.max(1, stat.ponderHits) * 100) / 100 }; // מחשב נקודות, עומק, צמתים וזמן.
    } // מסיים חישוב סיכום.
    console.log("תוצאות ראש בראש V24 מול V25:"); // מציג כותרת.
    console.log(JSON.stringify(summary, null, 2)); // מדפיס תוצאות מלאות.
    fs.writeFileSync(path.join(__dirname, "chess-v24-v25-head-to-head-results.json"), JSON.stringify({ summary, games }, null, 2)); // שומר תוצאות מלאות להורדה כ-artifact.
    console.log("הטורניר הסתיים: 12 משחקים, שש פתיחות, החלפת צבעים בכל פתיחה."); // מאשר השלמת הניסוי.
} // מסיים את main.

main().catch((error) => { // מטפל בשגיאה שלא נתפסה.
    console.error(error.stack || error.message); // מציג את השגיאה.
    process.exitCode = 1; // מסמן את הניסוי ככושל.
}); // מפעיל טורניר.
