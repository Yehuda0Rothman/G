"use strict"; // מפעיל מצב קפדני כדי לזהות טעויות בקוד הבדיקות.

/* // פותח תיעוד קצר של סביבת הבדיקה.
 * הקובץ משווה בין גרסה 14 לגרסה 15: // מסביר מה נבדק.
 * אותה עמדה ואותו עומק חייבים להחזיר אותם מהלכים, ציונים ומספר צמתים. // מגדיר תנאי לשמירת התנהגות המנוע.
 */ // מסיים את התיעוד.

const fs = require("node:fs"); // מאפשר לקרוא את קובצי המשחק מהמאגר.
const vm = require("node:vm"); // מריץ את קוד המשחק בסביבה מבודדת בלי להפעיל ממשק דפדפן.
const { performance } = require("node:perf_hooks"); // מספק שעון מדויק למדידת זמני בדיקה.
const assert = require("node:assert/strict"); // מספק בדיקות שעוצרות את הריצה כאשר תנאי נכשל.
const path = require("node:path"); // מאפשר לבנות נתיבי קבצים באופן תקין.

function loadGame(fileName) { // קורא קובץ HTML ומחזיר את המחלקות שהמשחק מייצא לבדיקות.
    const html = fs.readFileSync(path.join(__dirname, "..", "dist", fileName), "utf8"); // קורא את קובץ המשחק כמחרוזת UTF-8.
    const match = html.match(/<script>([\s\S]*?)<\/script>/i); // מאתר את בלוק JavaScript היחיד שמפעיל את המשחק.
    assert.ok(match, "קובץ המשחק חייב להכיל בלוק JavaScript"); // מוודא שהקובץ לא נקטע או נשמר בלי הקוד.
    const source = match[1]; // מוציא את קוד JavaScript מתוך מסמך ה-HTML.
    new vm.Script(source, { filename: fileName }); // בודק את תחביר הקוד לפני שמריצים אותו.
    const gameModule = { exports: {} }; // יוצר אובייקט ייצוא דומה לזה של Node.js.
    const sandbox = { module: gameModule, exports: gameModule.exports, console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Map, Set, Uint8Array, Uint32Array, Array, Object, String, Number, Boolean, RegExp, Error, TypeError, JSON, Promise }; // מכין לסקריפט את ממשקי JavaScript הדרושים בלי ליצור document.
    vm.runInNewContext(source, sandbox, { filename: fileName, timeout: 20000 }); // מריץ את קוד המשחק ומוודא שהאתחול אינו נתקע.
    return gameModule.exports; // מחזיר את המחלקות והקבועים שהמשחק חשף לצורך בדיקות.
} // מסיים טעינת גרסת משחק.

function createPosition(api, fen) { // בונה עמדה מחוקי FEN כדי לבדוק פתיחה, אמצע משחק וסיומים.
    const parts = fen.split(" "); // מפריד את מחרוזת FEN ללוח, תור, זכויות הצרחה, יעד EP ומונים.
    const position = new api.ChessPosition(); // יוצר עמדה תקינה שאליה יוכנסו נתוני FEN.
    position.board = parts[0].split("/").map((rank) => { // מפרק כל שורה במחרוזת הלוח למערך של שמונה משבצות.
        const row = []; // מכין מערך ריק לשורה הנוכחית.
        for (const symbol of rank) { // עובר על כל תו בשורת FEN.
            if (/^[1-8]$/.test(symbol)) { // מזהה ספרה שמייצגת מספר משבצות ריקות.
                for (let count = 0; count < Number(symbol); count += 1) row.push(null); // מוסיף את מספר המשבצות הריקות המתאים.
            } else { // אם התו אינו ספרה, הוא מסמל כלי שחמט.
                row.push(symbol); // מוסיף את קוד הכלי למשבצת הנוכחית.
            } // מסיים פענוח של תו יחיד.
        } // מסיים פענוח של שורת FEN אחת.
        return row; // מחזיר שורה מלאה של שמונה משבצות.
    }); // מסיים המרה של כל שמונה השורות.
    position.turn = parts[1]; // קובע אם הלבן או השחור בתור.
    position.castling = { wK: parts[2].includes("K"), wQ: parts[2].includes("Q"), bK: parts[2].includes("k"), bQ: parts[2].includes("q") }; // מעדכן את ארבע זכויות ההצרחה מתוך FEN.
    position.enPassant = parts[3] === "-" ? null : { row: 8 - Number(parts[3][1]), col: "abcdefgh".indexOf(parts[3][0]) }; // ממיר יעד הכאה דרך הילוכו לקואורדינטות לוח.
    position.halfmoveClock = Number(parts[4]); // שומר את מספר חצאי-המהלכים מאז הכאת כלי או תנועת חייל.
    position.fullmoveNumber = Number(parts[5]); // שומר את מספר המהלך המלא במשחק.
    position._zobristValid = false; // מבקש לחשב מחדש מפתח עמדה כי הלוח הוחלף ישירות ולא באמצעות מהלך.
    return position; // מחזיר עמדה מוכנה לחיפוש ולבדיקת מהלכים.
} // מסיים יצירת עמדה מ-FEN.

function perft(position, depth) { // סופר כמה רצפי מהלכים חוקיים קיימים עד עומק נתון.
    if (depth === 0) return 1; // כל עמדה שהגיעה לעומק אפס נספרת פעם אחת.
    let nodes = 0; // מאתחל מונה של רצפי מהלכים.
    for (const move of position.generateAllLegalMoves()) { // עובר על כל מהלך חוקי של הצד שבתור.
        const child = position.clone(); // יוצר עותק כדי שהבדיקה לא תשנה את העמדה המקורית.
        child.applyMove(move); // מבצע את המהלך בעותק.
        nodes += perft(child, depth - 1); // מוסיף את כל ההמשכים החוקיים של המהלך.
    } // מסיים בדיקת כל המהלכים החוקיים.
    return nodes; // מחזיר את מספר רצפי המהלכים שנמצאו.
} // מסיים ספירת Perft.

function moveKeys(api, moves) { // ממיר מהלכים למזהים טקסטואליים אחידים לצורך השוואה בין גרסאות.
    return moves.map((move) => api.ChessSearchEngine.moveKey(move)).sort(); // ממיין את המזהים כדי לא להיות תלוי בסדר יצירת המהלכים.
} // מסיים יצירת רשימת מזהי מהלכים.

function recordTest(name, testBody, results) { // מריץ בדיקה עצמאית ושומר אם הצליחה או נכשלה.
    try { // מבודד כשל בבדיקה אחת כדי להציג תוצאה ברורה.
        testBody(); // מריץ את תנאי הבדיקה.
        results.push({ name, passed: true }); // רושם שהבדיקה עברה.
        console.log("עבר: " + name); // מציג למערכת הבדיקות את התוצאה.
    } catch (error) { // תופס שגיאה בלי להסתיר את שם הבדיקה.
        results.push({ name, passed: false, error: error.message }); // שומר את סיבת הכשל.
        console.error("נכשל: " + name + " — " + error.message); // מציג את הכשל כדי ש-GitHub Actions יסביר מדוע הריצה נעצרה.
    } // מסיים טיפול בתוצאת הבדיקה.
} // מסיים מריץ בדיקות.

const v14 = loadGame("AI-STANDALONE-CHESS-LEARNING-v14.html"); // טוען את גרסת הבסיס להשוואה.
const v15 = loadGame("AI-STANDALONE-CHESS-LEARNING-v15.html"); // טוען את הגרסה החדשה.
const fixtures = [ // אוסף עמדות מגוונות שבהן נשווה את שני המנועים.
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", // עמדת פתיחה רגילה עם כל הכלים.
    "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", // עמדת Kiwipete שמכילה הצרחות, ריתוקים ומהלכים טקטיים.
    "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", // סיום חיילים עם הכאה אפשרית דרך הילוכו.
    "1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1", // עמדה שבה חייל לבן יכול להכתיר תוך התחשבות בהכאה.
    "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 7" // עמדה פתוחה יחסית עם כלים רבים ואפשרויות תנועה.
]; // מסיים את רשימת עמדות הבדיקה.

const results = []; // מכין מערך שיאסוף את כל תוצאות הבדיקה.

recordTest("תחביר JavaScript תקין בשתי הגרסאות", () => { // בודק ששני קובצי המשחק ניתנים לפענוח על ידי מנוע JavaScript.
    assert.ok(v14.ChessSearchEngine && v15.ChessSearchEngine, "מנוע החיפוש חייב להיות מיוצא בשתי הגרסאות"); // מוודא שהקוד נטען והמחלקה המרכזית זמינה.
}, results); // שומר את תוצאת בדיקת התחביר.

recordTest("רשימות המהלכים החוקיים זהות בשש עמדות", () => { // מוודא שהדילוג על משבצות ריקות אינו משנה חוקיות.
    for (const fen of fixtures) { // בודק כל עמדה בנפרד.
        const oldPosition = createPosition(v14, fen); // בונה את העמדה בגרסה 14.
        const newPosition = createPosition(v15, fen); // בונה את אותה עמדה בגרסה 15.
        assert.deepEqual(moveKeys(v15, newPosition.generateAllLegalMoves()), moveKeys(v14, oldPosition.generateAllLegalMoves()), "רשימת המהלכים המלאה השתנתה"); // דורש התאמה מלאה בין המהלכים.
        assert.deepEqual(moveKeys(v15, newPosition.generateAllLegalMoves(true)), moveKeys(v14, oldPosition.generateAllLegalMoves(true)), "רשימת המהלכים הטקטיים השתנתה"); // מוודא שגם מסלול ההכאות וההכתרות נשאר זהה.
    } // מסיים מעבר על עמדות הבדיקה.
}, results); // שומר את תוצאת בדיקת חוקיות המהלכים.

recordTest("Perft בפתיחה ובעמדת Kiwipete", () => { // בודק את כמות רצפי המהלכים התקנית ואת תקינות החוקים לאחר השינוי.
    const openingOld = createPosition(v14, fixtures[0]); // בונה פתיחה עבור גרסת הבסיס.
    const openingNew = createPosition(v15, fixtures[0]); // בונה פתיחה עבור הגרסה החדשה.
    assert.deepEqual([1, 2, 3, 4].map((depth) => perft(openingNew.clone(), depth)), [20, 400, 8902, 197281], "ספירת Perft בפתיחה אינה תקנית"); // בודק את ארבע תוצאות הייחוס של עמדת הפתיחה.
    assert.deepEqual([1, 2, 3, 4].map((depth) => perft(openingNew.clone(), depth)), [1, 2, 3, 4].map((depth) => perft(openingOld.clone(), depth)), "Perft השתנה בין הגרסאות"); // מוודא שאין שינוי במספר המהלכים.
    const kiwipeteOld = createPosition(v14, fixtures[1]); // בונה את עמדת Kiwipete בגרסת הבסיס.
    const kiwipeteNew = createPosition(v15, fixtures[1]); // בונה את אותה עמדה בגרסה החדשה.
    assert.deepEqual([1, 2, 3].map((depth) => perft(kiwipeteNew.clone(), depth)), [48, 2039, 97862], "ספירת Perft ב-Kiwipete אינה תקנית"); // בודק תוצאות ייחוס של עמדה מורכבת.
    assert.deepEqual([1, 2, 3].map((depth) => perft(kiwipeteNew.clone(), depth)), [1, 2, 3].map((depth) => perft(kiwipeteOld.clone(), depth)), "Perft של Kiwipete השתנה"); // מוודא שהחוקים נשארו זהים.
}, results); // שומר את תוצאת בדיקת Perft.

recordTest("סדר המהלכים זהה למיון הישן בכל עמדות הבדיקה", () => { // מוודא שמיון יציב אינו משנה מהלכים בעלי ציון זהה.
    for (const fen of fixtures) { // משווה סדרים בכל עמדה.
        const oldPosition = createPosition(v14, fen); // יוצר עמדה למיון הישן.
        const newPosition = createPosition(v15, fen); // יוצר עמדה למיון החדש.
        const oldEngine = new v14.ChessSearchEngine(2); // יוצר מנוע בסיס.
        const newEngine = new v15.ChessSearchEngine(2); // יוצר מנוע חדש.
        const oldMoves = oldPosition.generateAllLegalMoves(); // מפיק את רשימת המהלכים של הבסיס.
        const newMoves = newPosition.generateAllLegalMoves(); // מפיק את רשימת המהלכים של הגרסה החדשה.
        const oldOrder = oldEngine.orderedMoves(oldPosition, oldMoves, null, 0).map((move) => v14.ChessSearchEngine.moveKey(move)); // שומר את סדר המיון הישן.
        const newOrder = newEngine.orderedMoves(newPosition, newMoves, null, 0).map((move) => v15.ChessSearchEngine.moveKey(move)); // שומר את סדר המיון החדש.
        assert.deepEqual(newOrder, oldOrder, "סדר הבדיקה השתנה בעמדה " + fen); // דורש אותו סדר מדויק, כולל שוויון בציונים.
    } // מסיים השוואת סדרי מהלכים.
}, results); // שומר את תוצאת בדיקת המיון.

recordTest("בחירת מהלך, ציון ומספר צמתים נשארים זהים", () => { // מוודא שאופטימיזציית המיון משנה זמן בלבד ולא את תוצאת החיפוש.
    for (const fen of fixtures.slice(0, 4)) { // בודק פתיחה, אמצע משחק ושלוש עמדות טקטיות.
        const oldPosition = createPosition(v14, fen); // יוצר עמדה לגרסת הבסיס.
        const newPosition = createPosition(v15, fen); // יוצר עמדה לגרסה החדשה.
        const oldEngine = new v14.ChessSearchEngine(3); // קובע עומק חיפוש זהה בשתי הגרסאות.
        const newEngine = new v15.ChessSearchEngine(3); // יוצר מנוע מקביל באותו עומק.
        const oldResult = oldEngine.search(oldPosition); // מריץ חיפוש מלא בגרסה הישנה.
        const newResult = newEngine.search(newPosition); // מריץ חיפוש זהה בגרסה החדשה.
        const oldMove = oldResult[0] ? v14.ChessSearchEngine.moveKey(oldResult[0]) : null; // ממיר את המהלך הישן למזהה להשוואה.
        const newMove = newResult[0] ? v15.ChessSearchEngine.moveKey(newResult[0]) : null; // ממיר את המהלך החדש למזהה להשוואה.
        assert.equal(newMove, oldMove, "המהלך הנבחר השתנה בעמדה " + fen); // דורש בחירת אותו מהלך.
        assert.equal(newResult[1], oldResult[1], "ציון החיפוש השתנה בעמדה " + fen); // דורש אותו ציון.
        assert.equal(newResult[2], oldResult[2], "עומק החיפוש שהושלם השתנה"); // דורש אותו עומק שהושלם.
        assert.equal(newResult[3], oldResult[3], "מספר צמתי החיפוש השתנה"); // דורש שאותו מספר עמדות נבדקו.
    } // מסיים השוואת תוצאות חיפוש.
}, results); // שומר את תוצאת בדיקת החיפוש.

function oldInsertionSort(items) { // מממש את שיטת המיון הישנה רק לצורך השוואת ביצועים.
    const ordered = items.slice(); // מעתיק את הרשימה כדי לא לשנות את נתוני הבדיקה.
    for (let index = 1; index < ordered.length; index += 1) { // מתחיל מהפריט השני ומכניס כל פריט למקומו.
        const current = ordered[index]; // שומר בצד את הפריט שמכניסים כעת.
        let previous = index - 1; // מתחיל להשוות לפריט שמופיע לפניו.
        while (previous >= 0 && ordered[previous].score < current.score) { // מזיז ימינה רק פריטים שקיבלו ציון נמוך יותר.
            ordered[previous + 1] = ordered[previous]; // מפנה מקום לפריט החדש.
            previous -= 1; // ממשיך להשוות לפריט הקודם ברשימה.
        } // מסיים את הזזת הפריטים בעלי ציון נמוך יותר.
        ordered[previous + 1] = current; // מכניס את הפריט במקום המתאים ושומר על סדר הפריטים בעלי ציון זהה.
    } // מסיים מיון של כל הרשימה.
    return ordered; // מחזיר את הרשימה הממוינת.
} // מסיים מיון הכנסה לצורך השוואה.

function newNativeSort(items) { // מממש את דרך המיון החדשה על רשימת ציונים.
    return items.slice().sort((first, second) => second.score - first.score); // משתמש במיון המובנה, היציב, של JavaScript.
} // מסיים מיון מובנה לצורך השוואה.

recordTest("המיון החדש שומר על סדר שוויון בכל גדלי הרשימות", () => { // בודק שמיון המובנה שומר את הסדר המקורי כשציונים שווים.
    for (const size of [8, 12, 16, 24, 40, 60]) { // בודק גם רשימות קצרות וגם רשימות גדולות.
        const items = Array.from({ length: size }, (_, index) => ({ id: index, score: (index * 7919 + 43) % 17 })); // יוצר ציונים שחוזרים בכוונה כדי לבדוק שוויון.
        const oldOrder = oldInsertionSort(items).map((item) => item.id); // שומר את סדר המיון הישן.
        const newOrder = newNativeSort(items).map((item) => item.id); // שומר את סדר המיון החדש.
        assert.deepEqual(newOrder, oldOrder, "מיון שוויון נכשל ברשימה בגודל " + size); // דורש תוצאה זהה לחלוטין.
    } // מסיים בדיקת כל גדלי הרשימות.
}, results); // שומר את תוצאת בדיקת היציבות.

function median(values) { // מחשב חציון כדי לצמצם השפעת הרצה מהירה או איטית במיוחד.
    const sorted = values.slice().sort((first, second) => first - second); // מעתיק וממיין את זמני המדידה מהקטן לגדול.
    return sorted[Math.floor(sorted.length / 2)]; // מחזיר את הערך האמצעי.
} // מסיים חישוב חציון.

function measureSortBenchmarks() { // מודד את שני המיונים על רשימות בגדלים שונים בלי להוסיף תנאי הצלחה תלוי חומרה.
    const report = []; // מכין דוח זמני מדידה.
    for (const size of [12, 20, 24, 40, 60]) { // בוחר גדלים שמתאימים לרשימות מהלכים אפשריות בשחמט.
        const items = Array.from({ length: size }, (_, index) => ({ score: (index * 7919 + 43) % 997 })); // יוצר נתוני ציונים קבועים כדי לאפשר השוואה הוגנת.
        const oldTimes = []; // שומר זמני מיון הכנסה.
        const newTimes = []; // שומר זמני מיון מובנה.
        const repetitions = 12000; // מריץ כל שיטה פעמים רבות כדי לצמצם רעש במדידה.
        for (let trial = 0; trial < 5; trial += 1) { // חוזר על המדידה חמש פעמים כדי לחשב חציון.
            let started = performance.now(); // שומר את זמן תחילת המדידה הישנה.
            for (let repeat = 0; repeat < repetitions; repeat += 1) oldInsertionSort(items); // מודד את מיון ההכנסה על אותה רשימה.
            oldTimes.push(performance.now() - started); // שומר את זמן המיון הישן.
            started = performance.now(); // מאתחל את תחילת מדידת המיון החדש.
            for (let repeat = 0; repeat < repetitions; repeat += 1) newNativeSort(items); // מודד את המיון המובנה על אותה רשימה.
            newTimes.push(performance.now() - started); // שומר את זמן המיון החדש.
        } // מסיים חמש הרצות לכל שיטה.
        const oldMedian = median(oldTimes); // מחשב חציון של זמן המיון הישן.
        const newMedian = median(newTimes); // מחשב חציון של זמן המיון החדש.
        const improvement = (1 - newMedian / oldMedian) * 100; // מחשב בכמה אחוזים התקצר זמן המיון.
        report.push({ moves: size, oldMs: Number(oldMedian.toFixed(2)), newMs: Number(newMedian.toFixed(2)), improvementPercent: Number(improvement.toFixed(1)) }); // מוסיף שורה מסודרת לדוח המדידה.
    } // מסיים מדידת כל גדלי הרשימות.
    console.log("מדידת מיון מקומית: " + JSON.stringify(report)); // מציג את התוצאות בלי לטעון שהן מייצגות כל מחשב.
} // מסיים מדידת ביצועים.

measureSortBenchmarks(); // מריץ מדידת עזר לאחר בדיקות ההתנהגות.

const failed = results.filter((result) => !result.passed); // אוסף בדיקות שנכשלו.
console.log("סיכום: " + (results.length - failed.length) + "/" + results.length + " בדיקות עברו."); // מציג את מספר הבדיקות שעברו.
if (failed.length) process.exitCode = 1; // מחזיר קוד כשל ל-GitHub Actions אם בדיקה כלשהי נכשלה.
