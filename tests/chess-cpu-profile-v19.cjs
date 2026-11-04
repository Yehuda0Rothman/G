"use strict"; // מפעיל מצב קפדני כדי לזהות שגיאות בסקריפט המדידה.

/* אוסף פרופיל CPU אמיתי של מנוע v19 כדי לזהות פונקציות שצורכות את רוב זמן החיפוש. */

const fs = require("node:fs"); // קורא את קובץ המשחק מהמאגר.
const path = require("node:path"); // בונה נתיב קובץ בצורה תואמת למערכת ההפעלה.
const vm = require("node:vm"); // טוען את המנוע בסביבת JavaScript מבודדת.
const inspector = require("node:inspector"); // מפעיל את פרופיילר ה-CPU המובנה של V8.
const { performance } = require("node:perf_hooks"); // מספק שעון למדידת משך העבודה.

const GAME_FILE = path.join(__dirname, "..", "dist", "AI-STANDALONE-CHESS-LEARNING-v19.html"); // מפנה לקובץ v19 שאותו ננתח.
const SEARCH_DEPTH = 3; // שומר על עומק חיפוש קבוע כדי למדוד עומס דומה לבדיקות הביצועים הקודמות.
const WARMUPS = 2; // מבצע שתי הרצות חימום לפני איסוף הפרופיל.
const RUNS_PER_POSITION = 12; // מריץ 12 חיפושים בכל עמדה כדי לצבור מספיק דגימות CPU.

function loadApi() { // טוען את מחלקות המשחק מתוך קובץ ה-HTML העצמאי.
    const html = fs.readFileSync(GAME_FILE, "utf8"); // קורא את קובץ המשחק כטקסט UTF-8.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // מאתר את קוד JavaScript שמוטמע במסמך.
    if (!match) throw new Error("לא נמצא קוד JavaScript בתוך קובץ v19"); // עוצר אם לא אותר סקריפט.
    const gameModule = { exports: {} }; // יוצר מנגנון ייצוא למחלקות המשחק.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מספק סביבת JavaScript עצמאית לקוד המשחק.
    new vm.Script(match[1], { filename: "AI-STANDALONE-CHESS-v19.js" }); // בודק תחביר לפני ההרצה.
    vm.runInNewContext(match[1], sandbox, { filename: "AI-STANDALONE-CHESS-v19.js", timeout: 30000 }); // טוען את מנוע המשחק בסביבה המבודדת.
    return gameModule.exports; // מחזיר גישה למחלקות המשחק.
} // מסיים טעינת המשחק.

function parseFen(api, fen) { // טוען עמדה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד בין ששת חלקי מחרוזת FEN.
    const position = new api.ChessPosition(); // יוצר עמדה חדשה.
    position.board = parts[0].split("/").map((rank) => { // מפענח את שמונה שורות הלוח.
        const row = []; // יוצר מערך חדש לשורה.
        for (const symbol of rank) { // עובר על תווי השורה.
            if (/^[1-8]$/.test(symbol)) { // מזהה מספר משבצות ריקות.
                for (let index = 0; index < Number(symbol); index += 1) row.push(null); // מוסיף את המשבצות הריקות.
            } else { // מטפל באות שמייצגת כלי.
                row.push(symbol); // מוסיף את הכלי ללוח.
            } // מסיים פענוח תו.
        } // מסיים פענוח שורה.
        if (row.length !== 8) throw new Error("שורת FEN אינה מכילה שמונה משבצות"); // מוודא שמונה משבצות בכל שורה.
        return row; // מחזיר את השורה שפוענחה.
    }); // מסיים פענוח הלוח.
    position.turn = parts[1]; // קובע מי בתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // ממיר יעד הכאה דרך הילוכו למיקום בלוח.
    position.halfmoveClock = Number(parts[4]); // קובע מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // קובע מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מאפס מטמון מיקומי מלכים.
    position._zobristValid = false; // מבקש לחשב מפתח עמדה לפי הלוח החדש.
    return position; // מחזיר עמדה מוכנה לחיפוש.
} // מסיים פענוח FEN.

function runSearch(api, fen) { // מריץ חיפוש אחד בעומק קבוע.
    const position = parseFen(api, fen); // טוען עמדה חדשה כדי שכל חיפוש יתחיל מאותו מצב.
    const engine = new api.ChessSearchEngine(SEARCH_DEPTH); // יוצר מנוע בעומק קבוע.
    const result = engine.search(position); // מריץ את החיפוש.
    return { move: result[0] ? api.ChessSearchEngine.moveKey(result[0]) : null, score: result[1], depth: result[2], nodes: result[3] }; // מחזיר נתוני תוצאה כדי לוודא שהריצה בוצעה.
} // מסיים הרצת חיפוש.

function post(session, method, params = {}) { // עוטף הודעות Inspector ב-Promise כדי להמתין לתוצאתן.
    return new Promise((resolve, reject) => { // יוצר הבטחה לתשובת פרופיילר.
        session.post(method, params, (error, result) => { // שולח בקשה לפרוטוקול V8 Inspector.
            if (error) reject(error); // דוחה את ההבטחה אם הפרופיילר החזיר שגיאה.
            else resolve(result); // מחזיר את תוצאת הפרופיילר.
        }); // מסיים שליחת בקשה.
    }); // מסיים יצירת הבטחה.
} // מסיים עטיפת פקודות Inspector.

async function main() { // מריץ חימום, אוסף פרופיל ומסכם את זמני הפונקציות.
    const api = loadApi(); // טוען פעם אחת את v19.
    const positions = [ // מגדיר עמדות מגוונות כדי להימנע מפרופיל שמייצג רק סוג לוח אחד.
        { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" }, // עמדת פתיחה רגילה.
        { name: "Kiwipete", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1" }, // עמדה צפופה עם הצרחות.
        { name: "סיום חיילים", fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1" }, // עמדה דלילה בסיום.
        { name: "אמצע משחק", fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10" }, // עמדה צפופה עם כלים פעילים.
    ]; // מסיים רשימת עמדות.
    for (let warmup = 0; warmup < WARMUPS; warmup += 1) { // מריץ חימום לפני הפרופיל.
        for (const position of positions) runSearch(api, position.fen); // מחמם כל עמדה פעם אחת בכל סבב.
    } // מסיים שלב חימום.
    const session = new inspector.Session(); // יוצר חיבור מקומי לפרופיילר.
    session.connect(); // מחבר את ה-Inspector לתהליך הנוכחי.
    await post(session, "Profiler.enable"); // מפעיל את ממשק איסוף הפרופיל.
    await post(session, "Profiler.setSamplingInterval", { interval: 100 }); // מבקש דגימה כל 100 מיקרו-שניות כדי לקבל תמונה מפורטת יחסית.
    await post(session, "Profiler.start"); // מתחיל איסוף דגימות CPU.
    const start = performance.now(); // שומר את זמן תחילת עומס החיפוש.
    const results = []; // אוסף חתימות של כל החיפושים.
    for (let run = 0; run < RUNS_PER_POSITION; run += 1) { // חוזר על כל העמדות במספר קבוע של סבבים.
        for (const position of positions) results.push({ position: position.name, ...runSearch(api, position.fen) }); // מריץ ושומר את תוצאות החיפוש.
    } // מסיים את עומס העבודה שנמדד.
    const elapsedMs = performance.now() - start; // מודד את משך עומס העבודה הכולל.
    const stopped = await post(session, "Profiler.stop"); // עוצר את איסוף הפרופיל ומקבל את הנתונים.
    await post(session, "Profiler.disable"); // מכבה את הפרופיילר לאחר קבלת התוצאה.
    session.disconnect(); // סוגר את חיבור Inspector.
    const profile = stopped.profile; // שומר את מבנה פרופיל ה-CPU.
    const nodes = new Map(profile.nodes.map((node) => [node.id, node])); // בונה מיפוי מהיר ממזהה דגימה לנתוני פונקציה.
    const totals = new Map(); // צובר זמן דגימה לכל פונקציה.
    const samples = profile.samples || []; // שומר את מזהי הפונקציות שנדגמו.
    const deltas = profile.timeDeltas || []; // שומר את משך הזמן של כל דגימה במיקרו-שניות.
    for (let index = 0; index < samples.length; index += 1) { // עובר על כל דגימות ה-CPU.
        const node = nodes.get(samples[index]); // מאתר את הצומת שנדגם.
        if (!node) continue; // מדלג על דגימה ללא צומת תואם.
        const frame = node.callFrame || {}; // שולף מידע על הפונקציה שנדגמה.
        const name = frame.functionName || "(anonymous)"; // נותן שם חלופי לפונקציות אנונימיות.
        const location = (frame.url || "V8") + ":" + Math.max(0, frame.lineNumber || 0); // שומר מיקום מקור אם V8 סיפק אותו.
        const key = name + " @ " + location; // יוצר מפתח שמבדיל פונקציות לפי שם ומיקום.
        const item = totals.get(key) || { function: name, location, samples: 0, microseconds: 0 }; // שולף רשומה קיימת או יוצר חדשה.
        item.samples += 1; // סופר כמה דגימות ייחסו זמן לפונקציה.
        item.microseconds += deltas[index] || 0; // מוסיף את משך הדגימה.
        totals.set(key, item); // שומר את הרשומה המעודכנת.
    } // מסיים צבירת דגימות CPU.
    const functions = Array.from(totals.values()).sort((left, right) => right.microseconds - left.microseconds).slice(0, 30).map((item) => ({ function: item.function, location: item.location, samples: item.samples, milliseconds: Number((item.microseconds / 1000).toFixed(2)), percentOfSamples: Number((item.microseconds / Math.max(1, deltas.reduce((sum, value) => sum + value, 0)) * 100).toFixed(2)) })); // ממיין את 30 הפונקציות שצרכו הכי הרבה זמן מדוגם.
    console.log(JSON.stringify({ version: "v19", searchDepth: SEARCH_DEPTH, warmups: WARMUPS, runsPerPosition: RUNS_PER_POSITION, totalSearches: results.length, elapsedMs: Number(elapsedMs.toFixed(2)), sampledMilliseconds: Number((deltas.reduce((sum, value) => sum + value, 0) / 1000).toFixed(2)), functions, searchResults: results.slice(0, positions.length) }, null, 2)); // מדפיס דוח פרופיל ותוצאות חיפוש ראשונות.
} // מסיים את main.

main().catch((error) => { console.error(error); process.exitCode = 1; }); // מפעיל איסוף ומדווח שגיאה אם הפרופיל נכשל.
