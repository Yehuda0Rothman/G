# בדיקת קובצי FNaF World Update 3 (Reimagined)

תאריך בדיקה: 7 בדצמבר 2026  
מקור הקבצים: ה־Builds להורדה בעמוד Game Jolt של BendysGame15  
[עמוד המקור](https://gamejolt.com/games/FnafWorldUpdate3/488610)  
[Release במאגר הפרטי](https://github.com/Yehuda0Rothman/desktop-tutorial/releases/tag/fnaf-world-update3-builds-6)

## שיטת הבדיקה

לא הפעלתי אף קובץ EXE. בדקתי חתימות PE של Windows, אזכורים של Clickteam Fusion, חתימות נתוני המשחק PAME/PAMU, שמות פרויקט ושמות רכיבים/דמויות שמוטמעים בקבצים.

במשחקי Clickteam Fusion, קובץ EXE עשוי להכיל את ה־runtime של המנוע וגם את נתוני הפרויקט המקומפלים. פורמט נתוני המשחק משתמש בין היתר בחתימות PAME/PAMU. הנתונים כוללים את כותרת היישום, אובייקטים, מסכים/Frames, תמונות ומאגרי מדיה:
- [Clickteam → Scratch — תיאור מבנה EXE ונתוני PAME/PAMU](https://github.com/livinginanicebox/Clickteam-To-Scratch)
- [ClickWiki — Windows Runtime ו־External Files](https://clickwiki.github.io/mediawiki-archive/wiki/Windows_Runtime)

## תוצאות

### 1. Xbox Controller Patch 2 v1.2.89
קובץ: `04-fwu3r-xbox-controller-patch-2-v1.2.89.exe`  
גודל: 557,578,668 bytes (כ־557.6MB)

נמצאו:
- חתימת Clickteam Fusion: `MMFS2.dll`
- חתימות נתוני משחק: `PAME` ו־`PAMU`
- שם הפרויקט המוטמע במפורש: `FNaF World Update 3 (Reimagined) Updated MFA`
- שמות רכיבים/דמויות ותוכן כגון `Constructor Freddy 2`, `Freddy boat`, `FNaF Simulator`, `Run, Freddy, Run!`

**מסקנה:** זהו קובץ EXE של Clickteam שמכיל נתוני משחק מקומפלים של FNaF World Update 3 (Reimagined). הוא אינו רק קובץ תיקון קטן. זהו המועמד החזק ביותר להיות Build עצמאי ועדכני של המשחק. עדיין לא אומתה עצמאית שלמות כל התוכן של Part 1 או שהקובץ פועל ללא קבצים חיצוניים.

### 2. Christmas DLC Updated
קובץ: `02-fwu3r-christmas-dlc-updated.exe`  
גודל: 261,264,789 bytes (כ־261.3MB)

נמצאו:
- חתימת Clickteam Fusion: `MMFS2.dll`
- חתימות נתוני משחק: `PAME` ו־`PAMU`
- מחרוזות מוטמעות: `F.ccn`, `Freddy`, `Negative Virtua Freddy`

**מסקנה:** הקובץ מכיל נתוני אפליקציית/משחק Clickteam ותוכן של FNaF. הוא אינו רק קובץ מידע או תמונות. סביר שמדובר בבניית משחק/תוכן Christmas מעודכנת, אך לא הוכח אם היא כוללת את כל משחק הבסיס או מיועדת לעדכון התקנה קיימת.

### 3. Halloween Build Patch 1.0.3
קובץ: `01-fwu3r-halloween-build-patch-1.0.3.exe`  
גודל: 33,494,106 bytes (כ־33.5MB)

נמצאו:
- חתימת Clickteam Fusion: `MMFS2.dll`
- חתימות נתוני משחק: `PAME` ו־`PAMU`
- רכיבי runtime נוספים של Clickteam, ובהם `mmf2d3d8.dll`, `mmf2d3d9.dll`, `mmf2d3d11.dll`

לא נמצאה במחרוזות הגלויות כותרת פרויקט FNaF World או רשימת דמויות שתאפשר לזהות את מלוא התוכן.

**מסקנה:** זהו יישום Clickteam המכיל נתוני פרויקט מקומפלים. לפי השם הוא קשור לבניית Halloween, אך מהסריקה הסטטית לבדה לא ניתן לקבוע אם הוא תיקון עצמאי, משחקון/תוספת או Build מלא.

### 4. Thumbnail Renders 0.5.0
קובץ ZIP בגודל כ־17.1MB.

זהו פריט תמונות/רינדורים, לא קובץ משחק.

## מסקנה כוללת

- **Xbox Controller Patch 2 v1.2.89:** מכיל בבירור פרויקט Clickteam מקומפל בשם FNaF World Update 3 (Reimagined), עם שמות תוכן של המשחק. זהו הקובץ הראשון שכדאי לנסות כ־Build המשחק.
- **Christmas DLC Updated:** מכיל גם הוא נתוני משחק Clickteam ותוכן FNaF; לא הוכח אם הוא כולל את משחק הבסיס בשלמותו.
- **Halloween Build Patch:** מכיל נתוני Clickteam, אך סוג התוכן המדויק לא זוהה.
- **Thumbnail Renders:** אינו משחק.

לא בוצעה הרצה של הקבצים, ולא הושלמה קריאה מלאה של כל ה־Frames והנכסים. לכן ניתן לאשר שקובצי ה־EXE כוללים נתוני משחק מקומפלים; לא ניתן להבטיח שכל אחד מהם הוא משחק מלא, עצמאי וניתן להפעלה ללא קבצים נוספים.
