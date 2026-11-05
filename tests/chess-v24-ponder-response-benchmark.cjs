"use strict"; // מפעיל מצב קפדני כדי שכשלים במבחן לא יוסתרו.

/* בודק אם Ponder משפר את התגובה למהלך האדם: מכינים ענף מראש ואז מודדים את החיפוש האמיתי אחריו. */

const assert = require("node:assert/strict"); // מאמת חוקיות ומהימנות של תוצאות החיפוש.
const fs = require("node:fs"); // קורא את קובצי שתי גרסאות המשחק.
const path = require("node:path"); // בונה נתיבים שאינם תלויים במערכת ההפעלה.
const vm = require("node:vm"); // מריץ כל Worker בסביבת JavaScript מבודדת.
const { performance } = require("node:perf_hooks"); // מודד את זמן ההכנה ואת זמן התגובה.

const ROOT = path.join(__dirname, ".."); // שומר את נתיב תיקיית הפרויקט.
const WITH_PONDER_FILE = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-V24-WITH-PONDER.html"); // מגדיר את קובץ הגרסה עם Ponder.

function loadGame(file, label) { // טוען את מחלקות המשחק בלי להפעיל ממשק דפדפן.
    const html = fs.readFileSync(file, "utf8"); // קורא את קובץ ה-HTML.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // שולף את קוד JavaScript המוטמע.
    assert.ok(match, "לא נמצא קוד JavaScript בקובץ " + label); // מוודא שקובץ המשחק שלם.
    const gameModule = { exports: {} }; // מכין ייצוא למחלקות המשחק.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק את ממשקי JavaScript שהמנוע צריך.
    vm.runInNewContext(match[1], sandbox, { filename: label + ".js", timeout: 30000 }); // מריץ את הקוד בהקשר מבודד.
    return gameModule.exports; // מחזיר את מחלקות המשחק.
} // מסיים טעינת משחק.

function parseFen(api, fen) { // בונה עמדה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד לוח, תור, הצרחות, יעד דרך הילוכו ומונים.
    const position = new api.ChessPosition(); // יוצר עמדה חדשה.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // מכין מערך למשבצות השורה.
        for (const symbol of rank) { // עובר על סמלי FEN.
            if (/^[1-8]$/.test(symbol)) { // ספרה מציינת משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף את המשבצות הריקות.
            } else row.push(symbol); // מוסיף את הכלי.
        } // מסיים פענוח השורה.
        assert.equal(row.length, 8, "שורת FEN אינה כוללת שמונה משבצות"); // מוודא שהשורה תקינה.
        return row; // מחזיר את השורה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע את הצד שבתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד הכאה דרך הילוכו.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מלכים.
    position._zobristValid = false; // מבקש לחשב מפתח עמדה מחדש.
    return position; // מחזיר עמדה מלאה.
} // מסיים פענוח FEN.

function uci(api, move) { // ממיר מהלך לסימון UCI קצר.
    return api.ChessPosition.squareName(move.from.row, move.from.col) + api.ChessPosition.squareName(move.to.row, move.to.col) + (move.promotion || ""); // מחבר מוצא, יעד והכתרה.
} // מסיים המרת מהלך.

function waitForSignal(promise, label, timeoutMs = 15000) { // ממתין לאירוע Worker או עוצר עם שגיאה ברורה.
    let timer; // שומר את מזהה שעון הזמן הקצוב.
    return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + " לא הסתיים בתוך " + timeoutMs + " מילישניות")), timeoutMs); })]).finally(() => clearTimeout(timer)); // מבטל את השעון כשהאירוע הושלם או נכשל.
} // מסיים המתנה מוגבלת.

async function runCase(label, info, ponderThinkMs, aiTimeMs, usePonder) { // משתמש באותו Worker ומדליק או מדלג על הכנת ענף כדי לבודד את תרומת Ponder.
    const api = loadGame(WITH_PONDER_FILE, label); // טוען את אותו קובץ משחק לשני מצבי הבדיקה.
    const root = parseFen(api, info.fen); // בונה את העמדה שבה האדם עומד לשחק.
    const humanMove = root.generateAllLegalMoves().find((move) => uci(api, move) === info.humanMove); // מאתר את המהלך האנושי שבחרנו לבדיקה.
    assert.ok(humanMove, "המהלך " + info.humanMove + " אינו חוקי בעמדה " + info.name); // מוודא שהעמדה והמהלך תואמים.
    const child = new api.ChessPosition(root); // יוצר עותק של העמדה כדי לדמות את המהלך האנושי.
    child.makeMove(humanMove); // מבצע את מהלך האדם לפני שמודדים את תגובת המחשב.
    const childKey = child.positionKey(); // מחשב מפתח חזרה לעמדה שאחרי מהלך האדם.
    const rootCounts = new Map([[root.positionKey(), 1]]); // מדמה היסטוריית חזרות עם העמדה הנוכחית.
    const childCounts = new Map(rootCounts); // מעתיק את היסטוריית החזרות לפני החיפוש הבא.
    childCounts.set(childKey, (childCounts.get(childKey) || 0) + 1); // מוסיף את העמדה החדשה להיסטוריה.
    const rootData = JSON.parse(JSON.stringify(root)); // מדמה את הנתונים שנשלחים לעובד לפני תור האדם.
    const childData = JSON.parse(JSON.stringify(child)); // מדמה את נתוני העמדה שנשלחים לעובד אחרי מהלך האדם.
    const workerSource = new api.ChessGame(null).workerSource(); // יוצר את קוד ה-Worker שבו המשחק משתמש בפועל.
    const messages = []; // שומר הודעות Worker לצורך חילוץ התוצאה.
    let finishPonder; // ישמור את פונקציית ההשלמה של הכנת הענפים.
    let failPonder; // ישמור את פונקציית הכשל של הכנת הענפים.
    const ponderDone = new Promise((resolve, reject) => { finishPonder = resolve; failPonder = reject; }); // יוצר המתנה לסיום ההכנה המקדימה.
    const self = { postMessage(message) { // מדמה את ערוץ התקשורת של Worker.
        messages.push(message); // שומר כל הודעה כדי לבדוק את התוצאה.
        if (message[0] === "PONDER_DONE") finishPonder(); // מסמן שהכנת כל הענפים הסתיימה.
        else if (message[1] === 2) failPonder(new Error(String(message[2]))); // מעביר שגיאת Worker לניסוי.
    } }; // מסיים יצירת אובייקט Worker.
    const context = vm.createContext({ self, performance, setTimeout, clearTimeout, console, Promise, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Math, Date }); // יוצר סביבת Worker מבודדת.
    vm.runInContext(workerSource, context, { filename: label + "-worker.js", timeout: 30000 }); // טוען את קוד ה-Worker.
    let preparationMs = 0; // ישמור את משך ההכנה, המתרחשת בזמן תור האדם.
    if (usePonder) { // מפעיל הכנה מקדימה רק במצב הניסוי עם Ponder.
        vm.runInContext("const originalPrepareForBenchmark = preparePonder; preparePonder = async (...args) => { const work = originalPrepareForBenchmark(...args); await new Promise((resolve) => setTimeout(resolve, " + ponderThinkMs + ")); ponderGeneration += 1; await work; self.postMessage(['PONDER_DONE']); };", context, { timeout: 5000 }); // מוסיף סימון סיום בלי לשנות את חישוב הענפים.
        const startedPrepare = performance.now(); // מתחיל מדידת זמן ההכנה בנפרד מזמן תגובת המחשב.
        self.onmessage({ data: ["ponder", 1, rootData, rootCounts, 64] }); // שולח ל-Worker הכנה לכל מהלך חוקי של האדם.
        await waitForSignal(ponderDone, "הכנת Ponder"); // ממתין עד שהענפים נשמרו או התקבלה שגיאה.
        preparationMs = performance.now() - startedPrepare; // מודד כמה זמן נמשכה ההכנה ברקע.
    } // מסיים הכנה מקדימה; בגרסה בלי Ponder לא מבוצעת עבודה זו.
    const beforeSearchMessages = messages.length; // שומר את מספר ההודעות לפני חיפוש התגובה.
    const startedSearch = performance.now(); // מתחיל למדוד את הזמן מרגע שהאדם מסיים את המהלך.
    self.onmessage({ data: ["search", 2, childData, childCounts, 64, aiTimeMs] }); // מבקש מהמנוע לבחור תגובה למהלך האדם בתקציב זהה.
    const responseWallMs = performance.now() - startedSearch; // מודד זמן בפועל עד שה-Worker מחזיר את תגובת המחשב.
    const response = messages.slice(beforeSearchMessages).find((message) => message[1] === 1); // שולף את הודעת התוצאה הסופית ולא עדכוני התקדמות.
    assert.ok(response, "לא התקבלה תגובת מחשב ב-" + info.name + " (" + label + ")"); // דורש תוצאה אמיתית.
    const legalReply = child.generateAllLegalMoves().some((move) => api.ChessSearchEngine.moveKey(move) === api.ChessSearchEngine.moveKey(response[2])); // מוודא שהמהלך שהוחזר חוקי בעמדה שאחרי מהלך האדם.
    assert.ok(legalReply, "התקבל מהלך לא חוקי ב-" + info.name + " (" + label + ")"); // עוצר אם חיפוש מקדים פגע בחוקיות.
    return { label, preparationMs: Number(preparationMs.toFixed(1)), responseWallMs: Number(responseWallMs.toFixed(1)), engineMs: response[6], move: uci(api, response[2]), score: response[3], depth: response[4], nodes: response[5], ponderUsed: Boolean(response[7]), preparedDepth: response[8] || 0 }; // מחזיר זמן הכנה, זמן תגובה, עומק ומידע על שימוש במטמון.
} // מסיים הרצת תרחיש.

function median(values) { // מחשב חציון כדי להפחית השפעת מדידה חריגה.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של המדידות.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חישוב חציון.

async function main() { // מריץ את שתי הגרסאות באותם תרחישים ותקציבי זמן.
    const cases = [ // בוחר מהלך פתיחה שקט ומהלך הכאה בעמדה צפופה.
        { name: "פתיחה — e2e4", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", humanMove: "e2e4" }, // בודק מהלך אנושי נפוץ בפתיחה.
        { name: "מרכז סגור — d4c5", fen: "r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 9", humanMove: "d4c5" }, // בודק הכאה שמקבלת עדיפות בהכנה המקדימה.
    ]; // מסיים רשימת תרחישים.
    const ponderThinkTimes = [1000, 3000]; // בודק הכנה של שנייה ושלוש שניות בנפרד מזמן התגובה של המחשב.
    const aiTimeMs = 1000; // שומר תקציב תגובה זהה של שנייה אחת בכל ההשוואות.
    const repeats = 3; // חוזר שלוש פעמים כדי לחשב חציון ולא להסתמך על הרצה אחת.
    for (const info of cases) { // עובר על כל תרחיש.
        for (const ponderThinkMs of ponderThinkTimes) { // משנה רק את משך החשיבה המקדימה בזמן שהאדם חושב.
            const withPonder = []; // אוסף תוצאות עם Ponder.
            const withoutPonder = []; // אוסף תוצאות בלי Ponder.
            for (let round = 0; round < repeats; round += 1) { // מריץ שלוש חזרות.
                const order = round % 2 === 0 ? ["ponder", "plain"] : ["plain", "ponder"]; // מחליף סדר כדי לצמצם הטיית חימום.
                for (const variant of order) { // מריץ את אחת הגרסאות.
                    const result = variant === "ponder" ? await runCase("עם Ponder", info, ponderThinkMs, aiTimeMs, true) : await runCase("בלי Ponder", info, ponderThinkMs, aiTimeMs, false); // מריץ את אותו מנוע ואותו Worker עם הכנה או בלעדיה.
                    (variant === "ponder" ? withPonder : withoutPonder).push(result); // שומר את תוצאת החזרה.
                } // מסיים את שתי הגרסאות בסבב.
            } // מסיים את שלוש החזרות.
            const ponderMedianMs = median(withPonder.map((result) => result.responseWallMs)); // מחשב חציון זמן תגובה אחרי מהלך האדם עם Ponder.
            const plainMedianMs = median(withoutPonder.map((result) => result.responseWallMs)); // מחשב חציון זמן תגובה בלי Ponder.
            const ponderDepth = median(withPonder.map((result) => result.depth)); // מחשב עומק טיפוסי עם Ponder.
            const plainDepth = median(withoutPonder.map((result) => result.depth)); // מחשב עומק טיפוסי בלי Ponder.
            const ponderCached = withPonder.filter((result) => result.ponderUsed).length; // סופר כמה הכנות אכן שימשו לתשובה.
            console.log("Ponder comparison — " + info.name + " — opponent thinks " + ponderThinkMs + "ms; AI budget " + aiTimeMs + "ms"); // מציג את התרחיש והתקציב.
            console.log(JSON.stringify({ variant: "עם Ponder", medianResponseMs: Number(ponderMedianMs.toFixed(1)), medianDepth: ponderDepth, cachedResponses: ponderCached + "/" + repeats, samples: withPonder })); // מדווח זמן תגובה ועומק אחרי הכנה.
            console.log(JSON.stringify({ variant: "בלי Ponder", medianResponseMs: Number(plainMedianMs.toFixed(1)), medianDepth: plainDepth, cachedResponses: "0/" + repeats, samples: withoutPonder })); // מדווח נקודת ייחוס ללא הכנה.
            console.log(JSON.stringify({ responseTimeSavedPercent: Number(((plainMedianMs - ponderMedianMs) / plainMedianMs * 100).toFixed(2)), depthDifference: ponderDepth - plainDepth, preparationMedianMs: Number(median(withPonder.map((result) => result.preparationMs)).toFixed(1)) })); // מחשב חיסכון בזמן תגובה, הפרש עומק ועלות ההכנה.
        } // מסיים תקציבי זמן.
    } // מסיים את כל התרחישים.
    console.log("Ponder response benchmark completed: same positions and moves, separate opponent think windows, fixed AI response budget, three alternating repetitions."); // מאשר שהשוואת התגובה הושלמה.
} // מסיים main.

main().catch((error) => { // מטפל בכשל שלא נתפס קודם.
    console.error(error.stack || error.message); // מציג את הודעת השגיאה ואת המחסנית.
    process.exitCode = 1; // מסמן את המבחן ככושל.
}); // מפעיל את כל התרחישים.
