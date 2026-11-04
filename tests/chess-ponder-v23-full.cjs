"use strict"; // מפעיל מצב קפדני כדי לזהות שגיאות במדידת משחק מלא.

const assert = require("node:assert/strict"); // מאמת חוקיות ותוצאות.
const fs = require("node:fs"); // קורא את קובצי המשחק.
const path = require("node:path"); // בונה נתיבים.
const vm = require("node:vm"); // טוען קוד בבידוד.
const { performance } = require("node:perf_hooks"); // מודד זמני חישוב.
const ROOT = path.join(__dirname, ".."); // שורש המאגר.

function loadGame(version) { // טוען מחלקות משחק מתוך HTML עצמאי.
    const file = path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-" + version + ".html"); // בונה נתיב לקובץ.
    const html = fs.readFileSync(file, "utf8"); // קורא HTML מלא.
    const start = html.indexOf("<script>") + 8; // מזהה תחילת JavaScript.
    const end = html.indexOf("</script>", start); // מזהה סוף JavaScript.
    assert.ok(start >= 8 && end > start, "לא נמצא קוד JavaScript ב-" + version); // מוודא מבנה תקין.
    const moduleObject = { exports: {} }; // מכין ייצוא Node.
    const sandbox = { module: moduleObject, exports: moduleObject.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Int8Array, Int16Array, Uint8ClampedArray, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, RangeError, JSON, Promise }; // מספק ממשקי JavaScript נדרשים.
    const code = html.slice(start, end); // מחלץ קוד משחק.
    new vm.Script(code, { filename: version + ".js" }); // בודק תחביר.
    vm.runInNewContext(code, sandbox, { filename: version + ".js", timeout: 30000 }); // טוען מחלקות.
    return moduleObject.exports; // מחזיר ממשק משחק.
} // מסיים טעינת משחק.

function parseFen(api, fen) { // טוען עמדה מלאה ממחרוזת FEN.
    const parts = fen.split(" "); // מפריד שדות FEN.
    assert.equal(parts.length, 6, "FEN חייב לכלול שישה שדות"); // מוודא מבנה מלא.
    const position = new api.ChessPosition(); // יוצר עמדה עצמאית.
    position.board = parts[0].split("/").map((rank) => { // מפענח שמונה שורות.
        const row = []; // יוצר שורה.
        for (const symbol of rank) { // עובר על תווי השורה.
            if (/^[1-8]$/.test(symbol)) for (let i = 0; i < Number(symbol); i += 1) row.push(null); // מרחיב מספר משבצות ריקות.
            else row.push(symbol); // מוסיף כלי.
        } // מסיים פענוח שורה.
        assert.equal(row.length, 8, "שורת FEN אינה מכילה שמונה משבצות"); // מוודא אורך.
        return row; // מחזיר שורה.
    }); // מסיים פענוח לוח.
    assert.equal(position.board.length, 8, "FEN אינו מכיל שמונה שורות"); // מוודא גובה לוח.
    position.turn = parts[1]; // קובע צד בתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // קובע זכויות הצרחה.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // קובע יעד הכאה דרך הילוכו.
    position.halfmoveClock = Number(parts[4]); // שומר מונה חצי-מהלכים.
    position.fullmoveNumber = Number(parts[5]); // שומר מספר מהלך מלא.
    position.kingCache = { w: null, b: null }; // מנקה מיקומי מלכים שמורים.
    position._zobristValid = false; // מבקש לחשב מחדש את מפתח העמדה.
    return position; // מחזיר עמדה מוכנה לחיפוש.
} // מסיים טעינת FEN.

function uci(move) { // ממיר מהלך ל-UCI.
    const files = "abcdefgh"; // מיפוי עמודות.
    return files[move.from.col] + (8 - move.from.row) + files[move.to.col] + (8 - move.to.row) + (move.promotion || ""); // מחזיר סימון מלא.
} // מסיים המרת מהלך.

function findMove(position, notation) { // מוצא מהלך חוקי לפי UCI.
    return position.generateAllLegalMoves().find((move) => uci(move) === notation); // מחפש ברשימת מהלכים חוקיים.
} // מסיים איתור.

function registerPosition(position, counts) { // רושם הופעה של עמדה בהיסטוריית המשחק.
    const moves = position.generateAllLegalMoves(); // מייצר מהלכים חוקיים.
    const key = position.positionKey(moves); // מחשב מפתח Zobrist.
    counts.set(key, (counts.get(key) || 0) + 1); // מגדיל מונה הופעות.
} // מסיים רישום עמדה.

function branchKey(api, position, counts) { // מחשב מפתח ענף תואם למנוע.
    const helper = new api.ChessSearchEngine(1, counts, 0); // יוצר מנוע עזר.
    return helper.transpositionKey(position, position.generateAllLegalMoves()); // משתמש במפתח כולל מונה חצי-מהלכים.
} // מסיים מפתח ענף.

function selectPreparedMove(api, position, counts, branches, preferredMove) { // בוחר מהלך חוקי שהחישוב המקדים שלו הושלם בפועל.
    const legalMoves = position.generateAllLegalMoves(); // מקבל רק מהלכים חוקיים.
    const candidates = preferredMove ? [preferredMove, ...legalMoves.filter((move) => uci(move) !== uci(preferredMove))] : legalMoves; // מנסה תחילה את המהלך המועדף ואז חלופות.
    for (const move of candidates) { // בודק כל מהלך אפשרי עד שנמצא ענף מוכן.
        const undo = position.makeMove(move); // מבצע זמנית את המהלך על העמדה.
        let key; // ישמור מפתח של העמדה שאחרי המהלך.
        try { key = branchKey(api, position, counts); } // מחשב מפתח זהה לזה של מטמון העובד.
        finally { position.unmakeMove(move, undo); } // מחזיר את העמדה המדויקת למצבה המקורי.
        if (branches.has(key)) return { move, key, preferred: Boolean(preferredMove && uci(move) === uci(preferredMove)) }; // מחזיר רק מהלך שהענף שלו נשמר.
    } // מסיים מעבר על מהלכים חוקיים.
    return null; // אין כרגע ענף מוכן בעמדה הזאת.
} // מסיים בחירת מהלך שמוכן במטמון.

function prepareBranches(api, position, counts, maxDepth, budgetMs) { // מחקה את מנגנון ההכנה של V23.
    const started = performance.now(); // מתחיל מדידת הכנה.
    const root = position.clone(); // מגן על העמדה האמיתית משינוי.
    const humanMoves = root.generateAllLegalMoves(); // מייצר מהלכים חוקיים.
    const priority = (move) => { // מדרג הכאות, הכתרות ומהלכים שנותנים שח לצורך סדר ההכנה.
        const attacker = root.board[move.from.row][move.from.col]; // הכלי שמבצע את המהלך.
        const victim = move.enPassant ? "p" : root.board[move.to.row][move.to.col]; // הכלי הנלכד; בהכאה דרך הילוכו מדובר בחייל.
        let score = 0; // ציון סדר התחלתי.
        if (victim) score += 12000 + api.ChessSearchEngine.VALUES[api.ChessPiece.type(victim)] * 10 - api.ChessSearchEngine.VALUES[api.ChessPiece.type(attacker)]; // מקדים הכאות לפי ערך הכלי הנלכד והכלי התוקף.
        if (move.promotion) score += 11000 + api.ChessSearchEngine.VALUES[move.promotion] - 100; // מקדים הכתרות, בעיקר הכתרה לכלי חזק.
        if (move.castle) score += 90; // מעניק בונוס קטן להצרחה.
        const undo = root.makeMove(move); // מבצע את המהלך על העמדה הזמנית כדי לבדוק אם הוא נותן שח.
        let givesCheck = false; // שומר האם המלך של היריב נמצא בשח.
        try { givesCheck = root.isInCheck(root.turn); } // בודק את המלך של הצד הבא בתור אחרי שהמהלך החליף את התור.
        finally { root.unmakeMove(move, undo); } // מחזיר את העמדה למצב המקורי גם אם בדיקת השח נכשלה.
        if (givesCheck) score += 40000; // מהלך שנותן שח מקבל קדימות על מהלך שאינו שח.
        return score; // מחזיר ציון לסדר ההכנה בלבד.
    }; // מסיים דירוג תגובות.
    const rankedMoves = humanMoves.map((move, originalIndex) => ({ move, score: priority(move), originalIndex })); // מחשב ציון פעם אחת ושומר מיקום מקורי לשמירה על סדר יציב.
    rankedMoves.sort((a, b) => (b.score - a.score) || (a.originalIndex - b.originalIndex)); // ממיין מהציון הגבוה לנמוך, ובשוויון משמר את הסדר המקורי.
    for (let index = 0; index < rankedMoves.length; index += 1) humanMoves[index] = rankedMoves[index].move; // משחזר את מערך המהלכים באותו מבנה שהמשך הבדיקה מצפה לו.
    const deadline = performance.now() + Math.max(0, budgetMs); // מועד סיום כולל לכל הענפים.
    const branches = new Map(); // שומר ענפים לפי מפתח עמדה.
    let maxTableSize = 0; // שיא גודל מטמון שנמדד.
    let minBranchBudget = Infinity, maxBranchBudget = 0; // טווח תקציבי הענפים בפועל.
    for (let index = 0; index < humanMoves.length; index += 1) { // עובר לפי סדר העדיפות עד תום התקציב.
        const remainingMs = deadline - performance.now(); // מחשב את הזמן שנותר.
        if (remainingMs < 15) break; // מפסיק לפתוח ענפים כשאין תקציב מינימלי.
        const remainingBranches = humanMoves.length - index; // מספר הענפים שנותרו.
        const perBranch = Math.max(15, Math.min(85, Math.floor(remainingMs / Math.max(1, remainingBranches)))); // מתאים תקציב דינמי.
        minBranchBudget = Math.min(minBranchBudget, perBranch); // שומר את התקציב הנמוך ביותר.
        maxBranchBudget = Math.max(maxBranchBudget, perBranch); // שומר את התקציב הגבוה ביותר.
        const humanMove = humanMoves[index]; // בוחר את המהלך הבא.
        const undo = root.makeMove(humanMove); // מבצע זמנית את המהלך.
        let child; // ישמור עותק העמדה.
        try { child = root.clone(); } // מעתיק לוח ונתוני עמדה.
        finally { root.unmakeMove(humanMove, undo); } // מחזיר את עמדת המקור.
        const replies = child.generateAllLegalMoves(); // מייצר תגובות חוקיות של המחשב.
        if (!replies.length) continue; // מדלג על מהלך שמסיים את המשחק.
        const engine = new api.ChessSearchEngine(maxDepth, counts, perBranch, 1800); // הבנאי יוצר עותק מונה חזרות אחד ומטמון קטן.
        const repetitionKey = child.positionKey(replies); // מחשב מפתח עמדה.
        engine.pathCounts.set(repetitionKey, (engine.pathCounts.get(repetitionKey) || 0) + 1); // מעדכן את העותק הפרטי בלי Map זמני.
        const key = engine.transpositionKey(child, replies); // מזהה עמדה מדויקת לאחר מהלך האדם.
        engine.protectedTableKey = key; // מונע פינוי של רשומת השורש.
        engine.search(child); // מחשב את הענף.
        maxTableSize = Math.max(maxTableSize, engine.table.size); // מעדכן שיא גודל.
        assert.ok(engine.table.size <= 1800, "מטמון ענף עבר את מגבלת הרשומות"); // בדיקת תקרת זיכרון.
        if (engine.completedDepth > 0) { // שומר רק ענף שהשלים עומק.
            assert.ok(engine.table.has(key), "רשומת השורש לא נשמרה במטמון"); // בדיקת שמירת שורש.
            branches.set(key, { table: engine.table, bestMove: engine.bestMove, bestScore: engine.bestScore, completedDepth: engine.completedDepth }); // שומר מטמון להמשך.
        } // מסיים שמירת ענף.
    } // מסיים הכנה.
    return { branches, elapsedMs: performance.now() - started, totalMoves: humanMoves.length, prepared: branches.size, branchBudgetMs: minBranchBudget === Infinity ? "0" : minBranchBudget + "-" + maxBranchBudget, maxTableSize }; // מחזיר גם זמן וגם תקרת זיכרון.
} // מסיים חישוב מקדים.

function runSearch(api, position, counts, depth, cached = null) { // מחפש בעמדה קרה או ממשיך מטמון.
    const engine = new api.ChessSearchEngine(depth, counts, 0); // יוצר מנוע.
    if (cached) { // משחזר ענף שנבחר.
        engine.table = new Map(cached.table); // מעתיק טבלת מצבים.
        engine.bestMove = cached.bestMove; // משחזר מהלך מוביל.
        engine.bestScore = cached.bestScore; // משחזר ציון.
        engine.completedDepth = cached.completedDepth; // מתחיל מהעומק הבא.
    } // מסיים שחזור.
    const started = performance.now(); // מתחיל מדידת המתנה.
    const result = engine.search(position.clone()); // מחפש בעותק.
    return { result, elapsedMs: performance.now() - started, nodes: engine.nodes, completedDepth: engine.completedDepth }; // מחזיר זמן, תוצאה ומספר צמתים.
} // מסיים חיפוש.

function terminalReason(position, counts) { // מזהה סיום תקני של משחק.
    const legal = position.generateAllLegalMoves(); // בודק אם נותרו מהלכים חוקיים.
    if (!legal.length) return position.isInCheck(position.turn) ? "מט" : "פט"; // מבחין בין מט לפט.
    if (position.isInsufficientMaterial()) return "חומר לא מספיק"; // מזהה תיקו אוטומטי מחוסר חומר.
    if (position.halfmoveClock >= 150) return "כלל 75 המהלכים"; // מזהה תיקו אוטומטי לאחר 75 מהלכים ללא חייל או הכאה.
    if ((counts.get(position.positionKey(legal)) || 0) >= 5) return "חזרה חמישית"; // מזהה תיקו אוטומטי בחזרה חמישית.
    return null; // המשחק נמשך.
} // מסיים בדיקת סיום.

function searchSignature(run) { // מחזיר פרטי תוצאה להשוואה.
    return { move: run.result[0] ? uci(run.result[0]) : null, score: run.result[1], depth: run.result[2] }; // שומר מהלך, ציון ועומק.
} // מסיים חתימת תוצאה.

function measurePosition(api22, api23, name, fen, humanMoveUci) { // משווה שימוש בחישוב מקדים בעמדה מייצגת.
    const position = parseFen(api23, fen); // טוען עמדה.
    const counts = new Map(); // מאתחל היסטוריית חזרות.
    registerPosition(position, counts); // רושם עמדה ראשית.
    const preparation = prepareBranches(api23, position, counts, 2, 1200); // מכין תגובות בתקציב זהה למנגנון המשחק.
    const preferredMove = findMove(position, humanMoveUci); // מאתר את המהלך המועדף לבדיקה.
    assert.ok(preferredMove, name + ": המהלך המועדף " + humanMoveUci + " אינו חוקי"); // מוודא שהמהלך המועדף חוקי.
    const selected = selectPreparedMove(api23, position, counts, preparation.branches, preferredMove); // בוחר את המהלך המועדף אם הוכן, אחרת ענף אחר שהושלם.
    assert.ok(selected, name + ": לא הושלם אף ענף בתוך תקציב ההכנה"); // דורש שלפחות ענף אחד יהיה שמיש.
    const humanMove = selected.move; // שומר את המהלך שאכן נבחר.
    position.makeMove(humanMove); // מבצע את המהלך האנושי שנבחר.
    registerPosition(position, counts); // מעדכן חזרות.
    const key = branchKey(api23, position, counts); // מזהה את העמדה אחרי המהלך.
    const cached = preparation.branches.get(key); // שולף ענף מדויק.
    assert.ok(cached, name + ": לא נשמר הענף שנבחר בפועל"); // מוודא שהמטמון תואם לעמדה.
    const baseline = runSearch(api22, position, counts, 3); // חיפוש רגיל לעומק 3.
    const candidate = runSearch(api23, position, counts, 3, cached); // ממשיך מהחישוב המוקדם לעומק 3.
    const chosen = findMove(position, candidate.result[0] ? uci(candidate.result[0]) : ""); // מאמת מהלך מול חוקי הלוח.
    assert.ok(chosen, name + ": המנוע החזיר מהלך לא חוקי"); // דורש מהלך חוקי.
    assert.equal(candidate.completedDepth, 3, name + ": לא הושלם עומק 3"); // מוודא שהמשך החיפוש הגיע לעומק המבוקש.
    const scoreDelta = candidate.result[1] - baseline.result[1]; // מודד הבדל בציון לעומת חיפוש קר.
    assert.ok(Math.abs(scoreDelta) <= 250, name + ": סטיית הציון גדולה מדי: " + scoreDelta); // מונע תוצאה חריגה.
    return { name, preferredMove: humanMoveUci, selectedHumanMove: uci(humanMove), preferredWasPrepared: selected.preferred, legalReplies: preparation.totalMoves, preparedReplies: preparation.prepared, preparedCoveragePercent: Number((preparation.prepared / Math.max(1, preparation.totalMoves) * 100).toFixed(1)), cacheHit: true, preparedDepth: cached.completedDepth, targetDepth: candidate.completedDepth, preparationMs: Number(preparation.elapsedMs.toFixed(2)), coldMs: Number(baseline.elapsedMs.toFixed(2)), ponderMs: Number(candidate.elapsedMs.toFixed(2)), savedMs: Number((baseline.elapsedMs - candidate.elapsedMs).toFixed(2)), coldNodes: baseline.nodes, ponderNodes: candidate.nodes, coldMove: searchSignature(baseline).move, ponderMove: searchSignature(candidate).move, scoreDelta }; // מחזיר את נתוני העמדה.
} // מסיים בדיקת עמדה.

function runFullGame(api22, api23) { // משחק מלא בין שחקן V23 לבין מחשב V23 עם הכנה בין התורות.
    const position = new api23.ChessPosition(); // מתחיל מהעמדה התקנית.
    const counts = new Map(); // פותח מונה חזרות.
    registerPosition(position, counts); // רושם את עמדת הפתיחה.
    const moveLog = []; // שומר כל מהלך ששוחק.
    const computerRows = []; // שומר השוואות זמן בתורי המחשב.
    let ponderCache = new Map(); // ישמור ענפים שהוכנו לאחר מהלך המחשב הקודם.
    let preparationCpuMs = 0; // סוכם זמן המעבד להכנה.
    let preparedMoves = 0; // סופר מהלכים חוקיים שנותחו מראש.
    let cacheHits = 0; // סופר התאמות שנבחרו בפועל.
    const maxPlies = 160; // מגביל משחק ניסיוני ל-80 זוגות מהלכים כדי למנוע ריצה אינסופית.
    let result = null; // יכיל את סיבת סיום המשחק.

    for (let ply = 0; ply < maxPlies; ply += 1) { // משחק עד מט, פט או תיקו אוטומטי.
        result = terminalReason(position, counts); // בודק סיום לפני כל מהלך.
        if (result) break; // לא משחק מעבר לסיום.
        const legal = position.generateAllLegalMoves(); // מייצר מהלכים חוקיים לצד שבתור.
        let move; // ישמור את המהלך שייבחר.

        if (position.turn === "w") { // האדם המדומה משחק בלבן.
            const humanEngine = new api22.ChessSearchEngine(2, counts, 0); // בוחר מהלך אנושי בעומק 2.
            const humanResult = humanEngine.search(position.clone()); // מחפש מהלך לבן.
            move = legal.find((candidate) => uci(candidate) === (humanResult[0] ? uci(humanResult[0]) : "")); // מאמת את בחירת הלבן.
            assert.ok(move, "השחקן הלבן לא החזיר מהלך חוקי"); // מוודא בחירה חוקית.
            moveLog.push({ side: "human", move: uci(move) }); // מתעד מהלך אדם.
            position.makeMove(move); // מבצע מהלך.
            registerPosition(position, counts); // מעדכן מונה חזרות.
            result = terminalReason(position, counts); // בודק אם המשחק הסתיים במהלך האדם.
            if (result) break; // עוצר אם האדם סיים את המשחק.

            const key = branchKey(api23, position, counts); // מזהה עמדה אחרי המהלך האנושי.
            const cached = ponderCache.get(key) || null; // שולף ענף שהוכן אחרי המהלך הקודם של המחשב.
            const targetDepth = cached ? 3 : 2; // משתמש בעומק נוסף כשיש מטמון.
            const baseline = runSearch(api22, position, counts, targetDepth); // מודד חיפוש קר באותו עומק.
            const candidate = runSearch(api23, position, counts, targetDepth, cached); // ממשיך מהענף אם קיים.
            move = position.generateAllLegalMoves().find((candidateMove) => uci(candidateMove) === (candidate.result[0] ? uci(candidate.result[0]) : "")); // מאמת את מהלך המחשב.
            assert.ok(move, "המחשב לא החזיר מהלך חוקי במשחק המלא"); // דורש חוקיות.
            assert.ok(candidate.completedDepth === targetDepth || Math.abs(candidate.result[1]) > api23.ChessSearchEngine.MATE - 128, "המחשב עצר לפני העומק המבוקש ללא הוכחת מט: " + candidate.completedDepth + "/" + targetDepth); // מתיר עצירה מוקדמת רק כאשר נמצא מט קרוב.
            const scoreDelta = candidate.result[1] - baseline.result[1]; // משווה ציוני מנוע באותו עומק.
            assert.ok(Math.abs(scoreDelta) <= 300, "הבדל הציון במשחק חרג מסף הבטיחות: " + scoreDelta); // דורש שהסטייה תהיה בתחום סביר.
            if (cached) cacheHits += 1; // סופר פגיעה ממשית.
            computerRows.push({ ply: ply + 2, cacheHit: Boolean(cached), preparedDepth: cached ? cached.completedDepth : 0, depth: candidate.completedDepth, coldMs: Number(baseline.elapsedMs.toFixed(2)), ponderMs: Number(candidate.elapsedMs.toFixed(2)), savedMs: Number((baseline.elapsedMs - candidate.elapsedMs).toFixed(2)), coldNodes: baseline.nodes, ponderNodes: candidate.nodes, scoreDelta }); // מתעד זמן ודיוק.
            moveLog.push({ side: "computer", move: uci(move) }); // מתעד מהלך מחשב.
            position.makeMove(move); // מבצע מהלך מחשב.
            registerPosition(position, counts); // מעדכן חזרות.
            result = terminalReason(position, counts); // בודק סיום לאחר מהלך מחשב.
            if (result) break; // עוצר אם המשחק הסתיים.
            const preparation = prepareBranches(api23, position, counts, 2, 500); // מכין מראש תשובות אפשריות של האדם הבא.
            ponderCache = preparation.branches; // שומר מטמון לענף הבא.
            preparationCpuMs += preparation.elapsedMs; // סוכם זמן הכנה.
            preparedMoves += preparation.totalMoves; // סופר אפשרויות שנבדקו.
        } else { // במקרה חריג שבו המשחק מתחיל בשחור, בוחר מהלך חוקי ראשון כדי להתאושש.
            move = legal[0]; // לוקח מהלך חוקי.
            position.makeMove(move); // מבצע אותו.
            registerPosition(position, counts); // רושם חזרות.
            moveLog.push({ side: "other", move: uci(move) }); // מתעד מהלך.
        } // מסיים תור.
    } // מסיים משחק.

    result = result || terminalReason(position, counts); // בודק פעם אחרונה אם המשחק הסתיים בדיוק בגבול.
    const completed = Boolean(result); // מגדיר אם הושג מצב סיום אמיתי.
    const baselineTotal = computerRows.reduce((sum, row) => sum + row.coldMs, 0); // סוכם זמני חיפוש קר.
    const ponderTotal = computerRows.reduce((sum, row) => sum + row.ponderMs, 0); // סוכם זמני חיפוש עם מטמון.
    const savedMs = baselineTotal - ponderTotal; // מחשב את זמן ההמתנה שנחסך.
    const finalBoardFen = position.board.map((row) => { let empty = 0; let rank = ""; for (const piece of row) { if (!piece) empty += 1; else { if (empty) rank += empty; rank += piece; empty = 0; } } if (empty) rank += empty; return rank; }).join("/"); // מקודד שורות FEN עם רצפי משבצות ריקות דחוסים.
    const finalFen = [finalBoardFen, position.turn, Object.keys(position.castling).filter((right) => position.castling[right]).map((right) => ({ wK: "K", wQ: "Q", bK: "k", bQ: "q" })[right]).join("") || "-", position.enPassant ? "abcdefgh"[position.enPassant.col] + (8 - position.enPassant.row) : "-", position.halfmoveClock, position.fullmoveNumber].join(" "); // משחזר ששת שדות FEN.
    return { completed, result: result || "הגיע למגבלת 80 מהלכים ללא סיום", plies: moveLog.length, fullMoves: Math.floor(moveLog.length / 2), cacheHits, computerTurns: computerRows.length, coldWaitMs: Number(baselineTotal.toFixed(2)), ponderWaitMs: Number(ponderTotal.toFixed(2)), savedWaitMs: Number(savedMs.toFixed(2)), savedWaitPercent: Number((baselineTotal ? savedMs / baselineTotal * 100 : 0).toFixed(2)), preparationCpuMs: Number(preparationCpuMs.toFixed(2)), preparedHumanMoves: preparedMoves, averagePreparedMsPerTurn: Number((computerRows.length ? preparationCpuMs / computerRows.length : 0).toFixed(2)), finalFen, moveLog, computerRows }; // מחזיר סיכום משחק מלא.
} // מסיים משחק ניסיוני.

const api22 = loadGame("v22"); // טוען מנוע בסיס.
const api23 = loadGame("v23"); // טוען מנוע עם חישוב מקדים.
const gameSource = fs.readFileSync(path.join(ROOT, "dist", "AI-STANDALONE-CHESS-LEARNING-v23.html"), "utf8"); // קורא את גרסת V23 כדי לוודא שהגנת השח נשארה בקוד.
assert.ok(gameSource.includes("const givesCheck = canReduce && position.isInCheck(position.turn);"), "בדיקת שח חסרה לפני הפחתת עומק"); // מוודא שרק מועמדים להפחתה נבדקים ושבדיקת השח מתבצעת אחרי המהלך.
assert.ok(gameSource.includes("const reduce = canReduce && !givesCheck ?"), "מהלך שנותן שח עדיין עלול לקבל הפחתת עומק"); // מוודא שהפחתת העומק מתבטלת כאשר המהלך נותן שח.

const positions = [ // חמש עמדות מסוגים שונים, כולל עמדה ייעודית לבדיקת הכנה של מהלך שח.
    { name: "פתיחה", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", humanMove: "e2e4" }, // פתיחה רגילה.
    { name: "עמדה טקטית צפופה Kiwipete", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", humanMove: "e5f7" }, // עמדה עם הצרחות, ריתוקים והכאות.
    { name: "אמצע משחק", fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", humanMove: "g5f6" }, // עמדה עם כלים פעילים.
    { name: "סיום חיילים וצריח", fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", humanMove: "e2e3" }, // סיום עם מלכים, צריחים וחיילים.
    { name: "מהלך שח שמקבל עדיפות", fen: "4k3/8/8/8/8/8/2Q5/4K3 w - - 0 1", humanMove: "c2e4" } // המלכה מגיעה ל-e4 ונותנת שח למלך e8.
]; // מסיים רשימת עמדות.
function measureColdEngine(api, position, counts, depth, samples = 3) { // מודד מנוע ללא מטמון Ponder כדי לבודד את השפעת שינוי ה-LMR.
    const runs = []; // שומר את תוצאות המדידות החוזרות כדי להפחית רעש של מדידת זמן בודדת.
    for (let sample = 0; sample < samples; sample += 1) runs.push(runSearch(api, position, counts, depth)); // מריץ את אותו חיפוש מאפס בכל דגימה.
    const sortedTimes = runs.map((run) => run.elapsedMs).sort((a, b) => a - b); // ממיין זמני חיפוש כדי לבחור חציון שאינו מושפע בקלות מריצה חריגה.
    const representative = runs[0]; // משתמש בתוצאה הראשונה, משום שמספר הצמתים והציון דטרמיניסטיים באותה עמדה ועומק.
    return { move: representative.result[0] ? uci(representative.result[0]) : null, score: representative.result[1], depth: representative.completedDepth, nodes: representative.nodes, medianMs: sortedTimes[Math.floor(sortedTimes.length / 2)] }; // מחזיר מהלך, ציון, עומק, מספר מצבים וחציון זמן.
} // מסיים מדידה קרה של מנוע.

const coldComparisons = positions.map((item) => { // משווה V22 ל-V23 באותו עומק וללא הכנה מקדימה, כדי למדוד רק את שינוי ה-LMR.
    const position = parseFen(api23, item.fen); // טוען עמדה חדשה ונקייה להשוואה.
    const counts = new Map(); // יוצר מונה חזרות נפרד לשני המנועים.
    registerPosition(position, counts); // רושם את העמדה הראשית לפני החיפוש.
    const baseline = measureColdEngine(api22, position, counts, 4, 3); // מודד V22 בעומק 4 בשלוש ריצות, בלי מטמון Ponder.
    const candidate = measureColdEngine(api23, position, counts, 4, 3); // מודד V23 באותה עמדה, באותו עומק ובלי מטמון Ponder.
    const scoreDelta = candidate.score - baseline.score; // מחשב את ההבדל בציון מנקודת המבט של הצד שבתור.
    assert.ok(candidate.move && findMove(position, candidate.move), item.name + ": V23 החזירה מהלך לא חוקי"); // מוודא שהמהלך שבחר V23 מופיע ברשימת המהלכים החוקיים.
    assert.ok(baseline.depth === 4 || Math.abs(baseline.score) > api22.ChessSearchEngine.MATE - 128, item.name + ": V22 לא השלימה עומק 4"); // דורש עומק מלא או הוכחת מט שמאפשרת עצירה מוקדמת.
    assert.ok(candidate.depth === 4 || Math.abs(candidate.score) > api23.ChessSearchEngine.MATE - 128, item.name + ": V23 לא השלימה עומק 4"); // בודק אותו תנאי גם ב-V23.
    assert.ok(Math.abs(scoreDelta) <= 300, item.name + ": שינוי ה-LMR גרם לסטיית ציון גדולה מדי: " + scoreDelta); // מגביל הבדל גדול בהערכה בין שתי הגרסאות.
    return { name: item.name, depth: candidate.depth, v22Move: baseline.move, v23Move: candidate.move, v22Score: baseline.score, v23Score: candidate.score, scoreDelta, v22Nodes: baseline.nodes, v23Nodes: candidate.nodes, nodesChangePercent: Number(((candidate.nodes - baseline.nodes) / Math.max(1, baseline.nodes) * 100).toFixed(1)), v22MedianMs: Number(baseline.medianMs.toFixed(2)), v23MedianMs: Number(candidate.medianMs.toFixed(2)) }; // מחזיר השוואה מבודדת של המנועים.
}); // מסיים השוואת חיפוש קר בכל העמדות.
const positionResults = positions.map((item) => measurePosition(api22, api23, item.name, item.fen, item.humanMove)); // בודק כל עמדה בנפרד עם חישוב מקדים.
const fullGame = runFullGame(api22, api23); // מפעיל משחק מלא בין שני הצדדים.
const report = { coldComparisons, positions: positionResults, fullGame }; // מרכז השוואה קרה, עמדות Ponder ומשחק מלא בדוח אחד.
console.log(JSON.stringify(report, null, 2)); // מדפיס דוח מלא.
assert.ok(fullGame.completed, "המשחק לא הגיע לסיום תקני בתוך 80 מהלכים"); // דורש משחק מלא עד מט, פט או תיקו אוטומטי.
assert.ok(fullGame.cacheHits >= 3, "במשחק המלא לא נעשה שימוש מספק במטמון"); // מוודא שהחישוב המקדים שימש בפועל.
const checkPosition = positionResults.find((item) => item.name === "מהלך שח שמקבל עדיפות"); // שולף את תוצאת העמדה שבה המהלך המועדף נותן שח.
assert.ok(checkPosition && checkPosition.preferredWasPrepared, "המהלך c2e4 שנותן שח לא הוכן מראש למרות הקדימות הטקטית"); // דורש שהמהלך הכופה יימצא במטמון ולא יוחלף במהלך חלופי.
