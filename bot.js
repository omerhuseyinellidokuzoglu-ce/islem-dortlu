(function (global) {
  'use strict';

  const E = global.MathGameEngine;
  const DIRS = E.DIRS;

  const PROFILES = {
    easy: {
      maxOps: 2,
      maxParenCap: 1,
      noise: 520,
      threatScale: 0.55,
      forkBonus: 0,
      parenPenalty: 260,
      lastParenReserve: 0,
      earnBonusZero: 80,
      earnBonusLow: 40
    },
    medium: {
      maxOps: 3,
      maxParenCap: 2,
      noise: 65,
      threatScale: 1.0,
      forkBonus: 0,
      parenPenalty: 175,
      lastParenReserve: 0,
      earnBonusZero: 260,
      earnBonusLow: 140
    },
    hard: {
      maxOps: 3,
      maxParenCap: 2,
      noise: 4,
      threatScale: 1.15,
      forkBonus: 1400,
      parenPenalty: 155,
      lastParenReserve: 220,
      earnBonusZero: 320,
      earnBonusLow: 170
    }
  };

  function collectTreesForTarget(state, player, maxParens, maxOps) {
    const targets = E.collectPlayerTargetSets(state, player);
    const { wanted0: wantedEmpty, wanted1, wanted2 } = targets;

    const bestP0 = new Map();
    const bestP0Earn = new Map();
    const bestP1 = new Map();
    const bestP2 = new Map();
    const wantEarn = player.parensLeft < (state.maxParens || E.MAX_PARENS) && maxOps >= 3;
    const needP1 = maxParens >= 1;
    const needP2 = maxParens >= 2;

    function allCovered() {
      if (bestP0.size < wantedEmpty.size) return false;
      if (wantEarn && bestP0Earn.size < wantedEmpty.size) return false;
      if (needP1 && bestP1.size < wanted1.size) return false;
      if (needP2 && bestP2.size < wanted2.size) return false;
      return true;
    }

    function considerTree(tree, opCount) {
      if (!tree || tree.val.d !== 1 || tree.val.n <= 0) return false;
      if (tree.parens > maxParens) return false;
      const v = tree.val.n;

      if (tree.parens === 0) {
        if (!wantedEmpty.has(v)) return false;
        const needBase = !bestP0.has(v);
        const needEarn = wantEarn && opCount >= 3 && !bestP0Earn.has(v);
        if (!needBase && !needEarn) return false;
        const tokens = E.buildExprTokens(tree, []);
        const evalRes = (opCount === 1 && tree.parens === 0)
          ? {
              valid: true,
              value: v,
              exactFraction: tree.val,
              parenPairs: 0,
              opCount: 1,
              redundantIndices: [],
              uselessIndices: [],
              errorCode: null,
              errorMessage: null
            }
          : E.evaluateExpression(tokens);
        if (evalRes.valid && evalRes.value === v && evalRes.parenPairs === 0) {
          if (needBase) bestP0.set(v, { tokens, evalResult: evalRes });
          if (needEarn && (evalRes.opCount || opCount) >= 3) bestP0Earn.set(v, { tokens, evalResult: evalRes });
          return allCovered();
        }
      } else if (tree.parens === 1) {
        if (!wanted1.has(v) || bestP1.has(v)) return false;
        const tokens = E.buildExprTokens(tree, []);
        const evalRes = E.evaluateExpression(tokens);
        if (evalRes.valid && evalRes.value === v && evalRes.parenPairs === 1) {
          bestP1.set(v, { tokens, evalResult: evalRes });
          return allCovered();
        }
      } else if (tree.parens === 2) {
        if (!wanted2.has(v) || bestP2.has(v)) return false;
        const tokens = E.buildExprTokens(tree, []);
        const evalRes = E.evaluateExpression(tokens);
        if (evalRes.valid && evalRes.value === v && evalRes.parenPairs === 2) {
          bestP2.set(v, { tokens, evalResult: evalRes });
          return allCovered();
        }
      }
      return false;
    }

    E.enumeratePlayerExpressions(player, (tree, opCount) => {
      return considerTree(tree, opCount);
    }, maxOps);

    return { bestP0, bestP0Earn, bestP1, bestP2, hasTarget: targets.hasTarget };
  }

  // Zero-allocation seal-aware & team-aware scoring for any 4-cell window (line or 2×2 square).
  // Records the single empty cell key (r * size + c) into threatOut when window is a 3-of-4 threat.
  function scoreFourCells4(c0, c1, c2, c3, k0, k1, k2, k3, teamId, overrideCell, overrideTeam, threatScale, threatOut) {
    let my = 0;
    let oppTeam = -1;
    let opp = 0;
    let oppSealed = 0;
    let mixed = false;
    let emptyKey = -1;

    const hasOverride = overrideCell !== null && overrideCell !== undefined;
    for (let s = 0; s < 4; s++) {
      const cell = s === 0 ? c0 : (s === 1 ? c1 : (s === 2 ? c2 : c3));
      const isOverridden = hasOverride && cell === overrideCell;
      const o = isOverridden ? overrideTeam : cell.ownerTeam;
      const sl = isOverridden ? 0 : (cell.sealLevel || 0);
      if (o === teamId) {
        my++;
      } else if (o !== null) {
        if (oppTeam === -1 || oppTeam === o) {
          oppTeam = o;
          opp++;
          if (sl >= 1) oppSealed++;
        } else {
          mixed = true;
        }
      } else {
        emptyKey = s === 0 ? k0 : (s === 1 ? k1 : (s === 2 ? k2 : k3));
      }
    }

    if (threatOut) {
      threatOut.threatKey = (!mixed && opp === 0 && my === 3) ? emptyKey : -1;
    }

    if (mixed) return 0;
    if (opp === 0) {
      if (my === 4) return 1000000;
      if (my === 3) return 950;
      if (my === 2) return 110;
      if (my === 1) return 14;
      return 0;
    }
    if (my === 0) {
      const sealMult = oppSealed > 0 ? 1.15 : 1.0;
      const scale = threatScale !== undefined ? threatScale : 1.0;
      if (opp === 4) return Math.round(-1200000 * scale);
      if (opp === 3) return Math.round(-15000 * sealMult * scale);
      if (opp === 2) return Math.round(-220 * sealMult * scale);
      if (opp === 1) return Math.round(-10 * scale);
      return 0;
    }
    return 0;
  }

  function scoreWindow(board, size, r0, c0, dr, dc, teamId, overrideCell, overrideTeam, threatScale, threatOut) {
    return scoreFourCells4(
      board[r0][c0],
      board[r0 + dr][c0 + dc],
      board[r0 + dr * 2][c0 + dc * 2],
      board[r0 + dr * 3][c0 + dc * 3],
      r0 * size + c0,
      (r0 + dr) * size + (c0 + dc),
      (r0 + dr * 2) * size + (c0 + dc * 2),
      (r0 + dr * 3) * size + (c0 + dc * 3),
      teamId,
      overrideCell,
      overrideTeam,
      threatScale,
      threatOut
    );
  }

  function scoreSquare2x2(board, size, r0, c0, teamId, overrideCell, overrideTeam, threatScale, threatOut) {
    return scoreFourCells4(
      board[r0][c0],
      board[r0][c0 + 1],
      board[r0 + 1][c0],
      board[r0 + 1][c0 + 1],
      r0 * size + c0,
      r0 * size + (c0 + 1),
      (r0 + 1) * size + c0,
      (r0 + 1) * size + (c0 + 1),
      teamId,
      overrideCell,
      overrideTeam,
      threatScale,
      threatOut
    );
  }

  const _threatKeys = new Set();
  const _beforeOut = { threatKey: -1 };
  const _afterOut = { threatKey: -1 };

  function evaluatePlacementDelta(board, size, r, c, teamId, profile) {
    let delta = 0;
    const targetCell = board[r][c];
    const threatScale = profile.threatScale;
    const checkFork = profile.forkBonus > 0;
    const threatKeys = checkFork ? _threatKeys : null;
    if (checkFork) threatKeys.clear();
    const beforeOut = checkFork ? _beforeOut : null;
    const afterOut = checkFork ? _afterOut : null;

    for (let d = 0; d < DIRS.length; d++) {
      const dr = DIRS[d][0], dc = DIRS[d][1];
      for (let shift = -3; shift <= 0; shift++) {
        const r0 = r + dr * shift, c0 = c + dc * shift;
        const r3 = r0 + dr * 3, c3 = c0 + dc * 3;
        if (r0 < 0 || r0 >= size || c0 < 0 || c0 >= size || r3 < 0 || r3 >= size || c3 < 0 || c3 >= size) {
          continue;
        }

        const before = scoreWindow(board, size, r0, c0, dr, dc, teamId, null, null, threatScale, beforeOut);
        const after = scoreWindow(board, size, r0, c0, dr, dc, teamId, targetCell, teamId, threatScale, afterOut);
        if (checkFork && afterOut.threatKey !== -1 && beforeOut.threatKey === -1) {
          threatKeys.add(afterOut.threatKey);
        }

        delta += (after - before);
      }
    }

    // 2×2 square win/block windows containing (r, c)
    for (let dr = -1; dr <= 0; dr++) {
      for (let dc = -1; dc <= 0; dc++) {
        const r0 = r + dr, c0 = c + dc;
        if (r0 < 0 || r0 + 1 >= size || c0 < 0 || c0 + 1 >= size) continue;
        const before = scoreSquare2x2(board, size, r0, c0, teamId, null, null, threatScale, beforeOut);
        const after = scoreSquare2x2(board, size, r0, c0, teamId, targetCell, teamId, threatScale, afterOut);
        if (checkFork && afterOut.threatKey !== -1 && beforeOut.threatKey === -1) {
          threatKeys.add(afterOut.threatKey);
        }
        delta += (after - before);
      }
    }

    if (checkFork && threatKeys.size >= 2) {
      delta += profile.forkBonus;
    }
    return delta;
  }

  function chooseSwapCards(player, difficulty) {
    const ids = [];
    const hasMulOrAdd = player.handOps.some(c => c.value === '*' || c.value === '+');
    const weakOps = player.handOps.filter(c => c.value === '/' || c.value === '-');

    if (!hasMulOrAdd && weakOps.length >= 2) {
      ids.push(weakOps[0].id, weakOps[1].id);
    } else {
      const divOps = player.handOps.filter(c => c.value === '/');
      if (divOps.length >= 2) ids.push(divOps[0].id, divOps[1].id);
      else if (divOps.length === 1) ids.push(divOps[0].id);
      else if (player.handOps.length > 0 && difficulty !== 'hard') ids.push(player.handOps[0].id);
      else if (weakOps.length > 0) ids.push(weakOps[0].id);
    }

    const ones = player.handNums.filter(c => c.value === 1);
    for (let i = 0; i < ones.length && ids.length < 4; i++) {
      if (ids.indexOf(ones[i].id) === -1) ids.push(ones[i].id);
    }

    if (difficulty === 'hard') {
      // Preserve versatile 2-6 cards; swap duplicate/extreme 10s or high numbers first
      const tens = player.handNums.filter(c => c.value === 10);
      for (let i = 0; i < tens.length && ids.length < 4; i++) {
        if (ids.indexOf(tens[i].id) === -1) ids.push(tens[i].id);
      }
      const highs = player.handNums.filter(c => c.value >= 7 && c.value <= 9);
      for (let i = 0; i < highs.length && ids.length < 4; i++) {
        if (ids.indexOf(highs[i].id) === -1) ids.push(highs[i].id);
      }
      if (ids.length === 0 && player.handNums.length > 0) {
        ids.push(player.handNums[0].id);
      } else if (ids.length === 0 && player.handOps.length > 0) {
        ids.push(player.handOps[0].id);
      }
      return ids;
    }

    for (let i = 0; i < player.handNums.length && ids.length < 4; i++) {
      const id = player.handNums[i].id;
      if (ids.indexOf(id) === -1) ids.push(id);
    }
    return ids;
  }

  function chooseMove(state, difficultyOpt) {
    const player = state.players[state.currentPlayerIndex];
    const diffKey = (difficultyOpt && PROFILES[difficultyOpt])
      ? difficultyOpt
      : (PROFILES[player.botDifficulty] ? player.botDifficulty : 'medium');
    const profile = PROFILES[diffKey];
    const maxParens = Math.min(profile.maxParenCap, player.parensLeft);
    const { bestP0, bestP0Earn, bestP1, bestP2, hasTarget } = collectTreesForTarget(state, player, maxParens, profile.maxOps);

    const center = (state.size - 1) / 2;
    const rng = (state && typeof state._rng === 'function') ? state._rng : Math.random;
    let bestCandidate = null;

    for (let r = 0; r < state.size; r++) {
      for (let c = 0; c < state.size; c++) {
        const cell = state.board[r][c];
        const centerBonus = Math.max(0, 10 - (Math.abs(r - center) + Math.abs(c - center)));

        const options = [];
        const p0Base = bestP0.has(cell.value) ? bestP0.get(cell.value) : null;
        if (p0Base) options.push(p0Base);
        if (bestP0Earn.has(cell.value)) {
          const p0Earn = bestP0Earn.get(cell.value);
          if (p0Earn !== p0Base) options.push(p0Earn);
        }
        if (bestP1.has(cell.value)) options.push(bestP1.get(cell.value));
        if (bestP2.has(cell.value)) options.push(bestP2.get(cell.value));

        for (let oi = 0; oi < options.length; oi++) {
          const opt = options[oi];
          const info = E.getCellClaimInfo(state, r, c, opt.evalResult);
          if (!info.allowed) continue;

          const posScore = evaluatePlacementDelta(state.board, state.size, r, c, player.teamId, profile);
          const sealBonus = info.newSealLevel === 2 ? 75 : info.newSealLevel === 1 ? 45 : 0;
          const stealBonus = info.kind === 'steal' ? 60 : 0;
          const earnBonus = info.willEarnParen
            ? (player.parensLeft === 0 ? profile.earnBonusZero : profile.earnBonusLow)
            : 0;
          let parenPenalty = opt.evalResult.parenPairs * profile.parenPenalty;
          if (profile.lastParenReserve > 0 && opt.evalResult.parenPairs > 0 && player.parensLeft === opt.evalResult.parenPairs && posScore < 500) {
            parenPenalty += profile.lastParenReserve;
          }

          const noise = rng() * profile.noise;
          const totalScore = posScore + centerBonus + sealBonus + stealBonus + earnBonus - parenPenalty + noise;

          if (!bestCandidate || totalScore > bestCandidate.score) {
            bestCandidate = {
              type: 'claim',
              r,
              c,
              tokens: opt.tokens,
              evalResult: opt.evalResult,
              score: totalScore
            };
          }
        }
      }
    }

    if (bestCandidate) return bestCandidate;

    // Easy bot only searched k <= 2; verify full dead-hand via engine before free redraw
    const usedRedraws = state.freeRedrawsThisTurn || 0;
    if (hasTarget && usedRedraws < E.MAX_FREE_REDRAWS_PER_TURN) {
      if (profile.maxOps >= 3 || !E.hasAnyLegalClaimMove(state, player)) {
        return { type: 'dead_redraw' };
      }
    }

    return {
      type: 'swap',
      cardIds: chooseSwapCards(player, diffKey)
    };
  }

  global.MathGameBot = {
    chooseMove
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.MathGameBot;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
