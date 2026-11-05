"use strict"; // מפעיל מצב קפדני כדי ששגיאות בבדיקת האבחון עצמה לא יוסתרו.

const assert = require("node:assert/strict"); // מאמת שמצאנו את קובץ המשחק ואת בלוק JavaScript.
const fs = require("node:fs"); // קורא את קובץ המשחק ושומר דוח מפורט.
const os = require("node:os"); // יוצר קבצים זמניים מחוץ לפרויקט.
const path = require("node:path"); // בונה נתיבים תקינים בכל מערכת הפעלה.
const ts = require("typescript"); // מפעיל את אותו מנוע TypeScript שמייצר אבחוני IntelliSense.

const root = path.join(__dirname, ".."); // מזהה את תיקיית השורש של המאגר.
const htmlPath = path.join(root, "dist", "AI-STANDALONE-CHESS-V24-WITH-PONDER.html"); // מצביע על קובץ המשחק שאותו בודקים.
const html = fs.readFileSync(htmlPath, "utf8"); // קורא את קובץ ה-HTML כפי שהוא שמור בענף.
const scriptBlocks = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)); // מאתר את כל תגיות script ולא מניח שהראשונה היא מנוע המשחק.
const scriptBlock = scriptBlocks.find((match) => /class\s+ChessPosition/.test(match[1]) && /ChessSearchEngine/.test(match[1])); // בוחר את הבלוק שמכיל בפועל את מנוע השחמט.
assert.ok(scriptBlock, "לא נמצא בלוק JavaScript שמכיל את ChessPosition ואת ChessSearchEngine"); // עוצר אם לא חולץ קוד המנוע הנכון.
const source = scriptBlock[1]; // שומר את קוד המנוע ללא תגיות HTML.
const report = { typescriptVersion: ts.version, sourceLines: source.split(/\r?\n/).length, htmlPath, modes: [] }; // מכין דוח עם גרסת המהדר ומספר שורות המקור.

function summarizeDiagnostics(diagnostics, filePath) { // ממיר אבחונים לרשומות קריאות ומקבץ הודעות זהות.
    const entries = diagnostics.map((diagnostic) => { // עובר על כל הודעת מהדר בנפרד.
        const location = diagnostic.file && diagnostic.start !== undefined ? diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start) : null; // מאתר את השורה והעמודה בקובץ המקור.
        const sourceLine = location && diagnostic.file ? diagnostic.file.text.split(/\r?\n/)[location.line] : ""; // שומר את שורת הקוד שעליה TypeScript מתלונן.
        return { code: diagnostic.code, line: location ? location.line + 1 : null, column: location ? location.character + 1 : null, message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"), sourceLine: sourceLine.trim() }; // מחזיר אבחון יחיד עם הקשר.
    }); // מסיים המרה של כל ההודעות.
    const groups = new Map(); // יוצר אוסף לקיבוץ הודעות חוזרות.
    for (const entry of entries) { // עובר על כל אבחון בנפרד כדי לא לאבד אף הודעה.
        const key = "TS" + entry.code + " | " + entry.message; // מזהה קבוצה לפי קוד השגיאה וההודעה המלאה.
        if (!groups.has(key)) groups.set(key, { key, code: entry.code, message: entry.message, count: 0, examples: [] }); // יוצר קבוצה רק בהופעה הראשונה.
        const group = groups.get(key); // מקבל את הקבוצה שאליה שייכת ההודעה.
        group.count += 1; // מגדיל את מספר ההודעות הזהות.
        if (group.examples.length < 8) group.examples.push({ line: entry.line, column: entry.column, sourceLine: entry.sourceLine }); // שומר עד שמונה מופעים כדי לאפשר בדיקת מקור ידנית.
    } // מסיים קיבוץ הודעות.
    return { total: entries.length, byCode: Object.fromEntries([...entries.reduce((counts, item) => counts.set(item.code, (counts.get(item.code) || 0) + 1), new Map()).entries()].sort((a, b) => a[0] - b[0])), groups: [...groups.values()].sort((a, b) => b.count - a.count || a.code - b.code), diagnostics: entries }; // מחזיר גם סיכום וגם רשימה מלאה של כל הודעה.
} // מסיים סיכום האבחונים.

function runMode(label, extension, settings) { // מריץ את אותו קוד פעם כ-JavaScript ופעם כ-TypeScript לפי הגדרות שונות.
    const tempPath = path.join(os.tmpdir(), "chess-v24-" + label + "." + extension); // מקצה לקוד קובץ זמני עם סיומת מתאימה.
    fs.writeFileSync(tempPath, source, "utf8"); // שומר את אותו קוד בדיוק בלי לשנות שורה אחת.
    const options = { target: ts.ScriptTarget.ES2022, lib: ["lib.es2022.d.ts", "lib.dom.d.ts"], noEmit: true, skipLibCheck: true, types: [], module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10, ...settings }; // מגדיר ספריות דפדפן ושפה ומונע יצירת קבצי פלט.
    const program = ts.createProgram([tempPath], options); // יוצר תוכנית TypeScript עבור קובץ הבדיקה היחיד.
    const diagnostics = ts.getPreEmitDiagnostics(program).filter((item) => !item.file || path.resolve(item.file.fileName) === path.resolve(tempPath)); // אוסף את כל האבחונים השייכים לקוד המשחק.
    const summary = summarizeDiagnostics(diagnostics, tempPath); // מקבץ את התוצאות לפי קוד והודעה.
    report.modes.push({ label, extension, options: { allowJs: options.allowJs ?? false, checkJs: options.checkJs ?? false, strict: options.strict ?? false, noImplicitAny: options.noImplicitAny ?? false, types: options.types }, ...summary }); // מוסיף את תוצאות המצב לדוח הכולל.
    fs.unlinkSync(tempPath); // מוחק את קובץ הבדיקה הזמני כדי שלא יישאר זבל במחשב.
} // מסיים הרצת מצב בדיקה.

runMode("javascript-checkjs", "js", { allowJs: true, checkJs: true, strict: false, noImplicitAny: false }); // בודק JavaScript עם בדיקות טיפוסים, בלי מצב מחמיר.
runMode("javascript-strict", "js", { allowJs: true, checkJs: true, strict: true, noImplicitAny: true }); // בודק JavaScript עם כללי strict.
runMode("typescript-strict", "ts", { strict: true, noImplicitAny: true }); // בודק את אותו טקסט כאילו סיומת הקובץ היא TS, כדי להמחיש את ההבדל.
runMode("typescript-no-strict", "ts", { strict: false, noImplicitAny: false }); // בודק TypeScript בלי strict כדי להפריד בין שגיאות בסיסיות לשגיאות strict.

const reportPath = path.join(root, "typescript-audit-report.json"); // קובע את שם דוח האבחונים המלא.
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8"); // שומר כל הודעה, שורה, קוד, טקסט וקיבוץ בקובץ JSON.
console.log("גרסת TypeScript: " + report.typescriptVersion); // מדווח איזו גרסת מהדר הריצה את הבדיקה.
console.log("מספר שורות בבלוק המנוע: " + report.sourceLines); // מדווח כמה שורות JavaScript נבדקו.
for (const mode of report.modes) { // מדפיס סיכום נפרד לכל אופן ניתוח.
    console.log("\n=== " + mode.label + " ==="); // פותח כותרת ברורה למצב הבדיקה.
    console.log("סה״כ אבחונים: " + mode.total); // מדפיס את מספר ההודעות הכולל.
    console.log("לפי קוד: " + JSON.stringify(mode.byCode)); // מדפיס ספירה מדויקת לפי קוד TS.
    for (const group of mode.groups) console.log(JSON.stringify({ code: group.code, count: group.count, message: group.message, examples: group.examples })); // מדפיס כל קבוצת הודעות עם שורות מקור לדוגמה.
} // מסיים דיווח לפי מצבי בדיקה.
console.log("\nנשמר דוח מלא: " + reportPath); // מציין היכן נשמרה הרשימה המלאה של כל האבחונים.
