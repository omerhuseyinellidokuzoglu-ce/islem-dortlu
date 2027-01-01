'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const E = require('./engine.js');
global.MathGameEngine = E;
const Bot = require('./bot.js');

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tokNum(v, id) {
  return { type: 'num', value: v, cardId: id || v };
}
function tokOp(op, id) {
  return { type: 'op', value: op, cardId: id || ('op-' + op) };
}
const LP = { type: 'lparen' };
const RP = { type: 'rparen' };

function isPrime(n) {
  if (n < 2) return false;
  for (let i = 2; i * i <= n; i++) if (n % i === 0) return false;
  return true;
}

function setHand(player, nums, ops) {
  player.handNums = nums.map((v, i) => ({ id: 9000 + i, type: 'num', value: v }));
  player.handOps = ops.map((v, i) => ({ id: 9500 + i, type: 'op', value: v }));
}

test('exact fraction arithmetic, fast path, div_zero & safe integer overflow', () => {
  assert.deepEqual(E.frac(6, 8), { n: 3, d: 4 });
  assert.deepEqual(E.frac(-6, -8), { n: 3, d: 4 });
  assert.deepEqual(E.frac(0, 5), { n: 0, d: 1 });
  assert.equal(E.frac(5, 0), null);
  assert.equal(E.frac(Number.MAX_SAFE_INTEGER + 1, 1), null);

  assert.deepEqual(E.applyOp('+', E.frac(4, 1), E.frac(7, 1)), { n: 11, d: 1 });
  assert.deepEqual(E.applyOp('-', E.frac(3, 1), E.frac(9, 1)), { n: -6, d: 1 });
  assert.deepEqual(E.applyOp('*', E.frac(6, 1), E.frac(7, 1)), { n: 42, d: 1 });
  assert.deepEqual(E.applyOp('/', E.frac(3, 1), E.frac(2, 1)), { n: 3, d: 2 });
  assert.equal(E.applyOp('/', E.frac(3, 1), E.frac(0, 1)), null);
  assert.equal(E.applyOp('*', E.frac(Number.MAX_SAFE_INTEGER, 1), E.frac(2, 1)), null);
});

test('evaluateExpression: intermediate fractions/negatives, parens & useless terms', () => {
  // Valid intermediate fraction: 3 / 2 * 4 = 6
  let ev = E.evaluateExpression([tokNum(3), tokOp('/'), tokNum(2), tokOp('*'), tokNum(4)]);
  assert.equal(ev.valid, true);
  assert.equal(ev.value, 6);
  assert.equal(ev.parenPairs, 0);

  // Valid nested division: 6 / (4 / 8) = 12
  ev = E.evaluateExpression([tokNum(6), tokOp('/'), LP, tokNum(4), tokOp('/'), tokNum(8), RP]);
  assert.equal(ev.valid, true);
  assert.equal(ev.value, 12);
  assert.equal(ev.parenPairs, 1);

  // Valid intermediate negative: 1 - (1 - 9) = 9
  ev = E.evaluateExpression([tokNum(1), tokOp('-'), LP, tokNum(1), tokOp('-'), tokNum(9), RP]);
  assert.equal(ev.valid, true);
  assert.equal(ev.value, 9);
  assert.equal(ev.parenPairs, 1);

  // Single-op with 1 is allowed (6 * 1, 6 / 1)
  assert.equal(E.evaluateExpression([tokNum(6), tokOp('*'), tokNum(1)]).valid, true);
  assert.equal(E.evaluateExpression([tokNum(6), tokOp('/'), tokNum(1)]).valid, true);

  // Redundant parens blocked
  ev = E.evaluateExpression([LP, tokNum(3), tokOp('*'), tokNum(4), RP, tokOp('+'), tokNum(2)]);
  assert.equal(ev.valid, false);
  assert.equal(ev.errorCode, 'redundant_paren');

  ev = E.evaluateExpression([LP, tokNum(3), tokOp('+'), tokNum(4), RP]);
  assert.equal(ev.valid, false);
  assert.equal(ev.errorCode, 'redundant_paren');
  assert.equal(ev.isOuterWrapOnly, true);

  // Required parens allowed
  assert.equal(E.evaluateExpression([LP, tokNum(2), tokOp('+'), tokNum(3), RP, tokOp('*'), tokNum(4)]).valid, true);
  assert.equal(E.evaluateExpression([tokNum(8), tokOp('-'), LP, tokNum(4), tokOp('-'), tokNum(2), RP]).valid, true);
  assert.equal(E.evaluateExpression([tokNum(12), tokOp('/'), LP, tokNum(6), tokOp('/'), tokNum(2), RP]).valid, true);

  // Useless terms blocked for opCount >= 2
  assert.equal(E.evaluateExpression([tokNum(2), tokOp('+'), tokNum(5), tokOp('*'), tokNum(1)]).errorCode, 'useless_term');
  assert.equal(E.evaluateExpression([tokNum(6), tokOp('*'), tokNum(2), tokOp('+'), tokNum(5), tokOp('-'), tokNum(5)]).errorCode, 'useless_term');
  assert.equal(E.evaluateExpression([LP, tokNum(5), tokOp('-'), tokNum(5), RP, tokOp('+'), tokNum(8)]).errorCode, 'redundant_paren');
  assert.equal(E.evaluateExpression([tokNum(8), tokOp('-'), LP, tokNum(5), tokOp('-'), tokNum(5), RP]).errorCode, 'useless_term');

  // Non-integer / non-positive / div_zero
  assert.equal(E.evaluateExpression([tokNum(5), tokOp('/'), tokNum(2)]).errorCode, 'non_integer');
  assert.equal(E.evaluateExpression([tokNum(4), tokOp('-'), tokNum(6)]).errorCode, 'non_positive');
  assert.equal(E.evaluateExpression([tokNum(4), tokOp('/'), LP, tokNum(2), tokOp('-'), tokNum(2), RP]).errorCode, 'div_zero');

  // Max token guard
  const tooMany = new Array(25).fill(LP);
  assert.equal(E.evaluateExpression(tooMany).errorCode, 'too_long');
});

test('generateBoard invariants (8x8 and 10x10)', () => {
  for (const size of [8, 10]) {
    const rng = mulberry32(size * 101);
    const board = E.generateBoard(size, rng);
    assert.equal(board.length, size);
    const counts = new Map();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const v = board[r][c].value;
        counts.set(v, (counts.get(v) || 0) + 1);
      }
    }
    const expectedNums = size === 8 ? E.BOARD_NUMBERS_8 : E.BOARD_NUMBERS_10;
    assert.equal(counts.size, expectedNums.length);
    for (const v of expectedNums) assert.equal(counts.get(v), 2);

    // 2x2 center squares must be distinct composites in [12, 48]
    const mid = size / 2 - 1;
    const centerVals = new Set();
    for (let dr = 0; dr <= 1; dr++) {
      for (let dc = 0; dc <= 1; dc++) {
        const v = board[mid + dr][mid + dc].value;
        assert.equal(isPrime(v), false, `center ${v} must be composite`);
        assert.ok(v >= 12 && v <= 48, `center ${v} must be in [12, 48]`);
        centerVals.add(v);
      }
    }
    assert.equal(centerVals.size, 4);
  }
});

test('checkWin covers horizontal, vertical, both diagonals, 2x2 square & 2v2 team', () => {
  const g = E.createGame({
    size: 8,
    teamMode: false,
    players: [{ name: 'A' }, { name: 'B' }]
  }, mulberry32(1));
  const reset = () => {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      g.board[r][c].owner = null;
      g.board[r][c].ownerTeam = null;
    }
  };

  // Horizontal
  for (let c = 0; c < 4; c++) { g.board[2][c].owner = 0; g.board[2][c].ownerTeam = 0; }
  assert.equal(E.checkWin(g.board, 2, 3, 0).pattern, 'line');
  reset();

  // Vertical
  for (let r = 1; r < 5; r++) { g.board[r][5].owner = 0; g.board[r][5].ownerTeam = 0; }
  assert.equal(E.checkWin(g.board, 4, 5, 0).pattern, 'line');
  reset();

  // Diagonal down-right & down-left
  for (let i = 0; i < 4; i++) { g.board[i][i].owner = 0; g.board[i][i].ownerTeam = 0; }
  assert.equal(E.checkWin(g.board, 2, 2, 0).pattern, 'line');
  reset();
  for (let i = 0; i < 4; i++) { g.board[i][5 - i].owner = 0; g.board[i][5 - i].ownerTeam = 0; }
  assert.equal(E.checkWin(g.board, 3, 2, 0).pattern, 'line');
  reset();

  // 2x2 square
  g.board[3][3].ownerTeam = 0;
  g.board[3][4].ownerTeam = 0;
  g.board[4][3].ownerTeam = 0;
  g.board[4][4].ownerTeam = 0;
  assert.equal(E.checkWin(g.board, 4, 4, 0).pattern, 'square');
});

test('applyClaimMove: seals, steals, unbreakable level 2, earnParen cap & anti-cheat', () => {
  const g = E.createGame({
    size: 8,
    players: [{ name: 'P0' }, { name: 'P1' }]
  }, mulberry32(42));
  g.board[0][0].value = 12;
  g.board[0][1].value = 15;

  // P0 takes 12 with 0 parens, 3 ops (2+3+4+3=12) while already at max parens -> no exceed
  setHand(g.players[0], [2, 3, 4, 3, 5], ['+', '+', '+']);
  const p0 = g.players[0];
  let r1 = E.applyClaimMove(g, 0, 0, [
    { type: 'num', value: 2, cardId: p0.handNums[0].id },
    { type: 'op', value: '+', cardId: p0.handOps[0].id },
    { type: 'num', value: 3, cardId: p0.handNums[1].id },
    { type: 'op', value: '+', cardId: p0.handOps[1].id },
    { type: 'num', value: 4, cardId: p0.handNums[2].id },
    { type: 'op', value: '+', cardId: p0.handOps[2].id },
    { type: 'num', value: 3, cardId: p0.handNums[3].id }
  ]);
  assert.equal(r1.ok, true);
  assert.equal(g.board[0][0].sealLevel, 0);
  assert.equal(p0.parensLeft, 3);

  // Forged/duplicate cardId rejected
  const p1 = g.players[1];
  setHand(p1, [2, 4, 3, 1, 5], ['+', '*', '-']);
  const badDup = E.applyClaimMove(g, 0, 0, [
    LP, { type: 'num', value: 2, cardId: p1.handNums[0].id },
    { type: 'op', value: '+', cardId: p1.handOps[0].id },
    { type: 'num', value: 2, cardId: p1.handNums[0].id }, RP,
    { type: 'op', value: '*', cardId: p1.handOps[1].id },
    { type: 'num', value: 3, cardId: p1.handNums[2].id }
  ]);
  assert.equal(badDup.ok, false);
  assert.equal(badDup.reason, 'invalid_cards');

  // P1 steals open 12 with 1 paren (2 + 4) * 2 -> wait use (2 + 1) * 4 = 12
  const steal1 = E.applyClaimMove(g, 0, 0, [
    LP, { type: 'num', value: 2, cardId: p1.handNums[0].id },
    { type: 'op', value: '+', cardId: p1.handOps[0].id },
    { type: 'num', value: 1, cardId: p1.handNums[3].id }, RP,
    { type: 'op', value: '*', cardId: p1.handOps[1].id },
    { type: 'num', value: 4, cardId: p1.handNums[1].id }
  ]);
  assert.equal(steal1.ok, true);
  assert.equal(steal1.isSteal, true);
  assert.equal(g.board[0][0].owner, 1);
  assert.equal(g.board[0][0].sealLevel, 1);

  // P0 earns +1 paren on 3-op 0-paren claim when below max
  p0.parensLeft = 1;
  setHand(p0, [2, 3, 5, 5, 1], ['+', '+', '+']);
  const earn = E.applyClaimMove(g, 0, 1, [
    { type: 'num', value: 2, cardId: p0.handNums[0].id },
    { type: 'op', value: '+', cardId: p0.handOps[0].id },
    { type: 'num', value: 3, cardId: p0.handNums[1].id },
    { type: 'op', value: '+', cardId: p0.handOps[1].id },
    { type: 'num', value: 5, cardId: p0.handNums[2].id },
    { type: 'op', value: '+', cardId: p0.handOps[2].id },
    { type: 'num', value: 5, cardId: p0.handNums[3].id }
  ]);
  assert.equal(earn.ok, true);
  assert.equal(earn.earnedParen, true);
  assert.equal(p0.parensLeft, 2);

  // P1 cannot steal sealLevel 2 square (unbreakable)
  g.board[0][1].owner = 0;
  g.board[0][1].ownerTeam = 0;
  g.board[0][1].sealLevel = 2;
  const blocked = E.getCellClaimInfo(g, 0, 1, { valid: true, value: 15, parenPairs: 2, opCount: 3 });
  assert.equal(blocked.allowed, false);
});

test('applySwapMove returns cards to draw pile (not discard) & stalemate ends game', () => {
  const g = E.createGame({
    size: 8,
    players: [{ name: 'A' }, { name: 'B' }]
  }, mulberry32(7));
  const initDraw = g.numDraw.length;
  const res = E.applySwapMove(g, [g.players[0].handNums[0].id]);
  assert.equal(res.ok, true);
  assert.equal(g.numDiscard.length, 0);
  assert.equal(g.numDraw.length, initDraw);

  // Next 3 swaps complete 2 full rounds (4 consecutive swaps) -> stalemate
  E.applySwapMove(g, [g.players[1].handNums[0].id]);
  E.applySwapMove(g, [g.players[0].handNums[0].id]);
  const endRes = E.applySwapMove(g, [g.players[1].handNums[0].id]);
  assert.equal(endRes.ended, true);
  assert.equal(E.isGameEnded(g), true);
});

test('applyTimeoutMove progression (2P forfeit vs 3P custom-difficulty bot takeover)', () => {
  // 2P forfeit
  const g2 = E.createGame({
    size: 8,
    turnTimeLimit: 45,
    players: [{ name: 'A' }, { name: 'B' }]
  }, mulberry32(11));
  const t1 = E.applyTimeoutMove(g2, 'hard');
  assert.equal(t1.timedOutPlayerIndex, 0);
  assert.equal(t1.nextLimitSec, 23);
  g2.currentPlayerIndex = 0;
  const t2 = E.applyTimeoutMove(g2, 'hard');
  assert.equal(t2.nextLimitSec, 15);
  g2.currentPlayerIndex = 0;
  const t3 = E.applyTimeoutMove(g2, 'hard');
  assert.equal(t3.forfeit, true);
  assert.equal(t3.winner, 1);

  // 3P bot takeover with explicit difficulty
  const g3 = E.createGame({
    size: 10,
    turnTimeLimit: 60,
    players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }]
  }, mulberry32(12));
  g3.players[0].consecutiveTimeouts = 2;
  const take = E.applyTimeoutMove(g3, 'hard');
  assert.equal(take.botTakeover, true);
  assert.equal(take.timedOutPlayerIndex, 0);
  assert.equal(g3.players[0].isBot, true);
  assert.equal(g3.players[0].botDifficulty, 'hard');
});

test('turnTimeLimit rejects non-integer falsy values', () => {
  for (const bad of [null, '', false, [], '45']) {
    const g = E.createGame({
      size: 8,
      turnTimeLimit: bad,
      players: [{ name: 'A' }, { name: 'B' }]
    }, mulberry32(3));
    assert.equal(g.turnTimeLimit, 0);
  }
  const ok = E.createGame({
    size: 8,
    turnTimeLimit: 45,
    players: [{ name: 'A' }, { name: 'B' }]
  }, mulberry32(3));
  assert.equal(ok.turnTimeLimit, 45);
});

test('dead-hand detection & free redraw max 3 per turn', () => {
  const g = E.createGame({
    size: 8,
    players: [{ name: 'A' }, { name: 'B' }]
  }, mulberry32(15));
  // Fill board only with 999 so player has target 999 unreachable by 1s & +
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) g.board[r][c].value = 999;
  setHand(g.players[0], [1, 1, 1, 1, 1], ['+', '+', '+']);
  const st = E.getDeadHandStatus(g);
  assert.equal(st.isDead, true);
  assert.equal(st.canFreeRedraw, true);

  const rd1 = E.applyFreeDeadHandRedraw(g);
  assert.equal(rd1.ok, true);
  assert.equal(rd1.attempt, 1);
  assert.equal(g.turnNumber, 1);
  E.applyFreeDeadHandRedraw(g);
  E.applyFreeDeadHandRedraw(g);
  const rd4 = E.applyFreeDeadHandRedraw(g);
  assert.equal(rd4.ok, false);
  assert.equal(rd4.reason, 'redraw_limit_reached');
});

test('shared domain helpers & secret serializer', () => {
  assert.equal(E.isGameEnded(null), true);
  assert.equal(E.QUICK_EMOTES.length, 8);
  assert.equal(E.QUICK_EMOTE_IDS.includes('nice'), true);
  assert.equal(E.sanitizePlayerName('  Ali\u0000\u202E  ', 'Misafir'), 'Ali');
  assert.equal(E.sanitizePlayerName('   ', 'Misafir'), 'Misafir');

  assert.deepEqual(E.deductTurnClock(1000, 5000, 1400), {
    turnRemainingMs: 0,
    timeBankMs: 4600,
    totalLeftMs: 4600
  });
  assert.deepEqual(E.resolveMoveSfx({ ok: true, isSteal: true, sealed: true, earnedParen: true }), ['steal', 'earnParen']);
  assert.equal(E.resolveMoveSfx({ ok: true, isSteal: false, sealed: true, earnedParen: false }), 'seal');
  assert.equal(E.resolveMoveSfx({ ok: true, isSteal: false, sealed: false, earnedParen: false }), 'claim');

  const g = E.createGame({ size: 8, players: [{ name: 'A' }, { name: 'B' }] }, mulberry32(9));
  const v0 = E.serializeStateForPlayer(g, 0);
  assert.equal(v0.numDraw, undefined);
  assert.equal(Array.isArray(v0.players[0].handNums), true);
  assert.equal(v0.players[1].handNums, undefined);
});

test('applyFastSwapMove: 2/game, max 1/turn, no turn advance, draw-pile return & serializer', () => {
  const g = E.createGame({
    size: 8,
    players: [{ name: 'A' }, { name: 'B' }]
  }, mulberry32(23));
  assert.equal(g.initialFastSwaps, 2);
  assert.equal(g.players[0].fastSwapsLeft, 2);
  assert.equal(g.usedFastSwapThisTurn, false);

  const initDraw = g.numDraw.length;
  const fs1 = E.applyFastSwapMove(g, [g.players[0].handNums[0].id, g.players[0].handNums[1].id]);
  assert.equal(fs1.ok, true);
  assert.equal(fs1.fastSwapsLeft, 1);
  assert.equal(g.players[0].fastSwapsLeft, 1);
  assert.equal(g.usedFastSwapThisTurn, true);
  assert.equal(g.currentPlayerIndex, 0);
  assert.equal(g.turnNumber, 1);
  assert.equal(g.consecutiveSwaps, 0);
  assert.equal(g.numDiscard.length, 0);
  assert.equal(g.numDraw.length, initDraw);

  // Second fast swap in same turn must be rejected
  const fsSameTurn = E.applyFastSwapMove(g, [g.players[0].handNums[0].id]);
  assert.equal(fsSameTurn.ok, false);
  assert.equal(fsSameTurn.reason, 'already_used_this_turn');

  // Serializer exposes fast swap state
  const v0 = E.serializeStateForPlayer(g, 0);
  assert.equal(v0.initialFastSwaps, 2);
  assert.equal(v0.usedFastSwapThisTurn, true);
  assert.equal(v0.players[0].fastSwapsLeft, 1);

  // Advance turn twice via normal swaps -> resets usedFastSwapThisTurn
  assert.equal(E.applySwapMove(g, [g.players[0].handNums[0].id]).ok, true);
  assert.equal(g.usedFastSwapThisTurn, false);
  assert.equal(E.applySwapMove(g, [g.players[1].handNums[0].id]).ok, true);

  // 2nd fast swap succeeds -> leaves 0
  const fs2 = E.applyFastSwapMove(g, [g.players[0].handOps[0].id]);
  assert.equal(fs2.ok, true);
  assert.equal(g.players[0].fastSwapsLeft, 0);

  // Advance back to P0 without triggering 4-swap stalemate -> 3rd fast swap rejected with no_fast_swaps
  g.consecutiveSwaps = 0;
  E.applySwapMove(g, [g.players[0].handNums[0].id]);
  E.applySwapMove(g, [g.players[1].handNums[0].id]);
  const fs3 = E.applyFastSwapMove(g, [g.players[0].handNums[0].id]);
  assert.equal(fs3.ok, false);
  assert.equal(fs3.reason, 'no_fast_swaps');
});

test('bot fuzz: 20 seeded full games across difficulties & modes (0 illegal moves)', () => {
  const configs = [
    { size: 8, teamMode: false, diffs: ['easy', 'easy'] },
    { size: 8, teamMode: false, diffs: ['medium', 'hard'] },
    { size: 10, teamMode: false, diffs: ['easy', 'medium', 'hard'] },
    { size: 10, teamMode: true, diffs: ['hard', 'medium', 'hard', 'easy'] }
  ];

  let totalMoves = 0;
  for (let i = 0; i < 20; i++) {
    const cfg = configs[i % configs.length];
    const g = E.createGame({
      size: cfg.size,
      teamMode: cfg.teamMode,
      turnTimeLimit: 0,
      players: cfg.diffs.map((d, idx) => ({ name: 'B' + (idx + 1), isBot: true, botDifficulty: d }))
    }, mulberry32((i + 1) * 7919));

    for (let step = 0; step < 220 && !E.isGameEnded(g); step++) {
      const p = g.players[g.currentPlayerIndex];
      const mv = Bot.chooseMove(g, p.botDifficulty);
      let res;
      if (mv.type === 'claim') res = E.applyClaimMove(g, mv.r, mv.c, mv.tokens);
      else if (mv.type === 'dead_redraw') res = E.applyFreeDeadHandRedraw(g);
      else if (mv.type === 'fast_swap') res = E.applyFastSwapMove(g, mv.cardIds);
      else res = E.applySwapMove(g, mv.cardIds);
      assert.equal(res.ok, true, `Illegal bot move on seed=${i} step=${step} diff=${p.botDifficulty} type=${mv.type}`);
      totalMoves++;
    }
    assert.equal(E.isGameEnded(g), true, `Game ${i} did not finish within 220 steps`);
  }
  assert.ok(totalMoves > 200);
});
