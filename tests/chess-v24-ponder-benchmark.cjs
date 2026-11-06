"use strict"; // מפעיל מצב קפדני כדי שכשלים במדידה לא יוסתרו.

/* משווה את הכנת Ponder ב-V23 וב-V24 באותן עמדות ובאותו תקציב זמן. */

const assert = require("node:assert/strict"); // מאמת שהחישוב נשאר חוקי ושנחסכו פעולות.
const fs = require("node:fs"); // קורא את שתי גרסאות המשחק.
const path = require("node:path"); // בונה נתיבי קבצים ניידים.
const vm = require("node:vm"); // מריץ כל Worker בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מודד זמן הכנה מדויק.

function loadGame(file, label) { // טוען מחלקות ממשחק HTML בלי לפתוח דפדפן.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ המשחק.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את JavaScript המוטמע.
    assert.ok(match, "לא נמצא קוד משחק בקובץ " + label); // עוצר אם הקובץ אינו שלם.
    const gameModule = { exports: {} }; // מכין ממשק ייצוא.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק סביבת JavaScript למנוע.
    new vm.Script(match[1], { filename: label + ".js" }); // בודק תחביר לפני טעינה.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 30000 }); // מריץ את הקוד ומייצא מחלקות.
    return gameModule.exports; // מחזיר את המחלקות של הגרסה.
} // מסיים טעינת משחק.

function parseFen(api, fen) { // בונה עמדה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד את ששת רכיבי FEN.
    const position = new api.ChessPosition(); // יוצר לוח בסיס.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // מכין מערך למשבצות השורה.
        for (const symbol of rank) { // עובר על סמלי השורה.
            if (/^[1-8]$/.test(symbol)) { // מספר מייצג רצף משבצות ריקות.
                for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מוסיף משבצות ריקות.
            } else row.push(symbol); // מוסיף כלי.
        } // מסיים פענוח שורה.
        assert.equal(row.length, 8, "שורת FEN אינה תקינה"); // דורש שמונה משבצות בשורה.
        return row; // מחזיר שורה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד דרך-הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש חישוב מחדש של hash.
    return position; // מחזיר עמדה עצמאית.
} // מסיים פענוח FEN.

async function runPonder(file, label, fen, budgetMs) { // מפעיל הכנה מקדימה ומודד פעולות פנימיות.
    const api = loadGame(file, label); // טוען את מחלקות הגרסה הנבדקת.
    const position = parseFen(api, fen); // יוצר את העמדה המשותפת לניסוי.
    const positionData = JSON.parse(JSON.stringify(position)); // מדמה את נתוני העמדה שמועברים לעובד בהודעת postMessage.
    const positionCounts = new Map([[position.positionKey(), 1]]); // מאתחל היסטוריית חזרות עם העמדה הנוכחית.
    const workerSource = new api.ChessGame(null).workerSource(); // מפיק את קוד ה-Worker העצמאי של אותה גרסה.
    const messages = []; // שומר הודעות Worker כדי לזהות הצלחה או שגיאה.
    const metrics = { clones: 0, moveLists: 0, rootRegenerations: 0, searches: 0, nodes: 0, searchMs: 0, branchResults: [] }; // אוסף פעולות שמייצגות הקצאות ועבודת מנוע.
    let finish; // ישמור את פעולת השלמת ההכנה.
    let fail; // ישמור פעולת כשל במקרה של שגיאת Worker.
    const finished = new Promise((resolve, reject) => { finish = resolve; fail = reject; }); // מאפשר להמתין לסיום אסינכרוני בלי לנחש משך קבוע.
    const self = { postMessage(message) { // מדמה את אובייקט self של Worker.
        messages.push(message); // שומר כל הודעה שהעובד שולח.
        if (message[0] === "DONE") finish(); // מסיים כשהעטיפה מאשרת שפונקציית Ponder הסתיימה.
        else if (message[1] === 2) fail(new Error(String(message[2]))); // הופך הודעת שגיאה לכשל בבדיקה.
    } }; // מסיים יצירת אובייקט Worker.

    const context = vm.createContext({ self, metrics, performance, setTimeout, clearTimeout, console, Promise, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Math, Date }); // בונה הקשר Worker עם מוני ביצועים.
    vm.runInContext(workerSource, context, { timeout: 30000 }); // טוען את הקוד שהמשחק היה מפעיל ב-Worker.
    vm.runInContext(`
        const originalClone = ChessPosition.prototype.clone; // שומר את שיטת ההעתקה המקורית.
        ChessPosition.prototype.clone = function (...args) { metrics.clones += 1; return originalClone.apply(this, args); }; // סופר כל העתקת לוח.
        const originalMoves = ChessPosition.prototype.generateAllLegalMoves; // שומר את מחולל המהלכים המקורי.
        ChessPosition.prototype.generateAllLegalMoves = function (...args) { metrics.moveLists += 1; return originalMoves.apply(this, args); }; // סופר יצירת רשימות מהלכים.
        const originalSearch = ChessSearchEngine.prototype.search; // שומר את מנוע החיפוש המקורי.
        ChessSearchEngine.prototype.search = function (...args) { // עוטף כל חיפוש בענף.
            const started = performance.now(); // מתחיל מדידת זמן חיפוש ענף.
            if (!args[2]) metrics.rootRegenerations += 1; // סופר אם החיפוש יצר מחדש את רשימת השורש במקום למחזר אותה.
            const result = originalSearch.apply(this, args); // מריץ את החיפוש המקורי ללא שינוי פרמטרים.
            metrics.searches += 1; // סופר ענפים שנכנסו לחיפוש.
            metrics.nodes += result[3] || 0; // מחבר את מספר המצבים שנבדקו.
            metrics.searchMs += performance.now() - started; // מחבר זמן מנוע נטו.
            metrics.branchResults.push({ depth: result[2], nodes: result[3], score: result[1], elapsedMs: result[4] }); // שומר תוצאה לכל ענף כדי לאתר הבדלים בין העמדות.
            return result; // מחזיר את התוצאה המקורית.
        }; // מסיים עטיפת מנוע חיפוש.
        const originalPrepare = preparePonder; // שומר את פונקציית ההכנה המקורית.
        preparePonder = async (...args) => { const work = originalPrepare(...args); await new Promise((resolve) => setTimeout(resolve, ${budgetMs})); ponderGeneration += 1; await work; self.postMessage(["DONE"]); }; // מסמן סיום לאחר שכל הענפים הסתיימו.
    `, context, { timeout: 30000 }); // מתקין מדידה בלי לשנות את קובץ המשחק.

    const startedAt = performance.now(); // מתחיל למדוד רק אחרי שהקוד נטען והמדדים מוכנים.
    self.onmessage({ data: ["ponder", 1, positionData, positionCounts, 64, budgetMs] }); // שולח פקודת הכנה כמו המשחק.
    await Promise.race([finished, new Promise((_, reject) => setTimeout(() => reject(new Error(label + " חרג מעשר שניות")), 10000))]); // ממתין להשלמה או לכשל.
    const elapsedMs = performance.now() - startedAt; // מודד את משך ההכנה הכולל.
    const cachedBranches = vm.runInContext("Array.from(ponderBranches.values()).filter((branch) => (branch.engine ? branch.engine.completedDepth : branch.completedDepth) > 0).length", context); // סופר ענפים עם עומק שהושלם וניתנים להמשך.
    const tableEntries = vm.runInContext("Array.from(ponderBranches.values()).reduce((sum, branch) => sum + (branch.engine ? branch.engine.table.size : branch.table ? branch.table.size : 0), 0)", context); // סופר את כל עמדות החיפוש ששמורות בפועל בכל הענפים.
    return { label, elapsedMs: Math.round(elapsedMs), cachedBranches, tableEntries, ...metrics, nodesPerSearchSecond: Math.round(metrics.nodes / Math.max(1, metrics.searchMs) * 1000), messages: messages.length }; // מחזיר מדדים להשוואה.
} // מסיים הרצת Ponder.

async function main() { // מריץ השוואה של שתי גרסאות בכמה עמדות.
    const files = { v23: path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V23-WITH-PONDER.html"), v24: path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-V24-WITH-PONDER.html") }; // מצביע לקובצי המקור להשוואה.
    const positions = [ // בוחר עמדת פתיחה ועמדת אמצע משחק.
        { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // לעמדה זו יש 20 מהלכים חוקיים.
        { name: "איטלקית", fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8" }, // עמדת אמצע משחק פתוחה עם יותר תגובות.
    ]; // מסיים רשימת עמדות.
    for (const position of positions) { // בודק כל עמדה בנפרד.
        const before = await runPonder(files.v23, "V23", position.fen, 450); // מודד הכנה מקדימה בגרסה הקודמת.
        const after = await runPonder(files.v24, "V24", position.fen, 450); // מודד אותה הכנה בגרסה החדשה ובאותו תקציב.
        assert.ok(before.searches > 0 && after.searches > 0, "אחת הגרסאות לא חיפשה ענפים ב-" + position.name); // מוודא ששתי הגרסאות ביצעו חישוב אמיתי.
        assert.equal(before.rootRegenerations, before.searches, "V23 לא יצרה מחדש רשימת שורש לכל ענף כצפוי"); // מאמת את מספר יצירות הרשימה הכפולות בגרסה הקודמת.
        assert.equal(after.clones, 0, "V24 עדיין מעתיקה לוחות בענפי Ponder"); // דורש שהגרסה החדשה לא תעתיק לוח לכל מהלך אדם.
        assert.equal(after.rootRegenerations, 0, "V24 עדיין מייצרת מחדש את רשימת השורש בכל חיפוש"); // דורש מחזור רשימת מהלכים מוכנה.
        assert.ok(after.cachedBranches > 0, "V24 לא שמרה ענפי Ponder שניתן למחזר"); // דורש שההכנה אכן תשמור תוצאות.
        assert.ok(after.tableEntries > 0, "V24 לא שמרה מצבי חיפוש בטבלת המצבים"); // דורש שנותרו מצבים אמיתיים לשימוש אחרי מהלך היריב.
        console.log("השוואת Ponder — " + position.name); // מציג את שם העמדה.
        console.log("V23 " + JSON.stringify(before)); // מדפיס מדדי גרסה קודמת.
        console.log("V24 " + JSON.stringify(after)); // מדפיס מדדי הגרסה החדשה.
        console.log("V23 יצרה מחדש " + before.rootRegenerations + " רשימות שורש והעתיקה " + before.clones + " לוחות; V24 חסכה את כל הפעולות האלה."); // מציג רק פעולות שנמדדו במישרין.
    } // מסיים השוואה לעמדה.
    console.log("השוואת Ponder הושלמה: אותו תקציב זמן, שתי עמדות, ומהלכי ענף נשמרו לשימוש."); // מאשר סיום ניסוי.
} // מסיים main.

main().catch((error) => { // מטפל בשגיאה שלא נתפסה בתוך אחת המדידות.
    console.error(error.stack || error.message); // מדפיס את פירוט הכשל.
    process.exitCode = 1; // מסמן את הבדיקה ככושלת.
}); // מפעיל את כל המדידות.
