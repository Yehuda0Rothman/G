"use strict";

const { X88, ChessPositionX88, moveFrom, moveTo, movePromotion } = require("./v27-x88.js");
const MATE = 30000;
const INF = 32000;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;
const MAX_PLY = 128;
const MATERIAL = [0, 100, 320, 335, 500, 900, 0];

function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

class ChessSearchEngineX88 {
  constructor(timeLimitMs = 1000, maxDepth = 64, ttCapacity = 65536) {
    this.timeLimitMs = Math.max(0, Number(timeLimitMs) || 0);
    this.maxDepth = Math.max(1, Math.min(64, maxDepth | 0));
    this.ttCapacity = Math.max(1024, 2 ** Math.ceil(Math.log2(ttCapacity)));
    this.ttMask = this.ttCapacity - 1;
    this.ttKey = new Uint32Array(this.ttCapacity);
    this.ttDepth = new Int16Array(this.ttCapacity);
    this.ttScore = new Int32Array(this.ttCapacity);
    this.ttMove = new Int32Array(this.ttCapacity);
    this.ttBound = new Uint8Array(this.ttCapacity);
    this.killers = new Int32Array(MAX_PLY * 2);
    this.killers.fill(-1);
    this.history = new Int16Array(2 * 128 * 128);
    // Continuation History פשוט: מדרג יעד לפי המשבצת שאליה הגיע המהלך הקודם.
    this.continuationHistory = new Int16Array(2 * 64 * 64);
    this.nodes = 0;
    this.completedDepth = 0;
    this.bestMove = -1;
    this.bestScore = 0;
    this.pathCounts = new Map();
  }

  checkTime(force = false) {
    if (this.timeLimitMs && (force || (this.nodes & 255) === 0) && now() >= this.deadline) {
      throw ChessSearchEngineX88.TIMEOUT;
    }
  }

  evaluate(position) {
    let score = 0;
    let nonPawnMaterial = 0;
    const kingSquares = [-1, -1];
    for (let square = 0; square < 128; square += 1) {
      if (square & 0x88) { square += 7; continue; }
      const piece = position.squares[square];
      if (!piece) continue;
      const side = piece > 6 ? 1 : 0;
      const type = ((piece - 1) % 6) + 1;
      const sign = side === 0 ? 1 : -1;
      const row = square >> 4;
      const file = square & 7;
      const center = 7 - Math.abs(file * 2 - 7) - Math.abs(row * 2 - 7);
      score += sign * MATERIAL[type];
      if (type !== X88.PAWN && type !== X88.KING) nonPawnMaterial += MATERIAL[type];
      if (type === X88.KNIGHT) score += sign * center * 4;
      else if (type === X88.BISHOP) score += sign * center * 2;
      else if (type === X88.PAWN) {
        const advance = side === 0 ? 6 - row : row - 1;
        score += sign * advance * 7 + sign * center;
      } else if (type === X88.KING) kingSquares[side] = square;
    }
    if (nonPawnMaterial < 2600) {
      for (let side = 0; side < 2; side += 1) {
        const square = kingSquares[side];
        if (square >= 0) {
          const center = 7 - Math.abs((square & 7) * 2 - 7)
            - Math.abs((square >> 4) * 2 - 7);
          score += (side === 0 ? 1 : -1) * center * 3;
        }
      }
    }
    return position.turn === 0 ? score : -score;
  }

  capturedPiece(position, move) {
    const to = moveTo(move);
    if (position.squares[to]) return position.squares[to];
    const moving = position.squares[moveFrom(move)];
    if (((moving - 1) % 6) + 1 === X88.PAWN && to === position.epSquare) {
      return position.turn === 0 ? 7 : 1;
    }
    return 0;
  }

  moveScore(position, move, ttMove, ply, previousTo = -1) {
    if (move === ttMove) return 1000000;
    const from = moveFrom(move), to = moveTo(move);
    const moving = position.squares[from];
    const promotion = movePromotion(move);
    const victim = this.capturedPiece(position, move);
    if (victim) {
      const victimValue = MATERIAL[((victim - 1) % 6) + 1];
      const attackerValue = MATERIAL[((moving - 1) % 6) + 1];
      return 50000 + victimValue * 10 - attackerValue + promotion * 1000;
    }
    if (promotion) return 60000 + MATERIAL[[0, X88.QUEEN, X88.ROOK, X88.BISHOP, X88.KNIGHT][promotion]];
    const killerBase = ply * 2;
    if (this.killers[killerBase] === move) return 40000;
    if (this.killers[killerBase + 1] === move) return 30000;

    let score = this.history[(position.turn * 128 + from) * 128 + to];
    if (previousTo >= 0) {
      const previous64 = (previousTo >> 4) * 8 + (previousTo & 7); // ממיר את יעד המהלך הקודם מאינדקס 0x88 לאינדקס 0–63.
      const target64 = (to >> 4) * 8 + (to & 7); // ממיר את יעד המהלך הנוכחי לאותו ייצוג קומפקטי.
      score += this.continuationHistory[(position.turn * 64 + previous64) * 64 + target64]; // מוסיף את הציון שנלמד עבור רצף היעדים הזה והצד שבתור.
    }
    return score;
  }

  orderMoves(position, moves, ttMove, ply, previousTo = -1) {
    moves.sort((a, b) => this.moveScore(position, b, ttMove, ply, previousTo)
      - this.moveScore(position, a, ttMove, ply, previousTo));
    return moves;
  }

  updateQuietHistory(side, move, depth, ply, previousTo = -1) {
    const from = moveFrom(move), to = moveTo(move);
    const index = (side * 128 + from) * 128 + to;
    this.history[index] = Math.max(-16000, Math.min(16000,
      this.history[index] + depth * depth * 12));
    if (previousTo >= 0) {
      const previous64 = (previousTo >> 4) * 8 + (previousTo & 7); // ממיר את היעד הקודם כדי לבחור את שורת ההיסטוריה המתאימה.
      const target64 = (to >> 4) * 8 + (to & 7); // ממיר את יעד המהלך השקט שגרם לחיתוך.
      const continuationIndex = (side * 64 + previous64) * 64 + target64; // בוחר תא לפי הצד, יעד קודם ויעד נוכחי.
      this.continuationHistory[continuationIndex] = Math.max(-12000, Math.min(12000,
        this.continuationHistory[continuationIndex] + depth * depth * 8)); // מתגמל מהלך בעומק בריבוע ומגביל את הציון כדי למנוע גלישה.
    }
    const base = ply * 2;
    if (this.killers[base] !== move) {
      this.killers[base + 1] = this.killers[base];
      this.killers[base] = move;
    }
  }

  probeTT(key, depth, alpha, beta, ply) {
    const index = key & this.ttMask;
    if (!this.ttBound[index] || this.ttKey[index] !== key) return null;
    const score = this.ttScore[index] > MATE - 1000 ? this.ttScore[index] - ply
      : this.ttScore[index] < -MATE + 1000 ? this.ttScore[index] + ply
      : this.ttScore[index];
    if (this.ttDepth[index] < depth) return { move: this.ttMove[index], score: null };
    const bound = this.ttBound[index];
    if (bound === TT_EXACT || (bound === TT_LOWER && score >= beta)
      || (bound === TT_UPPER && score <= alpha)) {
      return { move: this.ttMove[index], score };
    }
    return { move: this.ttMove[index], score: null };
  }

  storeTT(key, depth, score, alpha, beta, move, ply) {
    const index = key & this.ttMask;
    if (this.ttBound[index] && this.ttKey[index] !== key
      && this.ttDepth[index] > depth + 1) return;
    const storedScore = score > MATE - 1000 ? score + ply
      : score < -MATE + 1000 ? score - ply : score;
    this.ttKey[index] = key;
    this.ttDepth[index] = depth;
    this.ttScore[index] = storedScore;
    this.ttMove[index] = move;
    this.ttBound[index] = score <= alpha ? TT_UPPER : score >= beta ? TT_LOWER : TT_EXACT;
  }

  hasNullMoveMaterial(position) {
    let count = 0, value = 0;
    for (let square = 0; square < 128; square += 1) {
      if (square & 0x88) { square += 7; continue; }
      const piece = position.squares[square];
      if (!piece || (piece > 6 ? 1 : 0) !== position.turn) continue;
      const type = ((piece - 1) % 6) + 1;
      if (type === X88.ROOK || type === X88.QUEEN) return true;
      if (type === X88.BISHOP || type === X88.KNIGHT) {
        count += 1;
        value += MATERIAL[type];
      }
    }
    return count >= 2 && value >= 640;
  }

  pushPath(key) {
    this.pathCounts.set(key, (this.pathCounts.get(key) || 0) + 1);
  }

  popPath(key) {
    const count = (this.pathCounts.get(key) || 1) - 1;
    if (count <= 0) this.pathCounts.delete(key);
    else this.pathCounts.set(key, count);
  }

  quiescence(position, alpha, beta, ply, qDepth = 0, previousTo = -1) {
    this.nodes += 1;
    this.checkTime();
    const inCheck = position.isInCheck();
    if (!inCheck && position.halfmoveClock >= 100) return 0;
    if (ply >= MAX_PLY - 1) return this.evaluate(position);

    const key = position.repetitionKey();
    if ((this.pathCounts.get(key) || 0) >= 3) return 0;

    let best = -INF;
    if (!inCheck) {
      best = this.evaluate(position);
      if (best >= beta) return beta;
      if (best > alpha) alpha = best;
      if (qDepth >= 10) return best;
    }

    const moves = this.orderMoves(position,
      position.generateLegalMoves(!inCheck), -1, ply, previousTo);
    if (!moves.length) {
      if (inCheck) return -MATE + ply;
      return position.generateLegalMoves().length ? best : 0;
    }

    for (const move of moves) {
      const victim = this.capturedPiece(position, move);
      const gain = victim ? MATERIAL[((victim - 1) % 6) + 1] : 0;
      const isPromotion = movePromotion(move) !== 0;
      const undo = position.makeMove(move);
      let childKey = 0, pathAdded = false, score;
      try {
        const givesCheck = position.isInCheck();
        if (!inCheck && !isPromotion && !givesCheck && best + gain + 160 < alpha) continue;
        childKey = position.repetitionKey();
        this.pushPath(childKey);
        pathAdded = true;
        const nextTo = moveTo(move);
        score = -this.quiescence(position, -beta, -alpha, ply + 1, qDepth + 1, nextTo);
      } finally {
        if (pathAdded) this.popPath(childKey);
        position.unmakeMove(undo);
      }
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }

  negamax(position, depth, alpha, beta, ply, allowNull = true, previousTo = -1) {
    this.nodes += 1;
    this.checkTime();
    if (ply >= MAX_PLY - 1) return this.evaluate(position);
    const inCheck = position.isInCheck();
    if (!inCheck && position.halfmoveClock >= 100) return 0;
    const key = position.hash;
    const originalAlpha = alpha;
    const tt = this.probeTT(key, depth, alpha, beta, ply);
    const ttMove = tt ? tt.move : -1;
    if (tt && tt.score !== null) return tt.score;
    if (depth <= 0) return this.quiescence(position, alpha, beta, ply, 0, previousTo);

    if (allowNull && depth >= 3 && !inCheck && this.hasNullMoveMaterial(position)) {
      const undo = position.makeNullMove();
      let score;
      try {
        score = -this.negamax(position, depth - 1 - (2 + Math.floor(depth / 5)),
          -beta, -beta + 1, ply + 1, false, -1);
      } finally {
        position.unmakeNullMove(undo);
      }
      if (score >= beta) return beta;
    }

    const moves = position.generateLegalMoves();
    if (!moves.length) return inCheck ? -MATE + ply : 0;
    if ((this.pathCounts.get(position.repetitionKey()) || 0) >= 3) return 0;

    this.orderMoves(position, moves, ttMove, ply, previousTo);
    let bestScore = -INF, bestMove = moves[0];
    for (let index = 0; index < moves.length; index += 1) {
      const move = moves[index];
      const side = position.turn;
      const moving = position.squares[moveFrom(move)];
      const quiet = !this.capturedPiece(position, move) && !movePromotion(move);
      const undo = position.makeMove(move);
      const childKey = position.repetitionKey();
      const nextTo = moveTo(move);
      let score;
      try {
        this.pushPath(childKey);
        const reduction = !inCheck && quiet && depth >= 3 && index >= 4
          ? (depth >= 5 && index >= 10 ? 2 : 1) : 0;
        if (index === 0) {
          score = -this.negamax(position, depth - 1, -beta, -alpha, ply + 1, true, nextTo);
        } else {
          score = -this.negamax(position, depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true, nextTo);
          if (score > alpha && reduction) {
            score = -this.negamax(position, depth - 1, -alpha - 1, -alpha, ply + 1, true, nextTo);
          }
          if (score > alpha && score < beta) {
            score = -this.negamax(position, depth - 1, -beta, -alpha, ply + 1, true, nextTo);
          }
        }
      } finally {
        this.popPath(childKey);
        position.unmakeMove(undo);
      }

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (quiet) this.updateQuietHistory(side, move, depth, ply, previousTo);
        break;
      }
    }
    this.storeTT(key, depth, bestScore, originalAlpha, beta, bestMove, ply);
    return bestScore;
  }

  searchRoot(position, rootMoves, depth) {
    let alpha = -INF, beta = INF, bestScore = -INF;
    let bestMove = rootMoves[0];
    const key = position.hash;
    for (let index = 0; index < rootMoves.length; index += 1) {
      const move = rootMoves[index];
      const undo = position.makeMove(move);
      const childKey = position.repetitionKey();
      let score;
      try {
        this.pushPath(childKey);
        const nextTo = moveTo(move);
        if (index === 0) score = -this.negamax(position, depth - 1, -beta, -alpha, 1, true, nextTo);
        else {
          score = -this.negamax(position, depth - 1, -alpha - 1, -alpha, 1, true, nextTo);
          if (score > alpha && score < beta) {
            score = -this.negamax(position, depth - 1, -beta, -alpha, 1, true, nextTo);
          }
        }
      } finally {
        this.popPath(childKey);
        position.unmakeMove(undo);
      }
      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
      if (score > alpha) alpha = score;
    }
    this.storeTT(key, depth, bestScore, -INF, INF, bestMove, 0);
    return { move: bestMove, score: bestScore };
  }

  search(position) {
    this.nodes = 0;
    this.completedDepth = 0;
    this.bestMove = -1;
    this.bestScore = 0;
    this.startedAt = now();
    this.deadline = this.timeLimitMs ? this.startedAt + this.timeLimitMs : Infinity;
    this.pathCounts.clear();
    this.pushPath(position.repetitionKey());

    const rootMoves = position.generateLegalMoves();
    if (!rootMoves.length) {
      return { move: -1, score: position.isInCheck() ? -MATE : 0, depth: 0, nodes: this.nodes };
    }
    this.bestMove = rootMoves[0];

    try {
      for (let depth = 1; depth <= this.maxDepth; depth += 1) {
        this.checkTime(true);
        this.orderMoves(position, rootMoves, this.ttMove[position.hash & this.ttMask], 0);
        const result = this.searchRoot(position, rootMoves, depth);
        this.bestMove = result.move;
        this.bestScore = result.score;
        this.completedDepth = depth;
        if (Math.abs(result.score) >= MATE - 128) break;
      }
    } catch (error) {
      if (error !== ChessSearchEngineX88.TIMEOUT) throw error;
    } finally {
      this.popPath(position.repetitionKey());
    }
    return {
      move: this.bestMove,
      uci: this.bestMove >= 0 ? ChessPositionX88.moveToUci(this.bestMove) : null,
      score: this.bestScore,
      depth: this.completedDepth,
      nodes: this.nodes,
      timeMs: Math.round(now() - this.startedAt)
    };
  }
}

ChessSearchEngineX88.TIMEOUT = Object.freeze({ timeout: true });

module.exports = { ChessSearchEngineX88, MATE, INF };
