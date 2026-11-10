"use strict";

// ================================================================
// מנגנון הלוח של V30 – ייצוג 0x88
// ================================================================
// הלוח נשמר במערך בן 128 תאים. כל שורה תופסת 16 תאים, אבל רק 8 מהם
// הם משבצות אמיתיות. בדיקה (square & 0x88) מזהה יציאה מגבולות הלוח.
// מספר משבצת מחושב כך: שורה * 16 + טור.
//
// קידוד הכלים: 0 = ריק; 1–6 = כלים לבנים; 7–12 = כלים שחורים.
// turn: 0 = לבן, 1 = שחור. מספרי הכלים מאפשרים לחשב צבע וסוג במהירות.
//
// הקובץ אחראי על מצב הלוח, יצירת מהלכים, ביצוע/ביטול מהלכים ו-hash.
// הוא אינו מחליט איזה מהלך טוב – זו אחריות קובץ מנוע החיפוש.


// קבועי סוגי הכלים וביטי זכויות ההצרחה. Object.freeze מונע שינוי שלהם.
const X88 = Object.freeze({
  EMPTY: 0, PAWN: 1, KNIGHT: 2, BISHOP: 3, ROOK: 4, QUEEN: 5, KING: 6,
  CASTLE_WHITE_KING: 1, CASTLE_WHITE_QUEEN: 2,
  CASTLE_BLACK_KING: 4, CASTLE_BLACK_QUEEN: 8
});
// מרחקי קפיצה בייצוג 0x88: פרש, מלך, רץ וצריח.
const KNIGHT_STEPS = [-33, -31, -18, -14, 14, 18, 31, 33];
const KING_STEPS = [-17, -16, -15, -1, 1, 15, 16, 17];
const BISHOP_STEPS = [-17, -15, 15, 17];
const ROOK_STEPS = [-16, -1, 1, 16];
const QUEEN_STEPS = [...BISHOP_STEPS, ...ROOK_STEPS];
// קידום רגלי: סדר הקידומים בקידוד המהלך הוא מלכה, צריח, רץ, פרש.
const PROMOTION_TYPE = [0, X88.QUEEN, X88.ROOK, X88.BISHOP, X88.KNIGHT];
// המרה מאות FEN (P/N/B וכו') למספר הכלי הפנימי; אות קטנה = שחור.
const PIECE_CODE = Object.freeze({
  P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6,
  p: 7, n: 8, b: 9, r: 10, q: 11, k: 12
});
const PIECE_CHAR = ["", "P", "N", "B", "R", "Q", "K", "p", "n", "b", "r", "q", "k"];

// טבלת Zobrist: מספרים פסאודו-אקראיים שמאפשרים לחשב hash למצב לוח.
 // שינוי בכלי, תור, זכויות הצרחה או en-passant מעדכן את המפתח.
const ZOBRIST = (() => {
  let seed = 0x6d2b79f5;
  const next = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  };
  const pieces = new Uint32Array(128 * 13);
  for (let square = 0; square < 128; square += 1) {
    if (square & 0x88) continue;
    for (let piece = 1; piece <= 12; piece += 1) pieces[square * 13 + piece] = next();
  }
  const castling = Uint32Array.from({ length: 16 }, next);
  const enPassant = Uint32Array.from({ length: 129 }, next);
  const halfmove = Uint32Array.from({ length: 101 }, next);
  return { pieces, castling, enPassant, halfmove, side: next() };
})();

// פונקציות קטנות לפענוח קידוד כלי/מהלך ולבדיקה אם תא הוא חלק מהלוח.
function sideOf(piece) { return piece > 6 ? 1 : 0; }
function typeOf(piece) { return piece ? ((piece - 1) % 6) + 1 : 0; }
function isBoardSquare(square) { return (square & 0x88) === 0; }
// מהלך נשמר כמספר אחד: 7 ביטים למקור, 7 ליעד ו-3 לקידום.
function moveFrom(move) { return move & 0x7f; }
function moveTo(move) { return (move >>> 7) & 0x7f; }
function movePromotion(move) { return (move >>> 14) & 7; }
function encodeMove(from, to, promotion = 0) { return from | (to << 7) | (promotion << 14); }

// מחלקת מצב הלוח. כל הנתונים הדרושים לשחזור מצב משחק נשמרים כאן.
class ChessPositionX88 {
  // מקבל מחרוזת FEN, או פותח את המשחק מעמדת ההתחלה אם לא נמסרה עמדה.
  constructor(fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1") {
    // לוח 0x88: כל תא מכיל קוד כלי, ו-0 מסמן משבצת ריקה.
    this.squares = new Uint8Array(128);
    // מצב תור וזכויות: מי משחק, הצרחות, en-passant ושעוני המשחק.
    this.turn = 0;
    this.castling = 15;
    this.epSquare = -1;
    this.halfmoveClock = 0;
    this.fullmoveNumber = 1;
    // מיקום המלכים נשמר בנפרד כדי לבדוק שח בלי לחפש אותם בכל הלוח.
    this.kingSquare = new Int16Array([116, 4]);
    this.ply = 0;
    // מחסניות לשמירת המידע הדרוש לביטול מהלך רגיל או מהלך Null.
    this.undoStack = Array.from({ length: 128 }, () => ({}));
    this.nullUndoStack = Array.from({ length: 128 }, () => ({}));
    this.loadFEN(fen);
  }

  // טוען עמדה מתקן FEN: פריסת כלים, תור, הצרחות, en-passant ושעונים.
  // בסוף מחשב hash מלא כדי לוודא שמצב הזיכרון מתחיל עקבי.
  loadFEN(fen) {
    const fields = String(fen).trim().split(/\s+/);
    if (fields.length < 4) throw new Error("Invalid FEN");
    this.squares.fill(0);
    const ranks = fields[0].split("/");
    if (ranks.length !== 8) throw new Error("Invalid FEN board");
    this.kingSquare[0] = -1;
    this.kingSquare[1] = -1;
    for (let row = 0; row < 8; row += 1) {
      let file = 0;
      for (const char of ranks[row]) {
        if (char >= "1" && char <= "8") {
          file += Number(char);
          continue;
        }
        const piece = PIECE_CODE[char];
        if (!piece || file > 7) throw new Error("Invalid FEN piece placement");
        const square = row * 16 + file;
        this.squares[square] = piece;
        if (typeOf(piece) === X88.KING) this.kingSquare[sideOf(piece)] = square;
        file += 1;
      }
      if (file !== 8) throw new Error("Invalid FEN rank width");
    }
    if (this.kingSquare[0] < 0 || this.kingSquare[1] < 0) throw new Error("FEN must contain both kings");
    this.turn = fields[1] === "w" ? 0 : fields[1] === "b" ? 1 : -1;
    if (this.turn < 0) throw new Error("Invalid FEN side to move");
    this.castling = 0;
    if (fields[2] !== "-") {
      if (fields[2].includes("K")) this.castling |= 1;
      if (fields[2].includes("Q")) this.castling |= 2;
      if (fields[2].includes("k")) this.castling |= 4;
      if (fields[2].includes("q")) this.castling |= 8;
    }
    this.epSquare = -1;
    if (fields[3] !== "-") {
      const file = fields[3].charCodeAt(0) - 97;
      const rank = 8 - Number(fields[3][1]);
      if (file < 0 || file > 7 || rank < 0 || rank > 7) throw new Error("Invalid FEN en-passant square");
      this.epSquare = rank * 16 + file;
    }
    this.halfmoveClock = Math.max(0, Number(fields[4] || 0) | 0);
    this.fullmoveNumber = Math.max(1, Number(fields[5] || 1) | 0);
    this.hash = this.computeHash();
    return this;
  }

  // ממיר את מצב הלוח הנוכחי חזרה למחרוזת FEN, לצורך שמירה ובדיקות.
  toFEN() {
    const ranks = [];
    for (let row = 0; row < 8; row += 1) {
      let line = "", empty = 0;
      for (let file = 0; file < 8; file += 1) {
        const piece = this.squares[row * 16 + file];
        if (!piece) empty += 1;
        else {
          if (empty) line += empty;
          empty = 0;
          line += PIECE_CHAR[piece];
        }
      }
      if (empty) line += empty;
      ranks.push(line);
    }
    let rights = "";
    if (this.castling & 1) rights += "K";
    if (this.castling & 2) rights += "Q";
    if (this.castling & 4) rights += "k";
    if (this.castling & 8) rights += "q";
    const ep = this.epSquare < 0 ? "-" : String.fromCharCode(97 + (this.epSquare & 7)) + (8 - (this.epSquare >> 4));
    return ranks.join("/") + " " + (this.turn ? "b" : "w") + " " + (rights || "-") + " " + ep + " " + this.halfmoveClock + " " + this.fullmoveNumber;
  }

  // יוצר עותק עצמאי של העמדה באמצעות FEN.
  clone() { return new ChessPositionX88(this.toFEN()); }

  // מחשב hash מלא מהתחלה: XOR של כל הכלים ושל נתוני המצב.
  // החישוב משמש לאתחול ולבדיקות מול העדכון המהיר שב-makeMove.
  computeHash() {
    let hash = ZOBRIST.castling[this.castling] ^ ZOBRIST.enPassant[this.epSquare + 1]
      ^ ZOBRIST.halfmove[Math.min(100, this.halfmoveClock)];
    if (this.turn) hash ^= ZOBRIST.side;
    for (let square = 0; square < 128; square += 1) {
      if (square & 0x88) { square += 7; continue; }
      const piece = this.squares[square];
      if (piece) hash ^= ZOBRIST.pieces[square * 13 + piece];
    }
    return hash >>> 0;
  }

  // מפתח לזיהוי חזרות. מסיר את רכיב שעון 50 המהלכים מה-hash,
  // כדי שאותה עמדה תזוהה גם כשהמונה התקדם.
  repetitionKey() {
    return (this.hash ^ ZOBRIST.halfmove[Math.min(100, this.halfmoveClock)]) >>> 0;
  }

  // בודק אם משבצת מותקפת על ידי צד מסוים: רגלים, פרשים, מלכים,
  // ואז קרני תנועה של רצים/צריחים/מלכות עד הכלי הראשון בכל כיוון.
  isSquareAttacked(square, bySide) {
    const board = this.squares;
    const pawn = bySide === 0 ? 1 : 7;
    if (bySide === 0) {
      if (board[square + 15] === pawn || board[square + 17] === pawn) return true;
    } else if (board[square - 15] === pawn || board[square - 17] === pawn) return true;
    const knight = bySide === 0 ? 2 : 8;
    for (const step of KNIGHT_STEPS) {
      const from = square + step;
      if (isBoardSquare(from) && board[from] === knight) return true;
    }
    const king = bySide === 0 ? 6 : 12;
    for (const step of KING_STEPS) {
      const from = square + step;
      if (isBoardSquare(from) && board[from] === king) return true;
    }
    const bishop = bySide === 0 ? 3 : 9;
    const rook = bySide === 0 ? 4 : 10;
    const queen = bySide === 0 ? 5 : 11;
    for (const step of BISHOP_STEPS) {
      for (let from = square + step; isBoardSquare(from); from += step) {
        const piece = board[from];
        if (!piece) continue;
        if (piece === bishop || piece === queen) return true;
        break;
      }
    }
    for (const step of ROOK_STEPS) {
      for (let from = square + step; isBoardSquare(from); from += step) {
        const piece = board[from];
        if (!piece) continue;
        if (piece === rook || piece === queen) return true;
        break;
      }
    }
    return false;
  }

  // בודק אם המלך של side מותקף על ידי היריב.
  isInCheck(side = this.turn) {
    return this.isSquareAttacked(this.kingSquare[side], side ^ 1);
  }

  // מוסיף מהלך רגלי. בשורה האחרונה יוצר ארבע אפשרויות קידום.
  addPawnMove(moves, from, to, promotionRank) {
    if ((to >> 4) === promotionRank) {
      for (let promotion = 1; promotion <= 4; promotion += 1) moves.push(encodeMove(from, to, promotion));
    } else moves.push(encodeMove(from, to));
  }

  // יוצר מהלכים אפשריים לפי תנועת הכלים, בלי לבדוק עדיין אם המלך
  // נשאר בטוח. generateLegalMoves מבצע את בדיקת החוקיות הסופית.
  // capturesOnly=true מבקש רק לכידות וקידומים לצורך Quiescence.
  generatePseudoMoves(capturesOnly = false) {
    const moves = [];
    const board = this.squares;
    // side הוא הצד הנוכחי; enemy הוא היריב; כיוון הרגלי תלוי בצבע.
    const side = this.turn;
    const enemy = side ^ 1;
    const pawn = side === 0 ? 1 : 7;
    const pawnDirection = side === 0 ? -16 : 16;
    const startRank = side === 0 ? 6 : 1;
    const promotionRank = side === 0 ? 0 : 7;

    for (let from = 0; from < 128; from += 1) {
      if (from & 0x88) { from += 7; continue; }
      const piece = board[from];
      if (!piece || sideOf(piece) !== side) continue;
      const type = typeOf(piece);

      if (type === X88.PAWN) {
        const one = from + pawnDirection;
        if (isBoardSquare(one) && !board[one]) {
          if (!capturesOnly || (one >> 4) === promotionRank) {
            this.addPawnMove(moves, from, one, promotionRank);
          }
          const two = from + pawnDirection * 2;
          if (!capturesOnly && (from >> 4) === startRank && !board[two]) {
            moves.push(encodeMove(from, two));
          }
        }
        const leftCapture = from + pawnDirection - 1;
        const rightCapture = from + pawnDirection + 1;
        if (isBoardSquare(leftCapture)) {
          const target = board[leftCapture];
          if ((target && sideOf(target) === enemy) || leftCapture === this.epSquare) {
            this.addPawnMove(moves, from, leftCapture, promotionRank);
          }
        }
        if (isBoardSquare(rightCapture)) {
          const target = board[rightCapture];
          if ((target && sideOf(target) === enemy) || rightCapture === this.epSquare) {
            this.addPawnMove(moves, from, rightCapture, promotionRank);
          }
        }
        continue;
      }

      const steps = type === X88.KNIGHT ? KNIGHT_STEPS : type === X88.BISHOP ? BISHOP_STEPS
        : type === X88.ROOK ? ROOK_STEPS : KING_STEPS;
      if (type === X88.BISHOP || type === X88.ROOK || type === X88.QUEEN) {
        const directions = type === X88.QUEEN ? QUEEN_STEPS : steps;
        for (const step of directions) {
          for (let to = from + step; isBoardSquare(to); to += step) {
            const target = board[to];
            if (!target) { if (!capturesOnly) moves.push(encodeMove(from, to)); }
            else {
              if (sideOf(target) === enemy) moves.push(encodeMove(from, to));
              break;
            }
          }
        }
        continue;
      }

      for (const step of steps) {
        const to = from + step;
        if (!isBoardSquare(to)) continue;
        const target = board[to];
        if (!target) { if (!capturesOnly) moves.push(encodeMove(from, to)); }
        else if (sideOf(target) === enemy) moves.push(encodeMove(from, to));
      }

      if (type === X88.KING && !capturesOnly && !this.isInCheck(side)) {
        const shortRight = side === 0 ? 1 : 4;
        const longRight = side === 0 ? 2 : 8;
        const home = side === 0 ? 116 : 4;
        const enemySide = side ^ 1;
        if ((this.castling & shortRight) && board[home + 3] === (side === 0 ? 4 : 10)
          && !board[home + 1] && !board[home + 2]
          && !this.isSquareAttacked(home + 1, enemySide) && !this.isSquareAttacked(home + 2, enemySide)) {
          moves.push(encodeMove(home, home + 2));
        }
        if ((this.castling & longRight) && board[home - 4] === (side === 0 ? 4 : 10)
          && !board[home - 1] && !board[home - 2] && !board[home - 3]
          && !this.isSquareAttacked(home - 1, enemySide) && !this.isSquareAttacked(home - 2, enemySide)) {
          moves.push(encodeMove(home, home - 2));
        }
      }
    }
    return moves;
  }

  // מבצע מהלך חוקי ומחזיר אובייקט undo שאיתו אפשר לשחזר את העמדה.
  // תוך כדי הפעולה מעדכן גם שעונים, זכויות הצרחה, kingSquare ו-hash.
  makeMove(move) {
    const from = moveFrom(move), to = moveTo(move), promotion = movePromotion(move);
    const moving = this.squares[from], side = this.turn;
    const direction = side === 0 ? -16 : 16;
    const isPawn = typeOf(moving) === X88.PAWN;
    const isCastle = typeOf(moving) === X88.KING && Math.abs(to - from) === 2;
    // ב-En Passant הרגלי נלכד במשבצת שמאחורי יעד המהלך.
    const isEnPassant = isPawn && to === this.epSquare && !this.squares[to];
    const capturedSquare = isEnPassant ? to - direction : to;
    const captured = this.squares[capturedSquare];
    // שומרים את כל המידע שמשתנה, כדי ש-unmakeMove יחזיר בדיוק את המצב הקודם.
    const undo = this.undoStack[this.ply];
    undo.from = from;
    undo.to = to;
    undo.moving = moving;
    undo.captured = captured;
    undo.capturedSquare = capturedSquare;
    undo.side = side;
    undo.castling = this.castling;
    undo.epSquare = this.epSquare;
    undo.halfmoveClock = this.halfmoveClock;
    undo.fullmoveNumber = this.fullmoveNumber;
    undo.whiteKing = this.kingSquare[0];
    undo.blackKing = this.kingSquare[1];
    undo.rookFrom = -1;
    undo.rookTo = -1;
    undo.rook = 0;
    undo.hash = this.hash;

    // מתחילים מ-hash הישן ומסירים ממנו את רכיבי המצב שישתנו.
    // בסוף יתווספו רכיבי המצב החדש; כך אין צורך לחשב hash מחדש מהלוח.
    let hash = this.hash
      ^ ZOBRIST.castling[this.castling]
      ^ ZOBRIST.enPassant[this.epSquare + 1]
      ^ ZOBRIST.halfmove[Math.min(100, this.halfmoveClock)]
      ^ ZOBRIST.pieces[from * 13 + moving];

    this.squares[from] = 0;
    if (captured) {
      hash ^= ZOBRIST.pieces[capturedSquare * 13 + captured];
      this.squares[capturedSquare] = 0;
    }
    if (isCastle) {
      undo.rookFrom = to > from ? from + 3 : from - 4;
      undo.rookTo = to > from ? from + 1 : from - 1;
      undo.rook = this.squares[undo.rookFrom];
      hash ^= ZOBRIST.pieces[undo.rookFrom * 13 + undo.rook]
        ^ ZOBRIST.pieces[undo.rookTo * 13 + undo.rook];
      this.squares[undo.rookFrom] = 0;
      this.squares[undo.rookTo] = undo.rook;
    }
    // אם הרגלי קודם, מציבים את הכלי החדש; אחרת מציבים את הכלי המקורי.
    const placed = promotion ? (side === 0 ? PROMOTION_TYPE[promotion] : PROMOTION_TYPE[promotion] + 6) : moving;
    this.squares[to] = placed;
    hash ^= ZOBRIST.pieces[to * 13 + placed];
    if (typeOf(moving) === X88.KING) {
      this.kingSquare[side] = to;
      this.castling &= side === 0 ? 12 : 3;
    }
    if (from === 116 || to === 116) this.castling &= ~3;
    if (from === 4 || to === 4) this.castling &= ~12;
    if (from === 112 || to === 112) this.castling &= ~2;
    if (from === 119 || to === 119) this.castling &= ~1;
    if (from === 0 || to === 0) this.castling &= ~8;
    if (from === 7 || to === 7) this.castling &= ~4;
    this.epSquare = isPawn && Math.abs(to - from) === 32 ? from + direction : -1;
    this.halfmoveClock = isPawn || captured ? 0 : this.halfmoveClock + 1;
    if (side === 1) this.fullmoveNumber += 1;
    this.turn ^= 1;
    hash ^= ZOBRIST.side
      ^ ZOBRIST.castling[this.castling]
      ^ ZOBRIST.enPassant[this.epSquare + 1]
      ^ ZOBRIST.halfmove[Math.min(100, this.halfmoveClock)];
    this.hash = hash >>> 0;
    this.ply += 1;
    return undo;
  }

  // מבטל מהלך ומשחזר את כל השדות שנשמרו ב-undo, כולל hash.
  // מנוע החיפוש משתמש בזה שוב ושוב כדי לבדוק ענפים שונים בלי להעתיק לוח.
  unmakeMove(undo) {
    this.ply -= 1;
    this.hash = undo.hash;
    this.turn = undo.side;
    this.castling = undo.castling;
    this.epSquare = undo.epSquare;
    this.halfmoveClock = undo.halfmoveClock;
    this.fullmoveNumber = undo.fullmoveNumber;
    this.kingSquare[0] = undo.whiteKing;
    this.kingSquare[1] = undo.blackKing;
    this.squares[undo.from] = undo.moving;
    this.squares[undo.to] = 0;
    if (undo.captured) this.squares[undo.capturedSquare] = undo.captured;
    if (undo.rookFrom >= 0) {
      this.squares[undo.rookFrom] = undo.rook;
      this.squares[undo.rookTo] = 0;
    }
  }

  // מבצע "ויתור על תור" לצורך Null Move Pruning בחיפוש בלבד.
  // אין הזזת כלי; מוחקים en-passant, מקדמים שעון ומחליפים צד.
  makeNullMove() {
    const undo = this.nullUndoStack[this.ply];
    undo.turn = this.turn;
    undo.epSquare = this.epSquare;
    undo.halfmoveClock = this.halfmoveClock;
    undo.fullmoveNumber = this.fullmoveNumber;
    undo.hash = this.hash;

    let hash = this.hash
      ^ ZOBRIST.enPassant[this.epSquare + 1]
      ^ ZOBRIST.halfmove[Math.min(100, this.halfmoveClock)]
      ^ ZOBRIST.side;
    this.epSquare = -1;
    this.halfmoveClock += 1;
    if (this.turn === 1) this.fullmoveNumber += 1;
    this.turn ^= 1;
    hash ^= ZOBRIST.enPassant[0]
      ^ ZOBRIST.halfmove[Math.min(100, this.halfmoveClock)];
    this.hash = hash >>> 0;
    this.ply += 1;
    return undo;
  }

  // מבטל מהלך Null ומחזיר תור, שעונים ו-hash בדיוק למצב הקודם.
  unmakeNullMove(undo) {
    this.ply -= 1;
    this.turn = undo.turn;
    this.epSquare = undo.epSquare;
    this.halfmoveClock = undo.halfmoveClock;
    this.fullmoveNumber = undo.fullmoveNumber;
    this.hash = undo.hash;
  }

  // מסנן את המהלכים המדומים: מבצע כל מהלך זמנית, בודק שהמלך
  // של הצד הנוכחי אינו בשח, מבטל את המהלך ושומר רק מהלכים חוקיים.
  generateLegalMoves(capturesOnly = false) {
    const pseudo = this.generatePseudoMoves(capturesOnly);
    const legal = [];
    const side = this.turn;
    for (const move of pseudo) {
      const undo = this.makeMove(move);
      const safe = !this.isInCheck(side);
      this.unmakeMove(undo);
      if (safe) legal.push(move);
    }
    return legal;
  }

  // Perft סופר כמה צמתים/עמדות מתקבלים אחרי depth חצאי-מהלכים.
  // זו בדיקת תקינות ליצירת מהלכים, לא מדד לחוזק המנוע.
  perft(depth) {
    if (depth === 0) return 1;
    let nodes = 0;
    for (const move of this.generateLegalMoves()) {
      const undo = this.makeMove(move);
      nodes += this.perft(depth - 1);
      this.unmakeMove(undo);
    }
    return nodes;
  }

  // ממיר מספר משבצת פנימי לשם שחמט רגיל, למשל 0x74 -> e1.
  static squareName(square) {
    return String.fromCharCode(97 + (square & 7)) + (8 - (square >> 4));
  }

  // ממיר מהלך מקודד לטקסט UCI, למשל e2e4 או e7e8q בקידום.
  static moveToUci(move) {
    const from = moveFrom(move), to = moveTo(move), promotion = movePromotion(move);
    return ChessPositionX88.squareName(from) + ChessPositionX88.squareName(to) + (promotion ? "qrbn"[promotion - 1] : "");
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { ChessPositionX88, X88, moveFrom, moveTo, movePromotion, encodeMove };
}
