"use strict";
// =====================================================================
// ai.js — THE COMPUTER PLAYER
// =====================================================================
// Uses the rules from chess-rules.js to look ahead and pick a move.
//
// Main ideas (each one is a function below):
//   1. evaluate()     — give a position a score (material + piece placement)
//   2. alphaBeta()    — look several moves ahead (minimax with alpha-beta pruning)
//   3. quiescence()   — follow captures and legal check evasions at the end of the search so we
//                       don't stop in the middle of an exchange
//   4. orderMoves()   — try captures first, which makes alpha-beta prune more
//   5. findBestMove() — "iterative deepening": search depth 1, 2, 3, ... until
//                       the time runs out, and keep the last finished answer
//
// Scores use the "negamax" convention: a score is always from the point
// of view of the side to move. Positive = good for the player whose turn it is.
// So when we look at the opponent's reply we flip the sign: -score.
// =====================================================================
//
// ---------------------------------------------------------------------
// הסבר בעברית — מבוא לקובץ
// ---------------------------------------------------------------------
// תלמידים, כאן גר "המוח" של המחשב. איך מחשב משחק שחמט? הוא לא
// "מבין" שחמט כמו בן אדם. הוא עושה שני דברים פשוטים, הרבה מאוד פעמים:
//
//   1. הערכה — נותן ציון לעמדה: כמה כלים יש לכל צד, וכמה הם ממוקמים טוב.
//   2. חיפוש — מנסה מהלך, ואז את כל התשובות של היריב, ואז את כל
//      התשובות שלו לתשובות... וכך הלאה כמה צעדים קדימה. בסוף הוא
//      בוחר את המהלך שמוביל לציון הטוב ביותר, בהנחה שהיריב תמיד
//      משחק את המהלך הכי טוב בשבילו.
//
// מוסכמת "נגהמקס" (negamax): הציון תמיד נמדד מנקודת המבט של מי
// שתורו. ציון חיובי = טוב לי. כשאני מסתכל על תשובת היריב, מה שטוב
// לו רע לי — ולכן הופכים את הסימן (מינוס). כך אפשר לכתוב פונקציה
// אחת לשני הצדדים, במקום פונקציה נפרדת ל"מקסימום" ול"מינימום".
// =====================================================================

// הסבר: ערך כל כלי ב"נקודות". רגלי = 100, ולכן פרש שווה בערך 3 רגלים,
// צריח 5, ומלכה 9. למלך ערך 0 כי הוא אף פעם לא נאכל באמת (מט מטופל בנפרד).
const PIECE_VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
// הסבר: ציון ענק שמייצג מט. הוא הרבה יותר גדול מכל ציון חומרי אפשרי,
// כך שמט תמיד "מנצח" כל יתרון בכלים.
const MATE_SCORE = 100000;
// הסבר: העומק המקסימלי שהחיפוש ינסה להגיע אליו (בפועל הזמן ייגמר קודם).
const MAX_DEPTH = 20;

// Thrown when the time limit is reached, to stop the search immediately.
// הסבר: "שגיאה" מיוחדת שאנחנו זורקים כשנגמר הזמן. החיפוש הוא רקורסיבי
// ועמוק מאוד, וזריקת שגיאה היא הדרך הכי מהירה "לקפוץ החוצה" מכל
// הרמות בבת אחת, עד לפונקציה findBestMove שתופסת אותה.
const TIME_UP = new Error("time up");

// ---------------------------------------------------------------------
// 1. Evaluation
// הערכה — איך נותנים ציון לעמדה בלי לחפש קדימה.
// ---------------------------------------------------------------------

/** 0 for a corner square up to 6 for the four center squares. */
// הסבר: כמה המשבצת "מרכזית"? המרכז של הלוח הוא בנקודה 3.5 (בין שורה
// 3 ל-4, ובין עמודה 3 ל-4). מחשבים את המרחק מהמרכז — בשורות ובעמודות —
// ומחסירים מ-7. כך:
//   • פינה (0,0): מרחק 3.5 + 3.5 = 7 → ציון 0.
//   • משבצת מרכזית (3,3): מרחק 0.5 + 0.5 = 1 → ציון 6.
// ככל שקרובים יותר למרכז — הציון גבוה יותר.
function centrality(row, col) {
  return 7 - (Math.abs(3.5 - row) + Math.abs(3.5 - col));
}

/** Score contributed by one piece, including its color and placement. */
// הסבר: מקבלת את הכלי עצמו (למשל "N" או "n") ואת מיקומו.
// אות גדולה מייצגת לבן ואות קטנה מייצגת שחור.
// הפונקציה מחשבת את ערך הכלי ואת בונוס המיקום, ואז מחזירה
// ציון חיובי לכלי לבן וציון שלילי לכלי שחור.
// כך אין צורך להעביר בנפרד סוג וצבע או לחשב אותם ב-evaluate().
function pieceScore(piece, row, col) {
  const type = piece.toUpperCase();
  const isWhite = piece === type;

  let score = PIECE_VALUES[type];

  if (type === "N") {
    score += centrality(row, col) * 4; // לפרש יש בונוס גדול על מרכזיות.
  } else if (type === "B") {
    score += centrality(row, col) * 2; // לרץ יש בונוס קטן יותר.
  } else if (type === "P") {
    const rowsAdvanced = isWhite ? 6 - row : row - 1;
    score += rowsAdvanced * 7 + centrality(row, col);
  }

  return isWhite ? score : -score;
}

/** Score of the position from the side to move's point of view. */
// הסבר: פונקציית ההערכה הראשית. עוברים על כל המשבצות, ולכל כלי
// pieceScore() מחשבת לכל כלי את ערכו ואת בונוס המיקום שלו,
// ומחזירה סימן חיובי ללבן ושלילי לשחור.
// כך מקבלים ציון "מנקודת המבט של הלבן" (חיובי = טוב ללבן).
// בסוף, לפי מוסכמת הנגהמקס: אם תור השחור — הופכים את הסימן, כדי
// שהציון יהיה תמיד מנקודת המבט של מי שתורו.
function evaluate(position) {
  let whiteScore = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = position.board[row][col];
      if (!piece) continue;
      whiteScore += pieceScore(piece, row, col);
    }
  }
  return position.turn === "w" ? whiteScore : -whiteScore;
}

// ---------------------------------------------------------------------
// 4. Move ordering
// Alpha-beta is fastest when good moves are tried first. A simple rule:
// capture the most valuable piece with the least valuable attacker
// (called MVV-LVA: "Most Valuable Victim, Least Valuable Attacker").
//
// הסבר: סידור מהלכים. אלפא-בטא (שנלמד בהמשך) חוסך הרבה יותר עבודה
// כשהוא בודק את המהלכים הטובים קודם. כלל אצבע פשוט: הכאות הן לרוב
// מהלכים טובים, ועדיף "לאכול את הקורבן היקר ביותר בעזרת התוקף הזול
// ביותר". למשל: רגלי שאוכל מלכה — מצוין! מלכה שאוכלת רגלי — פחות.
// ---------------------------------------------------------------------

// הסבר: נותנת לכל מהלך "ציון סידור" (לא ציון של העמדה, רק לקביעת הסדר):
//   • אם יש הכאה: 10 כפול ערך הקורבן, פחות ערך התוקף.
//     הכפל ב-10 מבטיח שהקורבן הוא הגורם החשוב, והתוקף רק "שובר שוויון".
//   • אם יש הכתרה: מוסיפים את ערך הכלי החדש.
//   • מהלך שקט רגיל: ציון 0 (ייבדק בסוף).
function moveOrderScore(position, move) {
  let score = 0;
  const victim = position.board[move.toRow][move.toCol];
  if (victim) {
    const attacker = position.board[move.fromRow][move.fromCol];
    score += 10 * PIECE_VALUES[typeOf(victim)] - PIECE_VALUES[typeOf(attacker)];
  }
  if (move.promotion) score += PIECE_VALUES[move.promotion];
  return score;
}

// הסבר: ממיינת את רשימת המהלכים מהציון הגבוה לנמוך, בשלושה צעדים:
//   1. map — עוטפים כל מהלך באובייקט שמכיל גם את הציון שלו.
//   2. sort — ממיינים לפי הציון, מהגבוה לנמוך (b - a).
//   3. map — מוציאים בחזרה רק את המהלכים עצמם.
// (כך מחשבים את הציון פעם אחת לכל מהלך, ולא בכל השוואה של המיון.)
function orderMoves(position, moves) {
  return moves
    .map(move => ({ move, score: moveOrderScore(position, move) }))
    .sort((a, b) => b.score - a.score)
    .map(item => item.move);
}

// ---------------------------------------------------------------------
// Time control: checked every 1000 positions, not every time,
// because reading the clock is relatively slow.
// ---------------------------------------------------------------------

// הסבר: בכל פעם שהחיפוש מגיע לעמדה חדשה ("צומת"), סופרים אותה.
// כל 1000 צמתים מסתכלים בשעון: אם עבר הזמן — זורקים TIME_UP.
// למה לא לבדוק כל פעם? כי קריאת השעון יחסית איטית, ואנחנו בודקים
// מאות אלפי עמדות. בדיקה פעם ב-1000 מספיק מדויקת וחוסכת זמן.
function countNodeAndCheckTime(search) {
  search.nodes++;
  if (search.nodes % 1000 === 0 && Date.now() >= search.deadline) throw TIME_UP;
}

// ---------------------------------------------------------------------
// 3. Quiescence search — only captures, until the position is "quiet".
// חיפוש "שקט" — ממשיכים לבדוק רק הכאות, עד שהעמדה נרגעת.
// ---------------------------------------------------------------------

// הסבר: למה צריך את זה? דמיינו שהחיפוש נעצר בדיוק אחרי שהמלכה שלנו
// אכלה רגלי. הציון ייראה מצוין — אבל אולי בתור הבא היריב אוכל את
// המלכה! זו "בעיית האופק": המחשב לא רואה מה שקורה מעבר לעומק שלו.
// הפתרון: בסוף החיפוש הרגיל, ממשיכים לבדוק רק הכאות, עד שאין יותר
// הכאות מעניינות — ורק אז סומכים על פונקציית ההערכה.
//
// "עמידה במקום" (stand pat): לשחקן תמיד מותר לא להכות. לכן הציון
// הנוכחי הוא "רצפה" — הוא לפחות יכול לקבל אותו.
//   • אם הציון הזה כבר גבוה מ-beta — היריב לא ייתן לנו להגיע לכאן,
//     אז אפשר לעצור מיד.
//   • אם הוא טוב מ-alpha — מעדכנים את alpha.
// אחר כך מנסים כל הכאה (מסודרות — הטובות קודם), ובודקים רקורסיבית
// מה קורה אחריה, עם היפוך סימן והיפוך החלון (-beta, -alpha) לפי נגהמקס.
function quiescence(position, alpha, beta, ply, search) {
  countNodeAndCheckTime(search);

  const inCheck = isInCheck(position);

  if (!inCheck) {
    // Stand pat: כשאין שח, אפשר להניח שלא נבצע הכאה כרגע.
    const standPat = evaluate(position);
    if (standPat >= beta) return standPat;
    if (standPat > alpha) alpha = standPat;
  }

  // חשוב: מייצרים וממיינים מהלכים רק אחרי בדיקת stand pat.
  // כך, אם הציון כבר חותך את החיפוש, לא מבזבזים זמן על יצירת מהלכים.
  // בשח מייצרים את כל המהלכים החוקיים; אחרת רק הכאות והכתרות.
  const moves = orderMoves(
    position,
    generateLegalMoves(position, !inCheck)
  );

  // בשח: אין "עמידה במקום". חייבים לבצע מהלך חוקי כדי להציל את המלך.
  if (inCheck && moves.length === 0) return -(MATE_SCORE - ply);

  for (const move of moves) {
    const score = -quiescence(
      makeMove(position, move), -beta, -alpha, ply + 1, search
    );
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

// ---------------------------------------------------------------------
// 2. Alpha-beta search (negamax form)
//   depth = how many more half-moves to look ahead
//   alpha = the best score we are already guaranteed elsewhere
//   beta  = the best score the opponent will allow us
//   If a move reaches beta, the opponent will avoid this line anyway,
//   so we can stop searching it ("beta cut-off").
//   ply   = distance from the root, used to prefer faster checkmates
// ---------------------------------------------------------------------

// הסבר: זה לב המחשב — חיפוש אלפא-בטא. נבין אותו בעזרת דוגמה:
//
// נניח שבדקתי מהלך A ומצאתי שהוא מבטיח לי ציון 5 (זה alpha — "הכי טוב
// שכבר מובטח לי"). עכשיו אני בודק מהלך B, ומגלה שליריב יש תשובה
// שמורידה אותי ל-3. האם אני צריך לבדוק את שאר התשובות של היריב
// למהלך B? לא! כבר ברור ש-B גרוע מ-A, כי היריב יכול להוריד אותי
// לפחות ל-3. אז מפסיקים לבדוק את B — זה "גיזום" (חיתוך).
//
// beta הוא הצד השני: "הכי טוב שהיריב יסכים לתת לי". אם מצאתי מהלך
// שנותן לי יותר מ-beta — היריב פשוט לא ייכנס לקו הזה, אז אין טעם
// להמשיך לחפש בו (beta cut-off).
//
// שלבי הפונקציה:
//   1. סופרים צומת ובודקים זמן.
//   2. אם הגענו לעומק 0 — עוברים לחיפוש השקט (רק הכאות).
//   3. אם אין מהלכים חוקיים: אם אנחנו בשח — זה מט (ציון נוראי);
//      אחרת — פט (תיקו, ציון 0).
//      שימו לב ל-(MATE_SCORE - ply): מט קרוב (ply קטן) גרוע יותר
//      מאשר מט רחוק. כך המחשב מעדיף לתת מט מהר ולדחות מט נגדו.
//   4. אם עברו 50 מהלכים בלי הכאה או מהלך רגלי — תיקו.
//   5. לכל מהלך (מסודר): משחקים אותו, קוראים לעצמנו רקורסיבית עם
//      עומק קטן ב-1, הופכים סימן, ומעדכנים את הציון הטוב ביותר ואת
//      alpha. אם alpha הגיע ל-beta — חותכים (break).
function alphaBeta(position, depth, alpha, beta, ply, search) {
  countNodeAndCheckTime(search);

  if (depth === 0) return quiescence(position, alpha, beta, ply, search);

  const moves = generateLegalMoves(position);
  if (moves.length === 0) {
    // No legal moves: checkmate (very bad for us) or stalemate (draw).
    return isInCheck(position) ? -(MATE_SCORE - ply) : 0;
  }
  if (position.halfmoveClock >= 100) return 0; // 50-move rule draw

  let bestScore = -Infinity;
  for (const move of orderMoves(position, moves)) {
    const score = -alphaBeta(makeMove(position, move), depth - 1, -beta, -alpha, ply + 1, search);
    if (score > bestScore) bestScore = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break; // beta cut-off
  }
  return bestScore;
}

/** Searches every root move to `depth` and returns the best one. */
// הסבר: "השורש" הוא העמדה הנוכחית על הלוח. הפונקציה הזו דומה מאוד
// ל-alphaBeta, אבל עם הבדל חשוב: היא צריכה לזכור לא רק את הציון
// הטוב ביותר, אלא גם *איזה מהלך* הוביל אליו — כי זה המהלך שהמחשב
// באמת ישחק.
// לכל מהלך אפשרי: משחקים אותו, מחפשים לעומק depth-1, הופכים סימן.
// אם הציון הכי טוב עד עכשיו — זוכרים גם את הציון וגם את המהלך.
// בשורש אין beta (אין "יריב" מעלינו שמגביל), ולכן beta הוא אינסוף.
function searchRoot(position, rootMoves, depth, search) {
  let alpha = -Infinity;
  let bestMove = rootMoves[0];
  let bestScore = -Infinity;
  for (const move of rootMoves) {
    const score = -alphaBeta(makeMove(position, move), depth - 1, -Infinity, -alpha, 1, search);
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    if (score > alpha) alpha = score;
  }
  return { move: bestMove, score: bestScore };
}

// ---------------------------------------------------------------------
// 5. Iterative deepening — the function the game calls.
// העמקה הדרגתית — הפונקציה שהמשחק קורא לה כשהוא רוצה מהלך מהמחשב.
// ---------------------------------------------------------------------

/**
 * Finds a move for the side to move within about `timeLimitMs` milliseconds.
 * Returns { move, depth, nodes, timeMs }; move is null if there are no legal moves.
 */
// הסבר: הבעיה: אנחנו לא יודעים מראש לאיזה עומק נספיק להגיע בזמן
// שקיבלנו. הפתרון החכם — "העמקה הדרגתית":
//   • מחפשים לעומק 1 (מהיר מאוד) ושומרים את התשובה.
//   • מחפשים לעומק 2 ושומרים את התשובה.
//   • עומק 3, 4, 5... וכן הלאה.
//   • כשהזמן נגמר באמצע עומק כלשהו — זורקים את החיפוש החלקי
//     ומשתמשים בתשובה של העומק האחרון שהסתיים במלואו.
//
// "אבל זה בזבוז — אנחנו מחפשים שוב ושוב!" — לא ממש. כל עומק לוקח
// בערך פי כמה מהקודם, אז העמקים הקודמים הם רק חלק קטן מהזמן.
// ובונוס: המהלך הטוב ביותר מהעומק הקודם נבדק ראשון בעומק הבא, וזה
// משפר מאוד את הגיזום של אלפא-בטא.
//
// עוד פרטים:
//   • אם אין מהלכים חוקיים בכלל — מחזירים move: null.
//   • אם מצאנו מט כפוי — אין טעם לחפש עמוק יותר, עוצרים.
//   • try/catch: תופסים את TIME_UP. כל שגיאה אחרת היא באג אמיתי,
//     ולכן זורקים אותה הלאה.
// בסוף מחזירים את המהלך, העומק שהושלם, מספר העמדות שנבדקו, והזמן.
function findBestMove(position, timeLimitMs) {
  const startTime = Date.now();
  const search = { deadline: startTime + timeLimitMs, nodes: 0 };

  let rootMoves = orderMoves(position, generateLegalMoves(position));
  if (rootMoves.length === 0) return { move: null, depth: 0, nodes: 0, timeMs: 0 };

  let bestMove = rootMoves[0]; // fallback if not even depth 1 finishes
  let completedDepth = 0;

  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    try {
      const result = searchRoot(position, rootMoves, depth, search);
      bestMove = result.move;
      completedDepth = depth;
      // Search the best move first next time: it helps pruning a lot.
      rootMoves = [bestMove, ...rootMoves.filter(move => move !== bestMove)];
      if (Math.abs(result.score) > MATE_SCORE - 1000) break; // found a forced mate
    } catch (error) {
      if (error === TIME_UP) break; // keep the result of the last finished depth
      throw error;
    }
  }

  return { move: bestMove, depth: completedDepth, nodes: search.nodes, timeMs: Date.now() - startTime };
}