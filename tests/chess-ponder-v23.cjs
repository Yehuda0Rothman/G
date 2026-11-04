"use strict"; // מפעיל מצב קפדני כדי לזהות טעויות בבדיקות.
const assert = require("node:assert/strict"); // בודק שתוצאות החיפוש נשארות נכונות.
const fs = require("node:fs"); // קורא את קובצי המשחק.
const path = require("node:path"); // בונה נתיבים יציבים.
const vm = require("node:vm"); // טוען את קוד המשחק בסביבה מבודדת.
const { performance } = require("node:perf_hooks"); // מודד זמן במילישניות.
const ROOT = path.join(__dirname, ".."); // תיקיית המאגר.

function loadGame(version) { // טוען את מחלקות המשחק מתוך קובץ HTML עצמאי.
    const file = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-" + version + ".html"); // בונה נתיב לגרסה.
    const html = fs.readFileSync(file, "utf8"); // קורא את כל קובץ המשחק.
    const start = html.indexOf("<script>") + 8; // מוצא את תחילת JavaScript.
    const end = html.indexOf("</script>", start); // מוצא את סוף JavaScript.
    if (start < 8 || end < 0) throw new Error("סקריפט חסר ב-" + version); // עוצר אם מבנה הקובץ אינו תקין.
    const moduleObject = { exports: {} }; // מכין ייצוא כמו ב-Node.js.
    const sandbox = { module: moduleObject, exports: moduleObject.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Uint8ClampedArray, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, RangeError, JSON, Promise }; // מספק סביבת JavaScript מבודדת.
    const code = html.slice(start, end); // מבודד את קוד המשחק.
    new vm.Script(code, { filename: version + ".js" }); // בודק תחביר לפני הרצה.
    vm.runInNewContext(code, sandbox, { filename: version + ".js", timeout: 30000 }); // טוען את המחלקות.
    return moduleObject.exports; // מחזיר את ממשק הבדיקה.
} // מסיים טעינת גרסת משחק.

function uci(move) { // ממיר מהלך לפורמט UCI פשוט.
    const files = "abcdefgh"; // מיפוי עמודות לאותיות.
    const from = files[move.from.col] + (8 - move.from.row); // יוצר משבצת מוצא.
    const to = files[move.to.col] + (8 - move.to.row); // יוצר משבצת יעד.
    return from + to + (move.promotion || ""); // מוסיף אות הכתרה אם קיימת.
} // מסיים המרת UCI.

function findMove(position, notation) { // מאתר מהלך חוקי לפי סימון UCI.
    return position.generateAllLegalMoves().find((move) => uci(move) === notation); // מחזיר רק מהלך שנוצר על ידי מנוע החוקים.
} // מסיים איתור מהלך.

function registerPosition(position, counts) { // מעדכן את מונה החזרות לאחר מהלך שבוצע.
    const moves = position.generateAllLegalMoves(); // מייצר מהלכים חוקיים כדי לשמור על עקביות עם המשחק.
    const key = position.positionKey(moves); // מחשב מפתח עמדה.
    counts.set(key, (counts.get(key) || 0) + 1); // מגדיל את מספר ההופעות של העמדה.
} // מסיים עדכון חזרות.

function play(position, counts, notation) { // מבצע מהלך אמיתי בסימולציה.
    const move = findMove(position, notation); // בודק שהמהלך חוקי לפני ביצוע.
    assert.ok(move, "המהלך " + notation + " אינו חוקי בסימולציה"); // עוצר אם קו המשחק אינו חוקי.
    position.makeMove(move); // משנה את העמדה באמצעות מנגנון החוקים.
    registerPosition(position, counts); // מתעד את העמדה החדשה לצורך בדיקת חזרות.
} // מסיים ביצוע מהלך.

function makeBranchKey(api, position, counts) { // מחשב אותו מפתח שבו משתמש החיפוש כדי לזהות ענף שהוכן.
    const helper = new api.ChessSearchEngine(1, counts, 0); // יוצר מנוע עזר ללא חיפוש.
    return helper.transpositionKey(position, position.generateAllLegalMoves()); // כולל לוח, תור, הצרחה, EP ומונה חצי-מהלכים.
} // מסיים יצירת מפתח ענף.

function prepareBranches(api, position, counts, maxDepth, totalBudgetMs = 1600) { // מחקה את הכנת הענפים ב-Worker של V23.
    const start = performance.now(); // מתחיל מדידת זמן הכנה.
    const base = position.clone(); // שומר עמדה עצמאית שלא תשתנה בסימולציה.
    const humanMoves = base.generateAllLegalMoves(); // מייצר את כל תגובות האדם החוקיות.
    const priority = (move) => { // נותן קדימות להכאות, הכתרות ומהלכים שנותנים שח בלי לפסול מהלכים אחרים.
        const attacker = base.board[move.from.row][move.from.col]; // הכלי שמבצע את המהלך.
        const victim = move.enPassant ? "p" : base.board[move.to.row][move.to.col]; // הכלי שנלכד; בהכאה דרך הילוכו מדובר בחייל.
        let score = 0; // מתחיל ציון סדר.
        if (victim) score += 12000 + api.ChessSearchEngine.VALUES[api.ChessPiece.type(victim)] * 10 - api.ChessSearchEngine.VALUES[api.ChessPiece.type(attacker)]; // מקדים הכאות לפי ערך הכלי הנלכד והכלי התוקף.
        if (move.promotion) score += 11000 + api.ChessSearchEngine.VALUES[move.promotion] - 100; // מקדים הכתרות לפי ערך הכלי שמתקבל.
        if (move.castle) score += 90; // נותן בונוס קל להצרחה.
        const undo = base.makeMove(move); // מבצע מהלך זמני כדי לזהות אם הוא נותן שח.
        let givesCheck = false; // שומר האם המלך של היריב נמצא בשח אחרי המהלך.
        try { givesCheck = base.isInCheck(base.turn); } // בודק את הצד הבא בתור לאחר שהמהלך החליף את התור.
        finally { base.unmakeMove(move, undo); } // משחזר את העמדה גם במקרה של שגיאה.
        if (givesCheck) score += 40000; // מקדים מהלך שח לפני כל מהלך שאינו שח.
        return score; // מחזיר ציון לסדר ההכנה בלבד.
    }; // מסיים דירוג.
    const rankedMoves = humanMoves.map((move, originalIndex) => ({ move, score: priority(move), originalIndex })); // מחשב ציון פעם אחת לכל מהלך ושומר את הסדר המקורי.
    rankedMoves.sort((a, b) => (b.score - a.score) || (a.originalIndex - b.originalIndex)); // ממיין מהציון הגבוה לנמוך ושומר על סדר יציב בשוויון.
    for (let index = 0; index < rankedMoves.length; index += 1) humanMoves[index] = rankedMoves[index].move; // מעדכן את המערך המקורי כדי לא לשנות את המשך מנגנון ההכנה.
    const deadline = performance.now() + Math.max(0, totalBudgetMs); // מגביל את כל ההכנה במועד סיום אחד.
    const branches = new Map(); // שומר תוצאה נפרדת לכל עמדה אפשרית.
    let maxTableSize = 0; // עוקב אחרי שיא גודל המטמון בכל ענף.
    let minBranchBudget = Infinity, maxBranchBudget = 0; // רושם את טווח התקציבים שניתנו בפועל.
    for (let index = 0; index < humanMoves.length; index += 1) { // עובר לפי סדר העדיפות.
        const remainingMs = deadline - performance.now(); // מחשב זמן שנשאר לכל ההכנה.
        if (remainingMs < 15) break; // לא פותח ענף חדש ללא תקציב מינימלי.
        const remainingBranches = humanMoves.length - index; // כמה ענפים עדיין ממתינים.
        const branchBudget = Math.max(15, Math.min(85, Math.floor(remainingMs / Math.max(1, remainingBranches)))); // מחלק מחדש לפי הזמן והענפים שנותרו.
        minBranchBudget = Math.min(minBranchBudget, branchBudget); // שומר תקציב מינימלי שניתן.
        maxBranchBudget = Math.max(maxBranchBudget, branchBudget); // שומר תקציב מרבי שניתן.
        const humanMove = humanMoves[index]; // שולף את המהלך הבא.
        const undo = base.makeMove(humanMove); // מנסה את המהלך על עותק הבסיס.
        let child; // ישמור עותק של העמדה שאחרי המהלך.
        try { child = base.clone(); } // מעתיק את העמדה המלאה.
        finally { base.unmakeMove(humanMove, undo); } // מחזיר את עמדת הבסיס גם במקרה של שגיאה.
        const childMoves = child.generateAllLegalMoves(); // מייצר את תגובות המחשב החוקיות.
        if (!childMoves.length) continue; // מדלג על מט או פט שכבר סיימו את המשחק.
        const engine = new api.ChessSearchEngine(maxDepth, counts, branchBudget, 1800); // הבנאי יוצר עותק פרטי אחד של מונה החזרות ומטמון מוגבל.
        const repetitionKey = child.positionKey(childMoves); // מחשב מפתח חזרה כפי שמנהל המשחק עושה.
        engine.pathCounts.set(repetitionKey, (engine.pathCounts.get(repetitionKey) || 0) + 1); // מעדכן את העותק הפרטי בלי ליצור Map ביניים.
        const key = engine.transpositionKey(child, childMoves); // מזהה את העמדה המדויקת אחרי מהלך האדם.
        engine.protectedTableKey = key; // שומר את רשומת השורש בזמן פינוי רשומות ישנות.
        engine.search(child); // מחשב את הענף עד שהתקציב מאפשר.
        maxTableSize = Math.max(maxTableSize, engine.table.size); // רושם שיא שימוש בזיכרון.
        assert.ok(engine.table.size <= 1800, "טבלת ענף חרגה ממגבלת 1,800 הרשומות"); // מוודא שההגבלה פועלת תוך כדי החיפוש.
        if (engine.completedDepth > 0) { // שומר רק ענף שהשלים עומק ממשי.
            assert.ok(engine.table.has(key), "רשומת שורש הענף פונתה מהמטמון"); // מוודא שהעמדה שממנה ממשיכים נשארה שמורה.
            branches.set(key, { table: engine.table, bestMove: engine.bestMove, bestScore: engine.bestScore, completedDepth: engine.completedDepth }); // שומר מצב מלא להמשך.
        } // מסיים שמירת ענף.
    } // מסיים הכנת ענפים עד תום התקציב.
    return { branches, elapsedMs: performance.now() - start, totalMoves: humanMoves.length, prepared: branches.size, branchBudget: minBranchBudget === Infinity ? 0 : minBranchBudget + "-" + maxBranchBudget, maxTableSize }; // מחזיר מטמון, זמן וטווחי זיכרון.
} // מסיים חישוב מקדים.

function runSearch(api, position, counts, depth, cached = null) { // מריץ חיפוש רגיל או ממשיך חיפוש מענף שמור.
    const engine = new api.ChessSearchEngine(depth, counts, 0); // יוצר מנוע לעומק המבוקש ללא מגבלת זמן.
    if (cached) { // משחזר מצב חיפוש רק אם נמצא ענף מדויק.
        engine.table = new Map(cached.table); // מעתיק מטמון כדי שכל דגימה תהיה עצמאית.
        engine.bestMove = cached.bestMove; // משחזר את המהלך הטוב ביותר.
        engine.bestScore = cached.bestScore; // משחזר את הציון הקודם.
        engine.completedDepth = cached.completedDepth; // ממשיך מהעומק הבא בלבד.
    } // מסיים שחזור.
    const start = performance.now(); // מתחיל למדוד רק את זמן ההמתנה אחרי שהאדם ביצע מהלך.
    const result = engine.search(position.clone()); // מריץ חיפוש על עותק כדי לא לשנות את המשחק.
    return { elapsedMs: performance.now() - start, result, nodes: engine.nodes, completedDepth: engine.completedDepth }; // מחזיר זמן ותוצאה.
} // מסיים חיפוש.

function median(values) { // מחשב חציון מתוך מדידות.
    const sorted = values.slice().sort((a, b) => a - b); // ממיין עותק של המדידות.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את האמצעי.
} // מסיים חישוב חציון.

function measure(api, position, counts, depth, cached, samples = 3) { // מודד כמה פעמים כדי לצמצם רעש מדידה.
    const runs = []; // אוסף תוצאות.
    let signature = null; // שומר חתימת תוצאה צפויה.
    for (let sample = 0; sample < samples; sample += 1) { // מריץ מספר דגימות.
        const run = runSearch(api, position, counts, depth, cached); // מריץ את המנוע.
        const current = [run.result[0] ? uci(run.result[0]) : null, run.result[1], run.result[2]]; // שומר מהלך, ציון ועומק.
        if (signature && JSON.stringify(signature) !== JSON.stringify(current)) throw new Error("תוצאת החיפוש אינה יציבה בין דגימות"); // דורש תוצאה דטרמיניסטית.
        signature = current; // שומר חתימת ייחוס.
        runs.push(run); // שומר מדידה.
    } // מסיים דגימות.
    return { medianMs: median(runs.map((run) => run.elapsedMs)), signature, nodes: median(runs.map((run) => run.nodes)), completedDepth: runs[0].completedDepth }; // מחזיר מדדים מייצגים.
} // מסיים מדידה.

function compareWorkerSyntax(api) { // בודק שקוד עובד הרקע המוטמע תקין תחבירית.
    const game = new api.ChessGame(null); // יוצר מנהל משחק ללא ממשק.
    const source = game.workerSource(); // מפיק את קוד העובד בפורמט שבו הדפדפן יקבל אותו.
    new vm.Script(source, { filename: "v23-ponder-worker.js" }); // בודק תחביר מלא של העובד.
} // מסיים בדיקת תחביר עובד.

const v22 = loadGame("v22"); // טוען מנוע בסיס ללא חישוב מקדים.
const v23 = loadGame("v23"); // טוען מנוע מועמד עם המשך חישוב.
compareWorkerSyntax(v23); // מוודא שקוד עובד הרקע של V23 תקין.
const position = new v23.ChessPosition(); // מתחיל משחק פתיחה.
const counts = new Map(); // מאתחל מונה חזרות.
registerPosition(position, counts); // רושם את עמדת הפתיחה.
const humanPlan = ["e2e4", "g1f3", "f1c4", "d2d3", "c2c3"]; // קו אנושי קבוע שמדמה משחק מתמשך.
const reports = []; // אוסף תוצאות לכל תור מחשב.
let ponderCache = new Map(); // יכיל את הענפים שהוכנו אחרי המהלך הקודם של המחשב.
let totalBaselineWaitMs = 0; // סכום זמן החשיבה הרגיל אחרי מהלך האדם.
let totalPonderWaitMs = 0; // סכום זמן ההמתנה לאחר שימוש במטמון.
let totalPreparationMs = 0; // סכום זמן המעבד שהושקע בהכנת הענפים ברקע.
let totalPossibleMoves = 0; // מספר תגובות האדם החוקיות שנבדקו.

for (let turn = 0; turn < humanPlan.length; turn += 1) { // משחק רצף של חמישה תורי אדם ומחשב.
    let humanMove = findMove(position, humanPlan[turn]); // מנסה את המהלך המתוכנן.
    if (!humanMove) humanMove = position.generateAllLegalMoves()[0]; // אם המהלך אינו חוקי בעמדה שנוצרה, בוחר מהלך חוקי ראשון.
    assert.ok(humanMove, "לא נמצא מהלך חוקי לשחקן האנושי"); // מוודא שהמשחק עדיין יכול להימשך.
    const humanUci = uci(humanMove); // שומר את המהלך שבאמת ישוחק.
    position.makeMove(humanMove); // מבצע את מהלך האדם.
    registerPosition(position, counts); // מעדכן את היסטוריית החזרות.

    const rootKey = makeBranchKey(v23, position, counts); // בונה מפתח לעמדה שאליה הגיע תור המחשב.
    const cached = ponderCache.get(rootKey) || null; // בוחר רק את הענף שמתאים למהלך האדם שבוצע.
    const depth = cached ? 4 : 3; // בפגיעה במטמון בודק עומק אחד מעבר לחיפוש הרגיל.
    const baseline = measure(v22, position, counts, depth, null, 3); // מודד את זמן החיפוש הרגיל מאפס באותו עומק של המועמד.
    const candidate = measure(v23, position, counts, depth, cached, 3); // מודד המשך מהענף השמור או חיפוש רגיל כשאין התאמה.
    assert.ok(candidate.signature[0], "המחשב לא החזיר מהלך חוקי"); // דורש שתמיד יוחזר מהלך.
    assert.equal(candidate.signature[2], depth, "המנוע לא השלים את העומק שהוגדר"); // דורש השלמת עומק מלא בבדיקה ללא מגבלת זמן.
    const scoreDelta = cached ? candidate.signature[1] - baseline.signature[1] : 0; // מודד שינוי בציון שנובע מסדר חיפוש שונה עם טבלת מצבים חמה.
    if (cached) assert.ok(Math.abs(scoreDelta) <= 100, "הסטייה בציון החיפוש חרגה מנקודת חומר: " + scoreDelta); // מונע שימוש במטמון שמוביל לתוצאה חריגה.
    const selectedMove = findMove(position, candidate.signature[0]); // בודק מול מנוע החוקים שהמהלך המומלץ חוקי בעמדה האמיתית.
    assert.ok(selectedMove, "המהלך שהוחזר לאחר המשך מהמטמון אינו חוקי"); // לא מאפשר למטמון להחזיר מהלך שאינו חוקי.
    totalBaselineWaitMs += baseline.medianMs; // מוסיף זמן המתנה בחיפוש הרגיל.
    totalPonderWaitMs += candidate.medianMs; // מוסיף זמן המתנה עם חישוב מקדים.
    const savedMs = baseline.medianMs - candidate.medianMs; // מחשב חיסכון בתור הנוכחי.
    if (cached) { // סופר רק פגיעות ממשיות במטמון.
    } // מסיים ספירת התאמה.

    const aiMove = findMove(position, candidate.signature[0]); // מאמת שהמהלך שנבחר עדיין חוקי בעמדה.
    assert.ok(aiMove, "המהלך שנבחר מתוך תוצאת החיפוש אינו חוקי"); // עוצר אם תוצאת המנוע אינה חוקית.
    position.makeMove(aiMove); // מבצע את מהלך המחשב כדי להמשיך במשחק.
    registerPosition(position, counts); // מעדכן היסטוריית חזרות אחרי מהלך המחשב.

    const prep = prepareBranches(v23, position, counts, 3, 1600); // מכין מראש תגובות אפשריות לתור האדם הבא בעומק 3.
    ponderCache = prep.branches; // שומר את הענפים המוכנים לסיבוב הבא.
    totalPreparationMs += prep.elapsedMs; // סופר זמן CPU שהושקע בחישוב המקדים.
    totalPossibleMoves += prep.totalMoves; // סופר כמה אפשרויות נותחו.
    reports.push({ turn: turn + 1, humanMove: humanUci, cacheHit: Boolean(cached), preparedReplies: prep.prepared + "/" + prep.totalMoves, preparationMs: Number(prep.elapsedMs.toFixed(2)), branchBudgetMs: prep.branchBudget, normalSearchMs: Number(baseline.medianMs.toFixed(2)), ponderSearchMs: Number(candidate.medianMs.toFixed(2)), savedMs: Number(savedMs.toFixed(2)), scoreDelta, baselineMove: baseline.signature[0], ponderMove: candidate.signature[0], depth: candidate.signature[2], nodesNormal: baseline.nodes, nodesPonder: candidate.nodes }); // שומר נתוני תור.
} // מסיים רצף משחק.

const totalSavedMs = totalBaselineWaitMs - totalPonderWaitMs; // מחשב חיסכון מצטבר בזמן ההמתנה של המשתמש.
const result = { turns: reports.length, cacheHits: reports.filter((row) => row.cacheHit).length, measuredBaselineWaitMs: Number(totalBaselineWaitMs.toFixed(2)), measuredPonderWaitMs: Number(totalPonderWaitMs.toFixed(2)), totalWaitSavedMs: Number(totalSavedMs.toFixed(2)), totalWaitSavedPercent: Number((totalBaselineWaitMs ? totalSavedMs / totalBaselineWaitMs * 100 : 0).toFixed(2)), backgroundPreparationCpuMs: Number(totalPreparationMs.toFixed(2)), preparedReplies: totalPossibleMoves, selectedPreparedReplies: reports.filter((row) => row.cacheHit).length, rows: reports }; // מרכז חיסכון, זמן הכנה ואמינות.
console.log(JSON.stringify(result, null, 2)); // מדפיס דוח שאפשר לנתח מתוך GitHub Actions.
assert.ok(reports.some((row) => row.cacheHit), "אף ענף מקדים לא נמצא; הבדיקה אינה בודקת שימוש אמיתי במטמון"); // מוודא שנבדק לפחות ענף אחד שנבחר בפועל.
