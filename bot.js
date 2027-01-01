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
      earnBonusLow: 40,
      open3Pen: 0,
      seal1_3Pen: 0,
      fastSwapMode: 'fallback'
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
      earnBonusLow: 140,
      open3Pen: 900,
      seal1_3Pen: 0,
      fastSwapMode: 'def_junk'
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
      earnBonusLow: 170,
      open3Pen: 1800,
      seal1_3Pen: 350,
      fastSwapMode: 'full'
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
  // Also scores stealable mixed full 4-cell windows where an opponent has 3 cells and the 4th blocker cell can be stolen.
  function scoreFourCells4(c0, c1, c2, c3, k0, k1, k2, k3, teamId, overrideCell, overrideTeam, overrideSeal, teamParens, profile, threatOut) {
    let my = 0;
    let empty = 0;
    let emptyKey = -1;
    let t0 = -1, n0 = 0, s0 = 0;
    let t1 = -1, n1 = 0;
    let blockerSealForT0 = 0;
    let blockerSealForT1 = 0;
    let distinctOppTeams = 0;

    const hasOverride = overrideCell !== null && overrideCell !== undefined;
    for (let s = 0; s < 4; s++) {
      const cell = s === 0 ? c0 : (s === 1 ? c1 : (s === 2 ? c2 : c3));
      const isOverridden = hasOverride && cell === overrideCell;
      const o = isOverridden ? overrideTeam : cell.ownerTeam;
      const sl = isOverridden ? overrideSeal : (cell.sealLevel || 0);
      if (o === null) {
        empty++;
        emptyKey = s === 0 ? k0 : (s === 1 ? k1 : (s === 2 ? k2 : k3));
      } else if (o === teamId) {
        my++;
        blockerSealForT0 = sl;
        blockerSealForT1 = sl;
      } else {
        if (t0 === -1 || t0 === o) {
          if (t0 === -1) distinctOppTeams++;
          t0 = o;
          n0++;
          if (sl >= 1) s0++;
          blockerSealForT1 = sl;
        } else if (t1 === -1 || t1 === o) {
          if (t1 === -1) distinctOppTeams++;
          t1 = o;
          n1++;
          blockerSealForT0 = sl;
        } else {
          distinctOppTeams++;
        }
      }
    }

    const oppTotal = 4 - my - empty;
    if (threatOut) {
      threatOut.threatKey = (oppTotal === 0 && my === 3) ? emptyKey : -1;
    }

    const scale = (profile && profile.threatScale !== undefined) ? profile.threatScale : 1.0;

    if (oppTotal === 0) {
      if (my === 4) return 1000000;
      if (my === 3) return 950;
      if (my === 2) return 110;
      if (my === 1) return 14;
      return 0;
    }

    if (my === 0 && distinctOppTeams === 1) {
      const sealMult = s0 > 0 ? 1.15 : 1.0;
      if (n0 === 4) return Math.round(-1200000 * scale);
      if (n0 === 3) return Math.round(-15000 * sealMult * scale);
      if (n0 === 2) return Math.round(-220 * sealMult * scale);
      if (n0 === 1) return Math.round(-10 * scale);
      return 0;
    }

    if (empty === 0 && profile && teamParens && (profile.open3Pen > 0 || profile.seal1_3Pen > 0)) {
      if (n0 === 3) {
        const oppP = teamParens[t0] || 0;
        if (blockerSealForT0 === 0 && oppP >= 1 && profile.open3Pen > 0) {
          return Math.round(-profile.open3Pen * scale);
        }
        if (blockerSealForT0 === 1 && oppP >= 2 && profile.seal1_3Pen > 0) {
          return Math.round(-profile.seal1_3Pen * scale);
        }
      } else if (n1 === 3) {
        const oppP = teamParens[t1] || 0;
        if (blockerSealForT1 === 0 && oppP >= 1 && profile.open3Pen > 0) {
          return Math.round(-profile.open3Pen * scale);
        }
        if (blockerSealForT1 === 1 && oppP >= 2 && profile.seal1_3Pen > 0) {
          return Math.round(-profile.seal1_3Pen * scale);
        }
      }
    }
    return 0;
  }

  function scoreWindow(board, size, r0, c0, dr, dc, teamId, overrideCell, overrideTeam, overrideSeal, teamParens, profile, threatOut) {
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
      overrideSeal,
      teamParens,
      profile,
      threatOut
    );
  }

  function scoreSquare2x2(board, size, r0, c0, teamId, overrideCell, overrideTeam, overrideSeal, teamParens, profile, threatOut) {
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
      overrideSeal,
      teamParens,
      profile,
      threatOut
    );
  }

  const _threatKeys = new Set();
  const _beforeOut = { threatKey: -1 };
  const _afterOut = { threatKey: -1 };

  function evaluatePlacementDelta(board, size, r, c, teamId, newSealLevel, teamParens, profile) {
    let delta = 0;
    const targetCell = board[r][c];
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

        const before = scoreWindow(board, size, r0, c0, dr, dc, teamId, null, null, 0, teamParens, profile, beforeOut);
        const after = scoreWindow(board, size, r0, c0, dr, dc, teamId, targetCell, teamId, newSealLevel, teamParens, profile, afterOut);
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
        const before = scoreSquare2x2(board, size, r0, c0, teamId, null, null, 0, teamParens, profile, beforeOut);
        const after = scoreSquare2x2(board, size, r0, c0, teamId, targetCell, teamId, newSealLevel, teamParens, profile, afterOut);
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

  function scanBoardEmptyThreats(state, myTeam) {
    const b = state.board;
    const sz = state.size;
    let hasOwnWinTarget = false;
    let hasOppWinThreat = false;

    function check4(c0, c1, c2, c3) {
      let my = 0, empty = 0, oppT = -1, oppC = 0, mixed = false;
      for (let i = 0; i < 4; i++) {
        const cell = i === 0 ? c0 : (i === 1 ? c1 : (i === 2 ? c2 : c3));
        const o = cell.ownerTeam;
        if (o === null) empty++;
        else if (o === myTeam) my++;
        else {
          if (oppT === -1 || oppT === o) { oppT = o; oppC++; }
          else mixed = true;
        }
      }
      if (empty === 1 && !mixed) {
        if (my === 3 && oppC === 0) hasOwnWinTarget = true;
        if (oppC === 3 && my === 0) hasOppWinThreat = true;
      }
    }

    for (let r = 0; r < sz; r++) {
      for (let c = 0; c < sz; c++) {
        for (let d = 0; d < DIRS.length; d++) {
          const dr = DIRS[d][0], dc = DIRS[d][1];
          const r3 = r + dr * 3, c3 = c + dc * 3;
          if (r3 >= 0 && r3 < sz && c3 >= 0 && c3 < sz) {
            check4(b[r][c], b[r + dr][c + dc], b[r + dr * 2][c + dc * 2], b[r3][c3]);
          }
        }
        if (r + 1 < sz && c + 1 < sz) {
          check4(b[r][c], b[r][c + 1], b[r + 1][c], b[r + 1][c + 1]);
        }
        if (hasOwnWinTarget && hasOppWinThreat) return { hasOwnWinTarget, hasOppWinThreat };
      }
    }
    return { hasOwnWinTarget, hasOppWinThreat };
  }

  function isHandJunk(player) {
    let divs = 0, subs = 0, ones = 0, extremes = 0;
    for (let i = 0; i < player.handOps.length; i++) {
      const v = player.handOps[i].value;
      if (v === '/') divs++;
      else if (v === '-') subs++;
    }
    for (let i = 0; i < player.handNums.length; i++) {
      const v = player.handNums[i].value;
      if (v === 1) ones++;
      if (v === 1 || v >= 9) extremes++;
    }
    return (divs >= 2) || (divs + subs === 3) || (ones >= 2 && divs >= 1) || (extremes >= 4);
  }

  function pickFastSwapCards(player, reason) {
    const ids = [];
    if (reason === 'defense' || reason === 'offense') {
      const ops = player.handOps.slice();
      const nums = player.handNums.slice();
      const opRank = { '/': 0, '-': 1, '+': 2, '*': 3 };
      ops.sort((a, b) => (opRank[a.value] || 0) - (opRank[b.value] || 0));
      const numScore = (v) => (v === 1 ? 0 : v === 10 ? 1 : v >= 8 ? 2 : v === 7 ? 3 : 5);
      nums.sort((a, b) => numScore(a.value) - numScore(b.value));
      for (let i = 0; i < ops.length; i++) {
        if (ops[i].value === '/' || ops[i].value === '-' || i < 2) ids.push(ops[i].id);
      }
      for (let i = 0; i < nums.length && ids.length < 5; i++) {
        ids.push(nums[i].id);
      }
      if (ids.length === 0 && nums.length > 0) ids.push(nums[0].id);
      return ids;
    }
    for (let i = 0; i < player.handOps.length; i++) {
      const c = player.handOps[i];
      if (c.value === '/' || c.value === '-') ids.push(c.id);
    }
    for (let i = 0; i < player.handNums.length; i++) {
      const c = player.handNums[i];
      if (c.value === 1 || c.value >= 9) ids.push(c.id);
    }
    if (ids.length === 0 && player.handNums.length > 0) ids.push(player.handNums[0].id);
    if (ids.length === 0 && player.handOps.length > 0) ids.push(player.handOps[0].id);
    return ids;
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
    const teamParens = [0, 0, 0, 0];
    for (let i = 0; i < state.players.length; i++) {
      const pl = state.players[i];
      if (pl.parensLeft > (teamParens[pl.teamId] || 0)) teamParens[pl.teamId] = pl.parensLeft;
    }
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

          const posScore = evaluatePlacementDelta(state.board, state.size, r, c, player.teamId, info.newSealLevel, teamParens, profile);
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

    const usedRedraws = state.freeRedrawsThisTurn || 0;
    const canDeadRedraw = !bestCandidate && hasTarget && usedRedraws < E.MAX_FREE_REDRAWS_PER_TURN &&
      (profile.maxOps >= 3 || !E.hasAnyLegalClaimMove(state, player));
    if (canDeadRedraw) {
      return { type: 'dead_redraw' };
    }

    if (!state.usedFastSwapThisTurn && (player.fastSwapsLeft || 0) > 0) {
      const bestScore = bestCandidate ? bestCandidate.score : -9999;
      if (bestScore < 500000) {
        let reason = null;
        if (profile.fastSwapMode === 'full') {
          const threats = scanBoardEmptyThreats(state, player.teamId);
          if (threats.hasOwnWinTarget) reason = 'offense';
          else if (threats.hasOppWinThreat && bestScore < 8000) reason = 'defense';
          else if (!bestCandidate || (bestScore < 140 && isHandJunk(player))) reason = 'junk';
        } else if (profile.fastSwapMode === 'def_junk') {
          const threats = scanBoardEmptyThreats(state, player.teamId);
          if (threats.hasOppWinThreat && bestScore < 8000) reason = 'defense';
          else if (!bestCandidate || (bestScore < 140 && isHandJunk(player))) reason = 'junk';
        } else if (!bestCandidate) {
          reason = 'junk';
        }
        if (reason) {
          return {
            type: 'fast_swap',
            cardIds: pickFastSwapCards(player, reason)
          };
        }
      }
    }

    if (bestCandidate) return bestCandidate;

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
