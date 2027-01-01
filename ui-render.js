(function () {
  'use strict';

  const App = window._MathGameApp;
  const { E, $, ui, uiPrefs, DIFF_LABELS } = App;
  const seenCardIds = new Set();
  const prefersReducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function spawnStealSparks(btn, rect) {
    if (prefersReducedMotion()) return;
    const grid = $('board-grid');
    if (!grid) return;
    const left = rect ? rect.left : btn.offsetLeft;
    const top = rect ? rect.top : btn.offsetTop;
    const width = rect ? rect.width : btn.offsetWidth;
    const height = rect ? rect.height : btn.offsetHeight;
    const cx = left + width / 2;
    const cy = top + height / 2;
    for (let i = 0; i < 6; i++) {
      const sp = document.createElement('span');
      sp.className = 'tile-spark sp-' + i;
      sp.style.left = cx + 'px';
      sp.style.top = cy + 'px';
      sp.setAttribute('aria-hidden', 'true');
      grid.appendChild(sp);
      setTimeout(() => { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 650);
    }
  }

  function spawnFloatParen(btn) {
    if (prefersReducedMotion()) return;
    const badge = document.createElement('span');
    badge.className = 'float-paren-badge';
    badge.textContent = '+1 ()';
    badge.setAttribute('aria-hidden', 'true');
    btn.appendChild(badge);
    setTimeout(() => { if (badge.parentNode) badge.parentNode.removeChild(badge); }, 1100);
  }

  function spawnTileRipple(btn, rect) {
    if (prefersReducedMotion()) return;
    const grid = $('board-grid');
    if (!grid) return;
    const left = rect ? rect.left : btn.offsetLeft;
    const top = rect ? rect.top : btn.offsetTop;
    const width = rect ? rect.width : btn.offsetWidth;
    const height = rect ? rect.height : btn.offsetHeight;
    const ripple = document.createElement('span');
    ripple.className = 'tile-ripple';
    ripple.style.left = (left - 2) + 'px';
    ripple.style.top = (top - 2) + 'px';
    ripple.style.width = (width + 4) + 'px';
    ripple.style.height = (height + 4) + 'px';
    ripple.setAttribute('aria-hidden', 'true');
    grid.appendChild(ripple);
    setTimeout(() => { if (ripple.parentNode) ripple.parentNode.removeChild(ripple); }, 520);
  }

  function spawnVictoryConfetti() {
    if (prefersReducedMotion()) return;
    const prev = document.querySelector('.confetti-layer');
    if (prev) prev.remove();
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 32; i++) {
      const bit = document.createElement('span');
      bit.className = 'confetti-bit cb-' + (i % 6) + (i % 4 === 0 ? ' shape-diamond' : '');
      bit.style.setProperty('--x', (4 + Math.random() * 92).toFixed(1) + '%');
      bit.style.setProperty('--drift', ((Math.random() - 0.5) * 140).toFixed(0) + 'px');
      bit.style.setProperty('--dur', (1.8 + Math.random() * 1.25).toFixed(2) + 's');
      bit.style.setProperty('--delay', (Math.random() * 0.55).toFixed(2) + 's');
      bit.style.setProperty('--rot', (360 + Math.random() * 540).toFixed(0) + 'deg');
      layer.appendChild(bit);
    }
    document.body.appendChild(layer);
    setTimeout(() => { if (layer.parentNode) layer.parentNode.removeChild(layer); }, 3600);
  }

  function fillCardFace(btn, label, isOp) {
    if (isOp) {
      const val = document.createElement('span');
      val.className = 'card-face-val';
      val.textContent = label;
      btn.appendChild(val);
      return val;
    }
    const tl = document.createElement('span');
    tl.className = 'card-corner tl card-pip';
    tl.setAttribute('aria-hidden', 'true');
    tl.textContent = '◆';
    const val = document.createElement('span');
    val.className = 'card-face-val';
    val.textContent = label;
    const br = document.createElement('span');
    br.className = 'card-corner br card-pip';
    br.setAttribute('aria-hidden', 'true');
    br.textContent = '◆';
    btn.appendChild(tl);
    btn.appendChild(val);
    btn.appendChild(br);
    return val;
  }

  function renderDiscardModal() {
    if (!App.getGame()) return;
    const nd = App.getNumDrawCount();
    const od = App.getOpDrawCount();
    $('discard-summary').textContent =
      'Destede: ' + nd + ' Sayı · ' + od + ' İşlem  |  Oynanan: ' +
      App.getGame().numDiscard.length + ' Sayı · ' + App.getGame().opDiscard.length + ' İşlem';

    const numPlayed = {};
    for (let i = 0; i < App.getGame().numDiscard.length; i++) {
      const v = App.getGame().numDiscard[i].value;
      numPlayed[v] = (numPlayed[v] || 0) + 1;
    }

    function buildTrackerCell(symbolText, total, played, isOp) {
      const remaining = Math.max(0, total - played);
      const pct = total > 0 ? Math.round((remaining / total) * 100) : 0;
      const isLow = remaining === 1 && total > 1;
      const cell = document.createElement('div');
      cell.className = 'tracker-cell' + (isOp ? ' op' : '') + (remaining === 0 ? ' all-out' : '');

      const sym = document.createElement('span');
      sym.className = 'tracker-symbol';
      sym.textContent = symbolText;

      const bar = document.createElement('div');
      bar.className = 'tracker-bar';
      const fill = document.createElement('div');
      fill.className = 'tracker-bar-fill' + (isLow ? ' low' : '');
      fill.style.width = pct + '%';
      bar.appendChild(fill);

      const rem = document.createElement('span');
      rem.className = 'tracker-remaining';
      rem.textContent = 'Kalan: ' + remaining;

      const ply = document.createElement('span');
      ply.className = 'tracker-played' + (played > 0 ? ' has-played' : '');
      ply.textContent = 'Oynanan: ' + played + '/' + total;

      cell.appendChild(sym);
      cell.appendChild(bar);
      cell.appendChild(rem);
      cell.appendChild(ply);
      return cell;
    }

    const numsGrid = $('discard-nums-grid');
    numsGrid.innerHTML = '';
    for (let n = 1; n <= 10; n++) {
      numsGrid.appendChild(buildTrackerCell(String(n), E.NUMBER_DECK_SPEC[n] || 0, numPlayed[n] || 0, false));
    }

    const opPlayed = {};
    for (let i = 0; i < App.getGame().opDiscard.length; i++) {
      const v = App.getGame().opDiscard[i].value;
      opPlayed[v] = (opPlayed[v] || 0) + 1;
    }

    const opsGrid = $('discard-ops-grid');
    opsGrid.innerHTML = '';
    const opOrder = ['+', '-', '*', '/'];
    for (let i = 0; i < opOrder.length; i++) {
      const op = opOrder[i];
      opsGrid.appendChild(buildTrackerCell(E.displayOp(op), E.OPERATOR_DECK_SPEC[op] || 0, opPlayed[op] || 0, true));
    }
  }


  // ==================== RENDERING ====================
  function renderDraft() {
    if (!App.getGame()) return;
    const evalRes = ui.swapMode ? null : E.evaluateExpression(ui.tokens);
    const eligibleCount = syncBoardHighlights(evalRes);
    ui.lastEligibleCount = eligibleCount;
    renderEvalStatus(evalRes, eligibleCount);
    renderPinnedTarget(evalRes);
    renderExpressionBuilder(evalRes, eligibleCount);
    syncHandUsedState();
    updateHoverHint(evalRes);
  }

  function renderTurnState() {
    if (!App.getGame()) return;
    const evalRes = ui.swapMode ? null : E.evaluateExpression(ui.tokens);
    renderTopbar();
    renderLastMoveToast();
    renderScoreboard();
    syncBoardOwnership();
    const eligibleCount = syncBoardHighlights(evalRes);
    ui.lastEligibleCount = eligibleCount;
    renderEvalStatus(evalRes, eligibleCount);
    renderPinnedTarget(evalRes);
    renderExpressionBuilder(evalRes, eligibleCount);
    renderHand();
    renderLog();
    renderPrivacyOverlay();
    updateHoverHint(evalRes);
    if (!$('discard-modal').classList.contains('hidden')) {
      renderDiscardModal();
    }
  }

  function renderTopbar() {
    const player = App.getGame().players[App.getGame().currentPlayerIndex];
    const pill = $('turn-pill');
    const dot = $('turn-dot');
    const text = $('turn-text');
    pill.classList.toggle('is-ended', App.isGameEnded());

    if (App.getGame().winnerTeam !== null) {
      const tm = App.getGame().teams[App.getGame().winnerTeam];
      pill.style.background = tm.color.soft;
      pill.style.borderColor = tm.color.hex;
      pill.style.color = tm.color.ink;
      dot.style.background = tm.color.hex;
      text.textContent = 'Kazanan: ' + tm.name;
    } else if (App.getGame().winner !== null) {
      const w = App.getGame().players[App.getGame().winner];
      pill.style.background = w.color.soft;
      pill.style.borderColor = w.color.hex;
      pill.style.color = w.color.ink;
      dot.style.background = w.color.hex;
      text.textContent = 'Kazanan: ' + App.displayPlayerName(w);
    } else if (App.getGame().isDraw) {
      pill.style.background = '#f3f4f6';
      pill.style.borderColor = '#9ca3af';
      pill.style.color = '#1f2937';
      dot.style.background = '#6b7280';
      text.textContent = 'Berabere!';
    } else {
      const pName = App.displayPlayerName(player);
      pill.style.background = player.color.soft;
      pill.style.borderColor = player.color.hex;
      pill.style.color = player.color.ink;
      dot.style.background = player.color.hex;
      text.textContent = ui.spectatorPaused
        ? 'Duraklatıldı'
        : (ui.isBotThinking ? (pName + ' oynuyor…') : ('Sıra: ' + pName));
    }

    const pauseBtn = $('spectator-pause-btn');
    pauseBtn.classList.toggle('hidden', !App.isSpectatorMode() || App.isGameEnded());
    const pauseLbl = pauseBtn.querySelector('.btn-label-desktop');
    const pauseIcon = ui.spectatorPaused ? '▶ ' : '⏸ ';
    if (pauseLbl) {
      if (pauseBtn.firstChild && pauseBtn.firstChild.nodeType === 3) {
        pauseBtn.firstChild.nodeValue = pauseIcon;
      }
      pauseLbl.textContent = ui.spectatorPaused ? 'Devam Et' : 'Duraklat';
    }

    const nd = App.getNumDrawCount();
    const od = App.getOpDrawCount();
    const deckBtn = $('deck-badge');
    const deckLbl = deckBtn.querySelector('.btn-label-desktop');
    if (deckLbl) deckLbl.textContent = nd + ' · ' + od;
    else deckBtn.textContent = nd + '/' + od;
    deckBtn.title = 'Kart takibini aç';
    const deckKey = nd + ':' + od;
    if (ui.lastDeckKey && ui.lastDeckKey !== deckKey && !prefersReducedMotion()) {
      deckBtn.classList.remove('deck-bump');
      requestAnimationFrame(() => {
        if (!deckBtn.isConnected) return;
        deckBtn.classList.add('deck-bump');
        deckBtn.addEventListener('animationend', () => {
          deckBtn.classList.remove('deck-bump');
        }, { once: true });
      });
    }
    ui.lastDeckKey = deckKey;
    $('turn-counter').textContent = 'Tur ' + App.getGame().turnNumber;
    App.renderTimerPill();
  }

  function renderLastMoveToast() {
    const el = $('last-move-toast');
    let entry = null;
    for (let i = 0; i < App.getGame().moveLog.length; i++) {
      if (App.getGame().moveLog[i].type !== 'reshuffle') {
        entry = App.getGame().moveLog[i];
        break;
      }
    }
    if (!entry) {
      el.innerHTML = '<span class="toast-muted">İlk hamle bekleniyor</span>';
      return;
    }

    el.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'toast-dot';
    dot.style.background = App.safeHexColor(entry.playerColor);
    const msg = document.createElement('span');

    const entryName = App.escapeHtml(App.displayNameByIndex(entry.playerIndex, entry.playerName));
    if (entry.type === 'timeout_forfeit') {
      msg.innerHTML = '<strong>' + entryName + '</strong> süre aşımıyla elendi';
    } else if (entry.type === 'timeout_bot_takeover') {
      const diffLbl = DIFF_LABELS[entry.botDifficulty] || 'Orta';
      msg.innerHTML = '<strong>' + entryName + '</strong> yerine Bot (' + App.escapeHtml(diffLbl) + ') geçti';
    } else if (entry.type === 'timeout_pass') {
      msg.innerHTML = App.UI_ICONS.clock + ' <strong>' + entryName + '</strong> süresi doldu · Pas (sonraki: ' + (Number(entry.nextLimitSec) | 0) + ' sn)';
    } else if (entry.type === 'dead_redraw') {
      msg.innerHTML = '<strong>' + entryName + '</strong> elini yeniledi (' + (Number(entry.attempt) | 0) + '/' + (Number(entry.maxAttempts) | 0) + ')';
    } else if (entry.type === 'fast_swap') {
      const parts = [];
      const nCnt = Number(entry.numCount) | 0;
      const oCnt = Number(entry.opCount) | 0;
      if (nCnt > 0) parts.push(nCnt + ' sayı');
      if (oCnt > 0) parts.push(oCnt + ' işlem');
      msg.innerHTML = App.UI_ICONS.bolt + ' <strong>' + entryName + '</strong> hızlı değiştirdi (' + parts.join(', ') + ')';
    } else if (entry.type === 'swap') {
      const parts = [];
      const nCnt = Number(entry.numCount) | 0;
      const oCnt = Number(entry.opCount) | 0;
      if (nCnt > 0) parts.push(nCnt + ' sayı');
      if (oCnt > 0) parts.push(oCnt + ' işlem');
      msg.innerHTML = '<strong>' + entryName + '</strong> kart değiştirdi (' + parts.join(', ') + ')';
    } else {
      const sl = Number(entry.sealLevel) || 0;
      const shieldTxt = sl > 0 ? (' ' + App.renderInlineShield(sl)) : '';
      const earnTag = entry.earnedParen ? ' <span class="earn-badge">+1 ()</span>' : '';
      const actionTxt = entry.type === 'steal' ? ' · Çaldı' : '';
      msg.innerHTML = '<strong>' + entryName + '</strong> → <strong>' + App.escapeHtml(entry.coord) + ' (' + (Number(entry.target) | 0) + ')</strong> ' +
        '<span class="toast-expr">' + App.escapeHtml(entry.expression) + '</span>' + actionTxt + shieldTxt + earnTag;
    }

    el.appendChild(dot);
    el.appendChild(msg);

    const toastKey = entry.turn + ':' + entry.type + ':' + (entry.coord || '') + ':' + (entry.attempt || 0) + ':' + App.getGame().moveLog.length;
    if (toastKey !== ui.lastToastKey) {
      ui.lastToastKey = toastKey;
      el.classList.remove('toast-flash');
      requestAnimationFrame(() => {
        if (!el.isConnected) return;
        el.classList.add('toast-flash');
        el.addEventListener('animationend', () => {
          el.classList.remove('toast-flash');
        }, { once: true });
      });
    }
  }

  function buildScoreboardDOM(game, list, spectator, maxP, hasTimer, sbKey) {
    list.innerHTML = '';
    const oldBar = document.querySelector('.teams-bar');
    if (oldBar) oldBar.remove();

    const teamEls = [];
    if (game.teamMode) {
      const bar = document.createElement('div');
      bar.className = 'teams-bar';
      for (let t = 0; t < game.teams.length; t++) {
        const tm = game.teams[t];
        const pill = document.createElement('div');
        pill.className = 'team-pill';
        pill.style.background = App.safeHexColor(tm.color && tm.color.soft, '#eff6ff');
        pill.style.borderColor = App.safeHexColor(tm.color && tm.color.hex, '#2563eb');
        pill.style.color = App.safeHexColor(tm.color && tm.color.ink, '#1e3a8a');
        const labelEl = document.createElement('span');
        labelEl.textContent = tm.name;
        const cntEl = document.createElement('span');
        pill.appendChild(labelEl);
        pill.appendChild(cntEl);
        bar.appendChild(pill);
        teamEls.push({ labelEl, cntEl });
      }
      list.parentNode.insertBefore(bar, list);
    }

    const cards = [];
    for (let i = 0; i < game.players.length; i++) {
      const p = game.players[i];
      const card = document.createElement('div');
      card.className = 'score-card';

      const top = document.createElement('div');
      top.className = 'score-top';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'score-name-wrap';

      const dot = document.createElement('span');
      dot.className = 'score-dot';
      dot.style.background = p.color.hex;

      const shapeBadge = document.createElement('span');
      shapeBadge.className = 'cb-shape-badge';
      shapeBadge.setAttribute('aria-hidden', 'true');
      shapeBadge.style.color = App.safeHexColor(p.color && p.color.hex, '#1f2937');

      const nameEl = document.createElement('span');
      nameEl.className = 'score-name';

      const botBadge = document.createElement('span');
      botBadge.className = 'bot-badge bot-icon-badge hidden';
      botBadge.innerHTML = App.UI_ICONS.bot;
      botBadge.setAttribute('aria-label', 'Bot');

      const dcPill = document.createElement('span');
      dcPill.className = 'seat-status-pill seat-dc-countdown hidden';

      nameWrap.appendChild(dot);
      nameWrap.appendChild(shapeBadge);
      nameWrap.appendChild(nameEl);
      nameWrap.appendChild(botBadge);
      nameWrap.appendChild(dcPill);

      const countEl = document.createElement('span');
      countEl.className = 'score-count';

      top.appendChild(nameWrap);
      top.appendChild(countEl);

      const parensRow = document.createElement('div');
      parensRow.className = 'score-parens';
      const parenChips = [];
      for (let k = 0; k < maxP; k++) {
        const chip = document.createElement('span');
        chip.className = 'paren-chip';
        chip.textContent = '()';
        chip.setAttribute('aria-hidden', 'true');
        parensRow.appendChild(chip);
        parenChips.push(chip);
      }

      let bankChip = null;
      if (hasTimer) {
        bankChip = document.createElement('span');
        bankChip.className = 'bank-chip hidden';
        bankChip.title = 'Kalan ek süre havuzu';
        parensRow.appendChild(bankChip);
      }

      const timeoutBadge = document.createElement('span');
      timeoutBadge.className = 'timeout-badge hidden';
      parensRow.appendChild(timeoutBadge);

      card.appendChild(top);
      card.appendChild(parensRow);

      const miniNumEls = [];
      const miniOpEls = [];
      if (spectator) {
        const mini = document.createElement('div');
        mini.className = 'mini-hand';
        for (let k = 0; k < E.HAND_NUMBER_COUNT; k++) {
          const mc = document.createElement('span');
          mc.className = 'mini-card';
          mini.appendChild(mc);
          miniNumEls.push(mc);
        }
        for (let k = 0; k < E.HAND_OPERATOR_COUNT; k++) {
          const mc = document.createElement('span');
          mc.className = 'mini-card op';
          mini.appendChild(mc);
          miniOpEls.push(mc);
        }
        card.appendChild(mini);
      }

      list.appendChild(card);
      cards.push({
        card, dot, shapeBadge, nameEl, botBadge, dcPill,
        countEl, parensRow, parenChips, bankChip, timeoutBadge,
        miniNumEls, miniOpEls, lastDcKey: ''
      });
    }

    ui.scoreboardDom = { key: sbKey, teamEls, cards };
  }

  function renderScoreboard() {
    const game = App.getGame();
    const list = $('players-list');
    $('scoreboard-title').textContent = game.teamMode ? 'Takımlar' : 'Oyuncular';
    $('scoreboard-panel').classList.toggle('is-solo-header', !game.teamMode);

    const spectator = App.isSpectatorMode();
    const maxP = game.maxParens || game.initialParens;
    const hasTimer = game.turnTimeLimit > 0;
    const sbKey = [game.players.length, game.teamMode ? 1 : 0, spectator ? 1 : 0, maxP, hasTimer ? 1 : 0].join(':');

    if (!ui.scoreboardDom || ui.scoreboardDom.key !== sbKey || list.children.length !== game.players.length) {
      buildScoreboardDOM(game, list, spectator, maxP, hasTimer, sbKey);
    }

    const dom = ui.scoreboardDom;
    if (game.teamMode) {
      for (let t = 0; t < dom.teamEls.length; t++) {
        const tm = game.teams[t];
        const nextCnt = (Number(tm.claimedCount) | 0) + ' kare';
        if (dom.teamEls[t].cntEl.textContent !== nextCnt) dom.teamEls[t].cntEl.textContent = nextCnt;
        if (dom.teamEls[t].labelEl.textContent !== tm.name) dom.teamEls[t].labelEl.textContent = tm.name;
      }
    }

    let justEarnedPlayerIdx = -1;
    let latestEntry = null;
    const logArr = game.moveLog || [];
    for (let li = 0; li < logArr.length; li++) {
      if (logArr[li].type !== 'reshuffle') {
        latestEntry = logArr[li];
        break;
      }
    }
    if (latestEntry && latestEntry.earnedParen) {
      const earnKey = latestEntry.turn + ':' + latestEntry.playerIndex + ':' + logArr.length;
      if (earnKey !== ui.lastParenEarnKey) {
        ui.lastParenEarnKey = earnKey;
        justEarnedPlayerIdx = latestEntry.playerIndex;
      }
    }

    const turnKey = game.turnNumber + ':' + game.currentPlayerIndex;
    const shouldSweep = !App.isGameEnded() && ui.lastTurnSweepKey !== undefined && ui.lastTurnSweepKey !== turnKey && !prefersReducedMotion();
    ui.lastTurnSweepKey = turnKey;

    for (let i = 0; i < game.players.length; i++) {
      const p = game.players[i];
      const slot = dom.cards[i];
      const isActive = !App.isGameEnded() && i === game.currentPlayerIndex;

      slot.card.classList.toggle('active', isActive);
      slot.card.classList.toggle('bot-thinking', isActive && (p.isBot || ui.isBotThinking));
      if (isActive && shouldSweep) {
        slot.card.classList.remove('turn-sweep');
        requestAnimationFrame(() => {
          if (!slot.card.isConnected) return;
          slot.card.classList.add('turn-sweep');
          slot.card.addEventListener('animationend', () => {
            slot.card.classList.remove('turn-sweep');
          }, { once: true });
        });
      } else if (!isActive) {
        slot.card.classList.remove('turn-sweep');
      }
      if (isActive) {
        if (slot.card.style.borderColor !== p.color.hex) slot.card.style.borderColor = p.color.hex;
        const nextShadow = '0 0 0 2px ' + p.color.soft;
        if (slot.card.style.boxShadow !== nextShadow) slot.card.style.boxShadow = nextShadow;
      } else {
        if (slot.card.style.borderColor) slot.card.style.borderColor = '';
        if (slot.card.style.boxShadow) slot.card.style.boxShadow = '';
      }

      if (slot.dot.style.background !== p.color.hex) slot.dot.style.background = p.color.hex;
      const nextShape = App.getPlayerShape(p.index, p.teamId, game.teamMode);
      if (slot.shapeBadge.textContent !== nextShape) slot.shapeBadge.textContent = nextShape;
      const nextName = App.displayPlayerName(p, i);
      if (slot.nameEl.textContent !== nextName) slot.nameEl.textContent = nextName;

      slot.botBadge.classList.toggle('hidden', !p.isBot);
      if (p.isBot) {
        const nextBotTitle = 'Bot · ' + (DIFF_LABELS[p.botDifficulty] || 'Orta');
        if (slot.botBadge.title !== nextBotTitle) slot.botBadge.title = nextBotTitle;
      }

      let showDc = false;
      if (ui.onlineMode && ui.onlineRoom && ui.onlineRoom.seats && ui.onlineRoom.seats[i]) {
        const rs = ui.onlineRoom.seats[i];
        if (!rs.isBot && !rs.connected && !rs.botTakenOver) {
          showDc = true;
          const dcKey = rs.disconnectDeadlineTs ? String(rs.disconnectDeadlineTs) : 'offline';
          if (slot.lastDcKey !== dcKey) {
            slot.lastDcKey = dcKey;
            if (rs.disconnectDeadlineTs) {
              slot.dcPill.dataset.dcDeadline = String(rs.disconnectDeadlineTs);
              const remSec = Math.max(0, Math.ceil((rs.disconnectDeadlineTs - Date.now()) / 1000));
              slot.dcPill.innerHTML = App.UI_ICONS.clock + ' ' + remSec + ' sn';
            } else {
              delete slot.dcPill.dataset.dcDeadline;
              slot.dcPill.innerHTML = App.UI_ICONS.clock + ' Bağlantı yok';
            }
          }
        }
      }
      if (!showDc) slot.lastDcKey = '';
      slot.dcPill.classList.toggle('hidden', !showDc);

      const nextCount = p.claimedCount + ' kare';
      if (slot.countEl.textContent !== nextCount) slot.countEl.textContent = nextCount;

      const nextParenAria = 'Parantez hakkı: ' + p.parensLeft + '/' + maxP;
      if (slot.parensRow.getAttribute('aria-label') !== nextParenAria) {
        slot.parensRow.setAttribute('aria-label', nextParenAria);
      }
      for (let k = 0; k < maxP; k++) {
        const chip = slot.parenChips[k];
        chip.classList.toggle('spent', k >= p.parensLeft);
        if (i === justEarnedPlayerIdx && k === p.parensLeft - 1 && !prefersReducedMotion()) {
          chip.classList.add('paren-earn-pop');
        } else {
          chip.classList.remove('paren-earn-pop');
        }
      }

      if (slot.bankChip) {
        const showBank = hasTimer && !p.isBot;
        slot.bankChip.classList.toggle('hidden', !showBank);
        if (showBank) {
          const nextBank = '+' + Math.max(0, Math.ceil((p.timeBankMs || 0) / 1000)) + 's';
          if (slot.bankChip.textContent !== nextBank) slot.bankChip.textContent = nextBank;
        }
      }

      if (p.wasDisqualified) {
        slot.timeoutBadge.classList.remove('hidden');
        const nextDisq = p.isBot ? 'Bot devraldı' : 'Elendi';
        if (slot.timeoutBadge.textContent !== nextDisq) slot.timeoutBadge.textContent = nextDisq;
        slot.timeoutBadge.title = '3 ardışık süre aşımı';
      } else if ((p.consecutiveTimeouts || 0) > 0) {
        slot.timeoutBadge.classList.remove('hidden');
        const tCount = Number(p.consecutiveTimeouts) | 0;
        const nextHtml = App.UI_ICONS.clock + ' ' + tCount + '/3';
        if (slot.timeoutBadge.dataset.tc !== String(tCount)) {
          slot.timeoutBadge.dataset.tc = String(tCount);
          slot.timeoutBadge.innerHTML = nextHtml;
        }
        slot.timeoutBadge.title = 'Ardışık süre aşımı';
      } else {
        slot.timeoutBadge.classList.add('hidden');
        delete slot.timeoutBadge.dataset.tc;
      }

      if (spectator) {
        for (let k = 0; k < slot.miniNumEls.length; k++) {
          const el = slot.miniNumEls[k];
          if (k < p.handNums.length) {
            const v = String(p.handNums[k].value);
            if (el.textContent !== v) el.textContent = v;
            el.classList.remove('hidden');
          } else {
            el.classList.add('hidden');
          }
        }
        for (let k = 0; k < slot.miniOpEls.length; k++) {
          const el = slot.miniOpEls[k];
          if (k < p.handOps.length) {
            const v = E.displayOp(p.handOps[k].value);
            if (el.textContent !== v) el.textContent = v;
            el.classList.remove('hidden');
          } else {
            el.classList.add('hidden');
          }
        }
      }
    }
    syncDisconnectCountdownLoop();
  }

  function stopDisconnectCountdownLoop() {
    if (ui.dcCountdownInterval !== null) {
      clearInterval(ui.dcCountdownInterval);
      ui.dcCountdownInterval = null;
    }
  }

  function syncDisconnectCountdownLoop() {
    const hasDc = Boolean(
      ui.onlineMode &&
      App.getGame() &&
      !App.isGameEnded() &&
      ui.onlineRoom &&
      Array.isArray(ui.onlineRoom.seats) &&
      ui.onlineRoom.seats.some((s) => !s.isBot && !s.connected && !s.botTakenOver && s.disconnectDeadlineTs)
    );
    if (!hasDc) {
      stopDisconnectCountdownLoop();
      return;
    }
    if (ui.dcCountdownInterval !== null) return;
    ui.dcCountdownInterval = setInterval(() => {
      const els = document.querySelectorAll('.seat-dc-countdown[data-dc-deadline]');
      if (els.length === 0) {
        stopDisconnectCountdownLoop();
        return;
      }
      const now = Date.now();
      for (let i = 0; i < els.length; i++) {
        const dl = Number(els[i].dataset.dcDeadline) || 0;
        const rem = Math.max(0, Math.ceil((dl - now) / 1000));
        els[i].innerHTML = App.UI_ICONS.clock + ' ' + rem + ' sn';
      }
    }, 1000);
  }

  function initBoardDOM() {
    const wrap = $('board-wrap');
    wrap.style.setProperty('--board-size', String(App.getGame().size));

    const grid = $('board-grid');
    grid.innerHTML = '';
    ['tl', 'tr', 'bl', 'br'].forEach((pos) => {
      const brk = document.createElement('span');
      brk.className = 'board-bracket ' + pos;
      brk.setAttribute('aria-hidden', 'true');
      grid.appendChild(brk);
    });
    ui.boardCells = [];
    ui.cellsByValue = new Map();
    ui.highlightedCells = [];
    ui.lastAnimatedMoveKey = null;
    ui.scoreboardDom = null;
    ui.lastHandHideCards = null;

    const corner = document.createElement('div');
    grid.appendChild(corner);

    for (let c = 0; c < App.getGame().size; c++) {
      const h = document.createElement('div');
      h.className = 'board-coord';
      h.textContent = String.fromCharCode(65 + c);
      grid.appendChild(h);
    }

    for (let r = 0; r < App.getGame().size; r++) {
      const rh = document.createElement('div');
      rh.className = 'board-coord';
      rh.textContent = String(r + 1);
      grid.appendChild(rh);

      const rowBtns = [];
      for (let c = 0; c < App.getGame().size; c++) {
        const cell = App.getGame().board[r][c];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'board-cell';
        btn.dataset.r = String(r);
        btn.dataset.c = String(c);
        btn.dataset.owner = '';
        btn.dataset.seal = '0';
        const baseAria = E.coordLabel(r, c) + ', sayı ' + cell.value + ', boş';
        btn.dataset.baseAria = baseAria;
        btn.setAttribute('aria-label', baseAria);
        btn.textContent = String(cell.value);
        grid.appendChild(btn);
        rowBtns.push(btn);

        let bucket = ui.cellsByValue.get(cell.value);
        if (!bucket) {
          bucket = [];
          ui.cellsByValue.set(cell.value, bucket);
        }
        bucket.push({ r, c, btn });
      }
      ui.boardCells.push(rowBtns);
    }
  }

  function syncBoardOwnership() {
    if (!App.getGame() || ui.boardCells.length !== App.getGame().size) return;

    const winIndexMap = new Map();
    for (let i = 0; i < App.getGame().winningCells.length; i++) {
      winIndexMap.set(App.getGame().winningCells[i].r + ',' + App.getGame().winningCells[i].c, i);
    }

    const moveKey = App.getGame().lastMoveCell
      ? (App.getGame().turnNumber + ':' + App.getGame().lastMoveCell.r + ',' + App.getGame().lastMoveCell.c + ':' + App.getGame().moveLog.length)
      : null;
    const animateLastMove = moveKey !== ui.lastAnimatedMoveKey;
    let pendingAnim = null;

    for (let r = 0; r < App.getGame().size; r++) {
      for (let c = 0; c < App.getGame().size; c++) {
        const cell = App.getGame().board[r][c];
        const btn = ui.boardCells[r][c];
        const ownerKey = cell.owner === null ? '' : String(cell.owner);
        const sl = cell.sealLevel || 0;
        const sealKey = String(sl);

        if (ownerKey !== btn.dataset.owner || sealKey !== btn.dataset.seal) {
          btn.dataset.owner = ownerKey;
          btn.dataset.seal = sealKey;
          if (cell.owner === null) {
            btn.classList.remove('owned', 'sealed', 'sealed-2');
            btn.style.backgroundColor = '';
            btn.style.borderColor = '';
            btn.style.color = '';
            delete btn.dataset.cbShape;
            btn.textContent = String(cell.value);
          } else {
            const owner = App.getGame().players[cell.owner];
            btn.classList.add('owned');
            btn.style.backgroundColor = App.safeHexColor(owner.color && owner.color.hex, '#2456A8');
            btn.style.borderColor = App.safeHexColor(owner.color && owner.color.border, '#1A3F7D');
            btn.style.color = '#ffffff';
            btn.dataset.cbShape = App.getPlayerShape(cell.owner, cell.ownerTeam, App.getGame().teamMode);
            btn.classList.toggle('sealed', sl > 0);
            btn.classList.toggle('sealed-2', sl >= 2);
            if (sl > 0) {
              btn.innerHTML = String(Number(cell.value) | 0) + App.renderSealBadges(sl);
            } else {
              btn.textContent = String(Number(cell.value) | 0);
            }
          }
          let baseAria = E.coordLabel(r, c) + ', sayı ' + cell.value;
          if (cell.owner === null) {
            baseAria += ', boş';
          } else {
            const ownerInfo = App.getGame().players[cell.owner];
            baseAria += ', ' + App.displayPlayerName(ownerInfo) + (sl >= 2 ? ', Çift Mühür (Kırılmaz)' : sl === 1 ? ', Tek Mühür' : ', Açık');
          }
          btn.dataset.baseAria = baseAria;
          btn.setAttribute('aria-label', baseAria);
        }

        const winIdx = winIndexMap.get(r + ',' + c);
        if (winIdx !== undefined) {
          btn.classList.add('winning-cell');
          btn.style.setProperty('--win-i', String(winIdx));
        } else {
          btn.classList.remove('winning-cell');
          btn.style.removeProperty('--win-i');
        }

        if (animateLastMove) {
          const isLast = Boolean(App.getGame().lastMoveCell && App.getGame().lastMoveCell.r === r && App.getGame().lastMoveCell.c === c);
          btn.classList.toggle('last-move-cell', isLast);
          if (isLast && !prefersReducedMotion()) {
            let topEntry = null;
            const logArr = App.getGame().moveLog || [];
            for (let li = 0; li < logArr.length; li++) {
              if (logArr[li].type !== 'reshuffle') {
                topEntry = logArr[li];
                break;
              }
            }
            pendingAnim = {
              btn,
              isSteal: Boolean(topEntry && topEntry.type === 'steal'),
              sealLevel: sl,
              earnedParen: Boolean(topEntry && topEntry.earnedParen)
            };
          }
        }
      }
    }

    if (pendingAnim) {
      const { btn, isSteal, sealLevel, earnedParen } = pendingAnim;
      if (btn._animTimer) {
        clearTimeout(btn._animTimer);
        btn._animTimer = null;
      }
      btn.classList.remove('tile-claim-pop', 'tile-steal-pop');
      const staleSb = sealLevel > 0 ? btn.querySelector('.seal-badges') : null;
      if (staleSb) staleSb.classList.remove('seal-stamp-in');
      requestAnimationFrame(() => {
        if (!btn.isConnected) return;
        const rect = {
          left: btn.offsetLeft,
          top: btn.offsetTop,
          width: btn.offsetWidth,
          height: btn.offsetHeight
        };
        btn.classList.remove('tile-claim-pop', 'tile-steal-pop');
        btn.classList.add(isSteal ? 'tile-steal-pop' : 'tile-claim-pop');
        spawnTileRipple(btn, rect);
        if (isSteal) spawnStealSparks(btn, rect);
        const sb = sealLevel > 0 ? btn.querySelector('.seal-badges') : null;
        if (sb) sb.classList.add('seal-stamp-in');
        if (earnedParen) spawnFloatParen(btn);
        btn._animTimer = setTimeout(() => {
          btn._animTimer = null;
          btn.classList.remove('tile-claim-pop', 'tile-steal-pop');
          if (sb) sb.classList.remove('seal-stamp-in');
        }, 620);
      });
    }

    if (animateLastMove) {
      ui.lastAnimatedMoveKey = moveKey;
    }
  }

  function syncBoardHighlights(evalRes) {
    if (!App.getGame() || ui.boardCells.length !== App.getGame().size) return 0;

    // O(1) clear only previously highlighted cells (typically 0-4 instead of scanning all 100)
    for (let i = 0; i < ui.highlightedCells.length; i++) {
      const prevBtn = ui.highlightedCells[i];
      prevBtn.classList.remove(
        'eligible-claim',
        'eligible-seal',
        'eligible-steal',
        'matching-locked',
        'pinned-target',
        'twin-hint'
      );
      if (prevBtn.title) prevBtn.title = '';
      if (prevBtn.dataset.baseAria) prevBtn.setAttribute('aria-label', prevBtn.dataset.baseAria);
    }
    ui.highlightedCells.length = 0;

    const highlightedSet = new Set();
    const markHighlighted = (btn) => {
      if (!highlightedSet.has(btn)) {
        highlightedSet.add(btn);
        ui.highlightedCells.push(btn);
      }
    };

    if (ui.pinnedTarget) {
      const pr = ui.pinnedTarget.r, pc = ui.pinnedTarget.c;
      if (ui.boardCells[pr] && ui.boardCells[pr][pc]) {
        const pBtn = ui.boardCells[pr][pc];
        pBtn.classList.add('pinned-target');
        markHighlighted(pBtn);
      }
      const twinOfPin = E.findTwinCell(App.getGame(), pr, pc);
      if (twinOfPin && ui.boardCells[twinOfPin.r] && ui.boardCells[twinOfPin.r][twinOfPin.c]) {
        const tBtn = ui.boardCells[twinOfPin.r][twinOfPin.c];
        tBtn.classList.add('twin-hint');
        markHighlighted(tBtn);
      }
    }

    const canInteract = App.canHumanBuild();
    if (!canInteract || !evalRes || !evalRes.valid) return 0;

    const matches = ui.cellsByValue.get(evalRes.value);
    if (!matches || matches.length === 0) return 0;

    let eligibleCount = 0;
    for (let i = 0; i < matches.length; i++) {
      const { r, c, btn } = matches[i];
      const cell = App.getGame().board[r][c];
      const claimInfo = E.getCellClaimInfo(App.getGame(), r, c, evalRes);
      let ariaLabel = btn.dataset.baseAria || (E.coordLabel(r, c) + ', sayı ' + cell.value);
      let title = '';

      if (claimInfo.allowed) {
        eligibleCount++;
        if (claimInfo.kind === 'steal') {
          btn.classList.add('eligible-steal');
          ariaLabel += ', çalınabilir';
        } else if (claimInfo.kind === 'seal') {
          btn.classList.add('eligible-seal');
          ariaLabel += ', alınabilir';
        } else {
          btn.classList.add('eligible-claim');
          ariaLabel += claimInfo.willEarnParen ? ', alınabilir (+1 parantez)' : ', alınabilir';
        }
      } else {
        btn.classList.add('matching-locked');
      }

      if (btn.title) btn.title = '';
      btn.setAttribute('aria-label', ariaLabel);
      markHighlighted(btn);
    }

    return eligibleCount;
  }

  function renderPinnedTarget(evalRes) {
    const bar = $('pinned-target-bar');
    if (!ui.pinnedTarget || ui.swapMode || App.isGameEnded()) {
      bar.classList.add('hidden');
      return;
    }
    const val = ui.pinnedTarget.value;
    const pinnedCell = App.getGame().board[ui.pinnedTarget.r][ui.pinnedTarget.c];
    let ownerText = '';
    if (pinnedCell.owner !== null) {
      const sl = pinnedCell.sealLevel || 0;
      const sealTxt = sl >= 2 ? 'Kırılmaz' : (sl === 1 ? '2 ()' : '1 ()');
      ownerText = ' · ' + sealTxt;
    }
    let curText = '';
    let curFrac = null;
    if (evalRes && evalRes.exactFraction) curFrac = evalRes.exactFraction;
    else {
      const partial = E.evaluatePartialPreview(ui.tokens);
      if (partial && partial.ok) curFrac = partial.fraction;
    }

    if (curFrac) {
      const curNum = curFrac.n / curFrac.d;
      const diff = curNum - val;
      if (curFrac.d === 1 && diff === 0) {
        curText = ' · Eşleşti';
      } else {
        const absDiff = Math.abs(diff);
        const absStr = Number.isInteger(absDiff) ? String(absDiff) : absDiff.toFixed(2).replace('.', ',');
        const dirTxt = diff > 0 ? 'fazla' : 'eksik';
        curText = ' · ' + absStr + ' ' + dirTxt;
      }
    }

    $('pinned-target-text').textContent = 'Hedef: ' + val + ownerText + curText;
    bar.classList.remove('hidden');
  }

  function updateHoverHint(evalResOpt) {
    const hint = $('hover-hint');
    if (!App.getGame() || !ui.hoveredCell) {
      hint.textContent = '';
      return;
    }
    const { r, c } = ui.hoveredCell;
    const cell = App.getGame().board[r][c];
    const coord = E.coordLabel(r, c);
    const evalRes = evalResOpt !== undefined
      ? evalResOpt
      : (App.canHumanBuild() ? E.evaluateExpression(ui.tokens) : null);
    const claimInfo = (App.canHumanBuild() && evalRes)
      ? E.getCellClaimInfo(App.getGame(), r, c, evalRes)
      : { allowed: false };
    if (claimInfo && claimInfo.allowed) {
      if (claimInfo.kind === 'steal') {
        hint.textContent = coord + ' · ' + cell.value + ' — ' +
          ((cell.sealLevel || 0) === 1 ? 'Mührü kır ve al' : 'Çal ve mühürle');
      } else if (claimInfo.kind === 'seal') {
        hint.textContent = coord + ' · ' + cell.value + ' — ' +
          (claimInfo.newSealLevel === 2 ? 'Kırılmaz al' : 'Mühürlü al');
      } else {
        hint.textContent = coord + ' · ' + cell.value + ' — ' +
          (claimInfo.willEarnParen ? 'Al · +1 ()' : 'Al');
      }
    } else if (ui.pinnedTarget && ui.pinnedTarget.r === r && ui.pinnedTarget.c === c) {
      const twin = E.findTwinCell(App.getGame(), r, c);
      hint.textContent = coord + ' · ' + cell.value + ' — Hedef' + (twin ? (' (ikizi ' + E.coordLabel(twin.r, twin.c) + ')') : '');
    } else if (ui.pinnedTarget && cell.value === ui.pinnedTarget.value) {
      hint.textContent = coord + ' · ' + cell.value + ' — Hedefin ikizi';
    } else if (cell.owner !== null) {
      const owner = App.getGame().players[cell.owner];
      const sl = cell.sealLevel || 0;
      const viewer = App.getLocalHandPlayer() || App.getGame().players[App.getGame().currentPlayerIndex];
      const sameTeam = App.getGame().teamMode && cell.ownerTeam === viewer.teamId;
      let statusLabel;
      if (sameTeam && owner.index !== viewer.index) statusLabel = ' (Takım)';
      else if (sl >= 2) statusLabel = ' — Kırılmaz';
      else if (sl === 1) statusLabel = ' — Kırmak için 2 ()';
      else statusLabel = ' — Çalmak için 1 ()';
      hint.textContent = coord + ' · ' + cell.value + ' · ' + App.displayPlayerName(owner) + statusLabel;
    } else {
      hint.textContent = coord + ' · ' + cell.value + ' — Hedefle';
    }
  }

  function makeGap(idx, isHumanTurn) {
    const gap = document.createElement('span');
    gap.className = 'expr-gap' + (isHumanTurn && !ui.swapMode && ui.caretIndex === idx ? ' has-caret' : '');
    if (isHumanTurn && !ui.swapMode) {
      gap.title = 'İmleci buraya taşı';
      gap.addEventListener('click', (e) => {
        e.stopPropagation();
        ui.caretIndex = idx;
        renderExpressionBuilder(E.evaluateExpression(ui.tokens), ui.lastEligibleCount);
      });
    }
    return gap;
  }

  function renderExpressionBuilder(evalRes, eligibleCount) {
    const display = $('expr-display');
    display.innerHTML = '';
    display.classList.remove('valid', 'seal', 'warn', 'error');

    const player = App.getGame().players[App.getGame().currentPlayerIndex];
    const localPlayer = App.getLocalHandPlayer() || player;
    const isHumanTurn = App.canHumanAct();

    const tokensWrap = document.createElement('div');
    tokensWrap.className = 'expr-tokens-wrap';

    if (ui.tokens.length === 0) {
      if (isHumanTurn && !ui.swapMode) tokensWrap.appendChild(makeGap(0, true));
      const ph = document.createElement('span');
      ph.className = 'expr-placeholder';
      ph.textContent = ui.swapMode
        ? '—'
        : (App.isGameEnded()
          ? 'Oyun bitti.'
          : (ui.spectatorPaused
            ? 'Duraklatıldı.'
            : (isHumanTurn
              ? 'İşlem kur…'
              : (player.isBot
                ? App.displayPlayerName(player) + ' oynuyor…'
                : (ui.onlineMode ? (App.displayPlayerName(player) + ' oynuyor…') : '—')))));
      tokensWrap.appendChild(ph);
      display.appendChild(tokensWrap);
    } else {
      const badSet = new Set();
      if (evalRes) {
        if (evalRes.redundantIndices) evalRes.redundantIndices.forEach(i => badSet.add(i));
        if (evalRes.uselessIndices) evalRes.uselessIndices.forEach(i => badSet.add(i));
      }

      const enterIdx = typeof ui.lastInsertedIdx === 'number' ? ui.lastInsertedIdx : -1;
      ui.lastInsertedIdx = -1;

      tokensWrap.appendChild(makeGap(0, isHumanTurn));
      for (let i = 0; i < ui.tokens.length; i++) {
        const t = ui.tokens[i];
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'expr-token';
        if (i === enterIdx && !prefersReducedMotion()) chip.classList.add('token-enter');
        chip.title = 'Kaldırmak için tıkla';

        let sym = '';
        if (t.type === 'num') { sym = String(t.value); chip.textContent = sym; }
        else if (t.type === 'op') { sym = E.displayOp(t.value); chip.classList.add('op'); chip.textContent = sym; }
        else if (t.type === 'lparen') { sym = '('; chip.classList.add('paren'); chip.textContent = sym; }
        else { sym = ')'; chip.classList.add('paren'); chip.textContent = sym; }
        chip.setAttribute('aria-label', 'İfade öğesi: ' + sym + ' (kaldır)');

        if (badSet.has(i)) chip.classList.add('redundant');

        chip.disabled = !isHumanTurn || ui.swapMode;
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          ui.tokens.splice(i, 1);
          if (i < ui.caretIndex) ui.caretIndex--;
          ui.caretIndex = Math.max(0, Math.min(ui.caretIndex, ui.tokens.length));
          ui.lastErrorCode = null;
          App.playSfx('deleteTap');
          renderDraft();
        });
        tokensWrap.appendChild(chip);
        tokensWrap.appendChild(makeGap(i + 1, isHumanTurn));
      }
      display.appendChild(tokensWrap);

      let resultText = '';
      let resultCls = '';
      if (evalRes) {
        if (evalRes.valid) {
          const cnt = typeof eligibleCount === 'number' ? eligibleCount : (ui.lastEligibleCount || 0);
          resultText = '= ' + evalRes.value;
          if (cnt > 0) {
            const boxCls = evalRes.parenPairs > 0 ? 'seal' : 'valid';
            display.classList.add(boxCls);
            resultCls = evalRes.parenPairs > 0 ? 'seal' : 'ok';
          } else {
            display.classList.add('warn');
            resultCls = 'warn';
          }
        } else if (
          evalRes.errorCode === 'redundant_paren' ||
          evalRes.errorCode === 'useless_term' ||
          evalRes.errorCode === 'div_zero' ||
          evalRes.errorCode === 'syntax' ||
          evalRes.errorCode === 'paren_unbalanced' ||
          evalRes.errorCode === 'empty_paren'
        ) {
          display.classList.add('error');
        }
      }
      if (!resultText && ui.tokens.length >= 3) {
        const partial = E.evaluatePartialPreview(ui.tokens);
        if (partial && partial.ok) {
          resultText = '= ' + (partial.fraction.d === 1 ? partial.fraction.n : E.formatFraction(partial.fraction));
          resultCls = 'is-partial';
        }
      }
      if (resultText) {
        const resBadge = document.createElement('span');
        resBadge.className = 'expr-result-badge ' + resultCls;
        resBadge.textContent = resultText;
        display.appendChild(resBadge);
      }
    }

    const ps = App.getParenState();
    const usedParenSlots = Math.max(ps.totalLparens, ps.totalRparens);
    const budgetRemaining = Math.max(0, localPlayer.parensLeft - usedParenSlots);
    $('btn-lparen').disabled = !isHumanTurn || ui.swapMode || budgetRemaining <= 0;
    $('btn-rparen').disabled = !isHumanTurn || ui.swapMode || ps.openGlobal <= 0 || ps.openBeforeCaret <= 0;
    $('btn-wrap-paren').disabled = !isHumanTurn || ui.swapMode || ui.tokens.length < 3 || budgetRemaining <= 0 || ps.openGlobal !== 0 || ps.unmatchedRparens !== 0;

    $('paren-budget-label').textContent = '';

    $('btn-backspace').disabled = !isHumanTurn || ui.swapMode || ui.caretIndex === 0;
    $('btn-clear').disabled = !isHumanTurn || ui.swapMode || ui.tokens.length === 0;
  }

  function renderEvalStatus(evalRes, eligibleCount) {
    const el = $('eval-status');
    el.className = 'eval-status';
    if (!App.getGame()) return;

    if (App.getGame().winnerTeam !== null) {
      el.classList.add('ok');
      const reason = App.getGame().endedByFullBoard ? ' (tahta doldu)' : (App.getGame().endedByStalemate ? ' (kilitlenme puanıyla)' : '');
      el.textContent = App.getGame().teams[App.getGame().winnerTeam].name + reason + ' kazandı!';
      return;
    }
    if (App.getGame().winner !== null) {
      el.classList.add('ok');
      const reason = App.getGame().endedByForfeit
        ? ' (hükmen)'
        : (App.getGame().endedByFullBoard ? ' (tahta doldu)' : (App.getGame().endedByStalemate ? ' (kilitlenme puanıyla)' : ''));
      el.textContent = App.displayPlayerName(App.getGame().players[App.getGame().winner], App.getGame().winner) + reason + ' kazandı!';
      return;
    }
    if (App.getGame().isDraw) {
      el.textContent = App.getGame().endedByFullBoard ? 'Tahta doldu — oyun berabere bitti.' : 'Oyun berabere bitti.';
      return;
    }
    if (ui.privacyActive) {
      el.textContent = '';
      return;
    }
    if (ui.spectatorPaused) {
      el.textContent = 'İzleyici modu duraklatıldı — devam etmek için ▶ Devam Et.';
      return;
    }
    const player = App.getGame().players[App.getGame().currentPlayerIndex];
    const pName = App.displayPlayerName(player);
    if (player.isBot || ui.isBotThinking) {
      el.textContent = '';
      return;
    }
    if (App.getUiPhase() === 'waiting_opponent') {
      el.textContent = '';
      return;
    }
    if (ui.onlinePendingMove) {
      el.textContent = 'Gönderiliyor…';
      return;
    }
    if (ui.swapMode) {
      el.textContent = '';
      return;
    }
    if (!evalRes || ui.tokens.length === 0) {
      ui.lastErrorCode = null;
      const deadSt = App.getCachedDeadStatus();
      if (deadSt.canFreeRedraw) {
        el.textContent = '';
      } else if (deadSt.isDead && !deadSt.noBoardTargets && deadSt.redrawsUsed >= deadSt.maxRedraws) {
        el.classList.add('warn');
        el.textContent = 'Hamle yok — kart değiştirerek tur geç';
      } else if (deadSt.noBoardTargets) {
        el.classList.add('warn');
        el.textContent = 'Alınabilir kare yok — kart değiştir';
      } else {
        el.textContent = player.parensLeft === 0
          ? 'Parantez bitti · 3 işlemli hamle +1 () verir'
          : '';
      }
      return;
    }

    if (!evalRes.valid) {
      const isOuterWrap = evalRes.errorCode === 'redundant_paren' && Boolean(evalRes.isOuterWrapOnly);
      const isHardErr = !isOuterWrap && (evalRes.errorCode === 'redundant_paren' || evalRes.errorCode === 'useless_term' ||
        evalRes.errorCode === 'div_zero' || evalRes.errorCode === 'syntax' || evalRes.errorCode === 'empty_paren');
      if (isHardErr && ui.lastErrorCode !== evalRes.errorCode) {
        App.playSfx('error');
      }
      ui.lastErrorCode = evalRes.errorCode;
      if (evalRes.errorCode === 'redundant_paren' || evalRes.errorCode === 'useless_term' ||
          evalRes.errorCode === 'paren_unbalanced' || evalRes.errorCode === 'div_zero' ||
          evalRes.errorCode === 'syntax' || evalRes.errorCode === 'empty_paren') {
        el.classList.add('err');
        el.innerHTML = App.UI_ICONS.ban + ' ' + App.escapeHtml(evalRes.errorMessage);
      } else if (evalRes.errorCode === 'non_integer' || evalRes.errorCode === 'non_positive') {
        el.classList.add('warn');
        el.textContent = evalRes.errorMessage;
      } else {
        el.textContent = evalRes.errorMessage;
      }
      return;
    }

    ui.lastErrorCode = null;
    if (evalRes.parenPairs > player.parensLeft) {
      el.classList.add('err');
      el.textContent = 'Parantez hakkın yetersiz (kalan: ' + player.parensLeft + ')';
      return;
    }

    if (eligibleCount === 0) {
      el.classList.add('warn');
      if (!E.getBoardTargetSet(App.getGame().size).has(evalRes.value)) {
        el.textContent = evalRes.value + ' tahtada yok';
      } else {
        let totalMatch = 0;
        let friendlyCount = 0;
        let doubleSealedCount = 0;
        for (let r = 0; r < App.getGame().size; r++) {
          for (let c = 0; c < App.getGame().size; c++) {
            const cell = App.getGame().board[r][c];
            if (cell.value !== evalRes.value) continue;
            totalMatch++;
            if (cell.owner !== null) {
              if (cell.ownerTeam === player.teamId) friendlyCount++;
              else if ((cell.sealLevel || 0) >= 2) doubleSealedCount++;
            }
          }
        }
        if (totalMatch > 0 && friendlyCount === totalMatch) {
          el.textContent = evalRes.value + ' kareleri zaten ' + (App.getGame().teamMode ? 'takımında' : 'sende');
        } else if (totalMatch > 0 && friendlyCount + doubleSealedCount === totalMatch) {
          el.textContent = evalRes.value + ' kırılmaz mühürlü';
        } else if (evalRes.parenPairs === 0) {
          el.textContent = evalRes.value + ' dolu — 1 () gerekir';
        } else if (evalRes.parenPairs === 1) {
          el.textContent = evalRes.value + ' mühürlü — 2 () gerekir';
        } else {
          el.textContent = evalRes.value + ' için uygun kare yok';
        }
      }
      return;
    }

    if (evalRes.parenPairs >= 2) {
      el.classList.add('seal');
      el.innerHTML = App.renderInlineShield(2) + ' Kare seç · Kırılmaz al';
    } else if (evalRes.parenPairs === 1) {
      el.classList.add('seal');
      el.innerHTML = App.renderInlineShield(1) + ' Kare seç · Mühürle veya çal';
    } else {
      el.classList.add('ok');
      const maxP = App.getGame().maxParens || App.getGame().initialParens;
      const earnNote = (evalRes.parenPairs === 0 && (evalRes.opCount || 0) >= 3 && player.parensLeft < maxP)
        ? ' · +1 ()'
        : '';
      el.innerHTML = App.UI_ICONS.check + ' Parlayan kareye dokun' + earnNote;
    }
  }

  function syncHandUsedState() {
    if (!App.canHumanBuild()) return;
    const usedIds = App.getUsedCardIds();

    let freeNums = 0;
    const numBtns = $('hand-nums').querySelectorAll('button[data-card-id]');
    for (let i = 0; i < numBtns.length; i++) {
      const btn = numBtns[i];
      const isUsed = usedIds.has(btn.dataset.cardId);
      btn.classList.toggle('used', isUsed);
      btn.disabled = isUsed;
      if (!isUsed) freeNums++;
    }

    let freeOps = 0;
    const opBtns = $('hand-ops').querySelectorAll('button[data-card-id]');
    for (let i = 0; i < opBtns.length; i++) {
      const btn = opBtns[i];
      const isUsed = usedIds.has(btn.dataset.cardId);
      btn.classList.toggle('used', isUsed);
      btn.disabled = isUsed;
      if (!isUsed) freeOps++;
    }

    const player = App.getLocalHandPlayer();
    if (!player) return;
    if ($('num-left-label')) $('num-left-label').textContent = freeNums + '/' + (player.handNums ? player.handNums.length : 0);
    if ($('op-left-label')) $('op-left-label').textContent = freeOps + '/' + (player.handOps ? player.handOps.length : 0);
  }

  function renderHand() {
    const activePlayer = App.getGame().players[App.getGame().currentPlayerIndex];
    const player = App.getLocalHandPlayer();
    const usedIds = App.getUsedCardIds();
    const spectator = !ui.onlineMode && App.isSpectatorMode();
    const isMyOnlineTurn = ui.onlineMode && App.getGame().currentPlayerIndex === ui.onlineViewerIndex && !activePlayer.isBot;
    const isBotHand = ui.onlineMode ? false : (activePlayer.isBot || ui.isBotThinking);
    const hideCards = ui.onlineMode ? false : ((isBotHand && !spectator) || ui.privacyActive);
    const locked = ui.onlineMode
      ? (!isMyOnlineTurn || App.isGameEnded())
      : (isBotHand || ui.privacyActive || App.isGameEnded());

    const handNums = (player && Array.isArray(player.handNums)) ? player.handNums : [];
    const handOps = (player && Array.isArray(player.handOps)) ? player.handOps : [];

    const canCheckDead = ui.onlineMode ? isMyOnlineTurn : (!hideCards && !isBotHand && !App.isGameEnded());
    const deadSt = canCheckDead ? App.getCachedDeadStatus() : null;
    const showDeadBanner = Boolean(deadSt && deadSt.canFreeRedraw && !ui.swapMode);
    const numIds = handNums.map(c => c.id + ':' + c.value).join(',');
    const opIds = handOps.map(c => c.id + ':' + c.value).join(',');
    const usedKey = Array.from(usedIds).sort().join(',');
    const swapKey = ui.swapMode ? Array.from(ui.swapSelectedIds).sort().join(',') : '';
    const activeDisplayName = App.displayPlayerName(activePlayer);
    const handSig = [
      numIds, opIds, usedKey, swapKey,
      locked ? '1' : '0', hideCards ? '1' : '0', spectator ? '1' : '0',
      isMyOnlineTurn ? '1' : '0', ui.privacyActive ? '1' : '0', ui.swapMode ? '1' : '0',
      activeDisplayName, showDeadBanner ? ('D' + deadSt.redrawsUsed) : '0',
      ui.onlinePendingMove ? '1' : '0',
      String(activePlayer.fastSwapsLeft || 0),
      App.getGame().usedFastSwapThisTurn ? '1' : '0'
    ].join('|');
    if (handSig === ui.lastHandSig) return;
    ui.lastHandSig = handSig;

    $('hand-title').textContent = ui.privacyActive
      ? 'Kartlar Gizli'
      : (spectator
        ? (activeDisplayName + '\'in Eli')
        : (hideCards ? (activeDisplayName + ' — Kapalı') : 'Kartların'));

    const logLen = App.getGame().moveLog.length;
    const topLog = App.getGame().moveLog[0];
    const justReshuffled = Boolean(topLog && topLog.type === 'reshuffle' && ui.lastReshuffleLogLen !== logLen);
    if (justReshuffled) ui.lastReshuffleLogLen = logLen;
    const isFlipReveal = Boolean(ui.forceHandFlip && !hideCards);
    ui.forceHandFlip = false;
    const ownerIdx = player ? player.index : -1;
    if ((App.getGame().turnNumber === 1 && logLen === 0) ||
        justReshuffled ||
        isFlipReveal ||
        (!hideCards && ui.lastHandOwnerIdx !== undefined && ui.lastHandOwnerIdx !== ownerIdx)) {
      seenCardIds.clear();
    }
    if (!hideCards) ui.lastHandOwnerIdx = ownerIdx;
    const animateDeals = !hideCards && !spectator && !prefersReducedMotion();
    const dealClass = isFlipReveal ? 'card-flip-reveal' : 'card-deal-in';
    let dealIdx = 0;

    const numsWrap = $('hand-nums');
    const opsWrap = $('hand-ops');
    let freeNums = 0;
    let freeOps = 0;
    const canReuse =
      !animateDeals &&
      !ui.swapMode &&
      ui.lastHandHideCards === hideCards &&
      numsWrap.children.length === handNums.length &&
      opsWrap.children.length === handOps.length;

    if (canReuse) {
      if (hideCards) {
        freeNums = handNums.length;
        freeOps = handOps.length;
      } else {
        for (let i = 0; i < handNums.length; i++) {
          const card = handNums[i];
          const btn = numsWrap.children[i];
          const isUsed = usedIds.has(card.id);
          if (!isUsed) freeNums++;
          btn._card = card;
          if (btn.dataset.cardId !== card.id) btn.dataset.cardId = card.id;
          const lbl = String(card.value);
          if (btn._valEl && btn._valEl.textContent !== lbl) btn._valEl.textContent = lbl;
          const aria = 'Sayı kartı: ' + lbl;
          if (btn.getAttribute('aria-label') !== aria) btn.setAttribute('aria-label', aria);
          btn.classList.toggle('used', isUsed);
          btn.classList.remove('swap-selected', 'card-deal-in', 'card-flip-reveal');
          btn.disabled = locked || isUsed;
        }
        for (let i = 0; i < handOps.length; i++) {
          const card = handOps[i];
          const btn = opsWrap.children[i];
          const isUsed = usedIds.has(card.id);
          if (!isUsed) freeOps++;
          btn._card = card;
          if (btn.dataset.cardId !== card.id) btn.dataset.cardId = card.id;
          const lbl = E.displayOp(card.value);
          if (btn._valEl && btn._valEl.textContent !== lbl) btn._valEl.textContent = lbl;
          const aria = 'Operatör kartı: ' + lbl;
          if (btn.getAttribute('aria-label') !== aria) btn.setAttribute('aria-label', aria);
          btn.classList.toggle('used', isUsed);
          btn.classList.remove('swap-selected', 'card-deal-in', 'card-flip-reveal');
          btn.disabled = locked || isUsed;
        }
      }
    } else {
      numsWrap.innerHTML = '';
      for (let i = 0; i < handNums.length; i++) {
        const card = handNums[i];
        const isUsed = !ui.swapMode && !hideCards && usedIds.has(card.id);
        if (!isUsed) freeNums++;

        const btn = document.createElement('button');
        btn.type = 'button';
        if (hideCards) {
          btn.className = 'game-card card-back';
          btn.textContent = '';
          btn.setAttribute('aria-label', 'Gizli kart');
          btn.disabled = true;
        } else {
          btn.className = 'game-card num-card';
          btn.dataset.cardId = card.id;
          btn._card = card;
          btn._valEl = fillCardFace(btn, String(card.value), false);
          btn.setAttribute('aria-label', 'Sayı kartı: ' + card.value);
          if (animateDeals && !seenCardIds.has(card.id)) {
            btn.classList.add(dealClass, 'deal-d' + Math.min(dealIdx++, 7));
            seenCardIds.add(card.id);
          }
          if (isUsed) btn.classList.add('used');
          if (ui.swapMode && ui.swapSelectedIds.has(card.id)) btn.classList.add('swap-selected');
          btn.disabled = locked || isUsed;
          btn.addEventListener('click', () => {
            if (btn._card) App.handleCardClick(btn._card);
          });
        }
        numsWrap.appendChild(btn);
      }

      opsWrap.innerHTML = '';
      for (let i = 0; i < handOps.length; i++) {
        const card = handOps[i];
        const isUsed = !ui.swapMode && !hideCards && usedIds.has(card.id);
        if (!isUsed) freeOps++;

        const btn = document.createElement('button');
        btn.type = 'button';
        if (hideCards) {
          btn.className = 'game-card op-card card-back';
          btn.textContent = '';
          btn.setAttribute('aria-label', 'Gizli kart');
          btn.disabled = true;
        } else {
          btn.className = 'game-card op-card';
          btn.dataset.cardId = card.id;
          btn._card = card;
          btn._valEl = fillCardFace(btn, E.displayOp(card.value), true);
          btn.setAttribute('aria-label', 'Operatör kartı: ' + E.displayOp(card.value));
          if (animateDeals && !seenCardIds.has(card.id)) {
            btn.classList.add(dealClass, 'deal-d' + Math.min(dealIdx++, 7));
            seenCardIds.add(card.id);
          }
          if (isUsed) btn.classList.add('used');
          if (ui.swapMode && ui.swapSelectedIds.has(card.id)) btn.classList.add('swap-selected');
          btn.disabled = locked || isUsed;
          btn.addEventListener('click', () => {
            if (btn._card) App.handleCardClick(btn._card);
          });
        }
        opsWrap.appendChild(btn);
      }
    }
    ui.lastHandHideCards = hideCards;

    if ($('num-left-label')) $('num-left-label').textContent = hideCards ? '?/5' : (freeNums + '/' + handNums.length);
    if ($('op-left-label')) $('op-left-label').textContent = hideCards ? '?/3' : (freeOps + '/' + handOps.length);

    $('dead-hand-banner').classList.toggle('hidden', !showDeadBanner);
    if (showDeadBanner) {
      $('dead-hand-text').innerHTML = App.UI_ICONS.bolt + ' Geçerli hamle yok · Ücretsiz yenile (' +
        ((Number(deadSt.redrawsUsed) | 0) + 1) + '/' + (Number(deadSt.maxRedraws) | 0) + ')';
      $('btn-free-redraw').disabled = false;
    }

    const fastSwapsLeft = activePlayer.fastSwapsLeft || 0;
    const canFast = fastSwapsLeft > 0 && !App.getGame().usedFastSwapThisTurn;

    const swapHintEl = $('swap-active-hint');
    swapHintEl.classList.toggle('hidden', !ui.swapMode);
    swapHintEl.textContent = canFast
      ? 'Değiştireceğin kartları seç · Sıra sende kalır.'
      : 'Değiştireceğin kartları seç · Tur geçer.';

    const toggleSwapBtn = $('btn-toggle-swap');
    toggleSwapBtn.classList.toggle('hidden', ui.swapMode);
    toggleSwapBtn.disabled = locked;
    toggleSwapBtn.innerHTML = canFast
      ? (App.UI_ICONS.bolt + ' Hızlı Değiştir (' + (Number(fastSwapsLeft) | 0) + ')')
      : (App.UI_ICONS.refresh + ' Kart Değiştir (Tur geçer)');

    $('swap-actions').classList.toggle('hidden', !ui.swapMode);

    const confirmBtn = $('btn-swap-confirm');
    confirmBtn.textContent = 'Değiştir (' + ui.swapSelectedIds.size + ')';
    confirmBtn.classList.toggle('btn-primary', canFast);
    confirmBtn.classList.toggle('btn-warn', !canFast);
    confirmBtn.disabled = locked || ui.swapSelectedIds.size === 0;
  }

  function renderLog() {
    if (ui.logCollapsed) {
      ui.logDirty = true;
      return;
    }
    ui.logDirty = false;
    const list = $('log-list');
    list.innerHTML = '';
    if (App.getGame().moveLog.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'log-empty';
      empty.textContent = 'Henüz hamle yapılmadı.';
      list.appendChild(empty);
      return;
    }

    const shown = App.getGame().moveLog.slice(0, 20);
    for (let i = 0; i < shown.length; i++) {
      const entry = shown[i];
      const item = document.createElement('div');
      item.className = 'log-item';
      item.style.borderLeftColor = App.safeHexColor(entry.playerColor);

      const entryName = App.escapeHtml(App.displayNameByIndex(entry.playerIndex, entry.playerName));
      if (entry.type === 'timeout_forfeit') {
        item.classList.add('is-err');
        item.style.borderLeftColor = '';
        item.innerHTML = App.UI_ICONS.ban + ' <strong>' + entryName + '</strong> süre aşımıyla elendi.';
      } else if (entry.type === 'timeout_bot_takeover') {
        const diffLbl = DIFF_LABELS[entry.botDifficulty] || 'Orta';
        item.classList.add('is-warn-strong');
        item.style.borderLeftColor = '';
        item.innerHTML = App.UI_ICONS.bot + ' <strong>' + entryName + '</strong> yerine Bot (' + App.escapeHtml(diffLbl) + ') geçti.';
      } else if (entry.type === 'timeout_pass') {
        item.classList.add('is-warn');
        item.style.borderLeftColor = '';
        item.innerHTML = App.UI_ICONS.clock + ' <strong>' + entryName + '</strong> süresi doldu · Pas (sonraki: ' + (Number(entry.nextLimitSec) | 0) + ' sn).';
      } else if (entry.type === 'reshuffle') {
        item.classList.add('is-reshuffle');
        item.style.borderLeftColor = '';
        if (entry.num && entry.op) {
          item.innerHTML = App.UI_ICONS.refresh + ' Desteler karıldı.';
        } else if (entry.num) {
          item.innerHTML = App.UI_ICONS.refresh + ' Sayı destesi karıldı.';
        } else {
          item.innerHTML = App.UI_ICONS.refresh + ' İşlem destesi karıldı.';
        }
      } else if (entry.type === 'dead_redraw') {
        item.classList.add('is-warn');
        item.style.borderLeftColor = '';
        item.innerHTML = App.UI_ICONS.bolt + ' <strong>' + entryName + '</strong> elini yeniledi (' + (Number(entry.attempt) | 0) + '/' + (Number(entry.maxAttempts) | 0) + ').';
      } else if (entry.type === 'fast_swap') {
        const parts = [];
        const nCnt = Number(entry.numCount) | 0;
        const oCnt = Number(entry.opCount) | 0;
        if (nCnt > 0) parts.push(nCnt + ' sayı');
        if (oCnt > 0) parts.push(oCnt + ' işlem');
        item.classList.add('is-fast-swap');
        item.style.borderLeftColor = '';
        item.innerHTML = App.UI_ICONS.bolt + ' <strong>' + entryName + '</strong> hızlı değiştirdi (' + parts.join(', ') + ').';
      } else if (entry.type === 'swap') {
        const parts = [];
        const nCnt = Number(entry.numCount) | 0;
        const oCnt = Number(entry.opCount) | 0;
        if (nCnt > 0) parts.push(nCnt + ' sayı');
        if (oCnt > 0) parts.push(oCnt + ' işlem');
        item.innerHTML = '<strong>' + entryName + '</strong> kart değiştirdi (' + parts.join(', ') + ').';
      } else {
        let tag = '';
        const sl = Number(entry.sealLevel) || 0;
        const shieldTxt = sl > 0 ? App.renderInlineShield(sl) : '';
        const hidePrev = ui.onlineMode && ui.onlineRoom && ui.onlineRoom.isPublic && uiPrefs.hidePublicNames;
        if (entry.type === 'steal') tag = ' ' + App.UI_ICONS.swords + ' <em>' + App.escapeHtml(hidePrev ? 'Rakipten' : (entry.prevOwnerName + '\'den')) + ' çaldı</em>' + (shieldTxt ? (' ' + shieldTxt) : '');
        else if (entry.type === 'seal') tag = shieldTxt ? (' ' + shieldTxt) : '';
        const earnTag = entry.earnedParen ? ' <span class="earn-badge">+1 ()</span>' : '';
        item.innerHTML = '<strong>' + entryName + '</strong> → <strong>' + App.escapeHtml(entry.coord) + ' (' + (Number(entry.target) | 0) + ')</strong>: ' +
          '<span class="log-expr">' + App.escapeHtml(entry.expression) + '</span>' + tag + earnTag;
      }
      list.appendChild(item);
    }
  }

  function renderPrivacyOverlay() {
    const overlay = $('privacy-overlay');
    const group = overlay ? overlay.parentElement : null;
    if (!ui.privacyActive || !App.getGame() || App.isGameEnded()) {
      overlay.classList.add('hidden');
      if (group) group.classList.remove('is-privacy');
      return;
    }
    const p = App.getGame().players[App.getGame().currentPlayerIndex];
    $('privacy-dot').style.backgroundColor = App.safeHexColor(p.color && p.color.hex, '#2456A8');
    $('privacy-title').textContent = 'Sıra: ' + p.name;
    $('reveal-hand-btn').textContent = 'Kartları Göster (' + p.name + ')';
    overlay.classList.remove('hidden');
    if (group) group.classList.add('is-privacy');
  }

  function showVictoryModal() {
    if (!App.getGame()) return;
    const badge = $('victory-badge');
    const title = $('victory-title');
    const sub = $('victory-subtitle');

    const isSquareWin = App.getGame().winPattern === 'square';
    const winPhrase = isSquareWin ? '2×2 kare' : '4\'lü sıra';

    const TROPHY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>';
    const DRAW_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18"/><path d="M5 7h14"/><path d="M3 14l2-7 2 7a2 2 0 0 1-4 0Z"/><path d="M17 14l2-7 2 7a2 2 0 0 1-4 0Z"/></svg>';

    if (App.getGame().winnerTeam !== null) {
      const tm = App.getGame().teams[App.getGame().winnerTeam];
      badge.style.backgroundColor = tm.color.hex;
      badge.innerHTML = TROPHY_SVG;
      title.textContent = tm.name + ' Kazandı!';
      sub.textContent = App.getGame().endedByFullBoard
        ? 'Tahta doldu — puan üstünlüğüyle kazandı.'
        : (App.getGame().endedByStalemate
          ? 'Puan üstünlüğüyle kazandı.'
          : (App.getGame().turnNumber + '. turda ' + winPhrase + '.'));
    } else if (App.getGame().winner !== null) {
      const w = App.getGame().players[App.getGame().winner];
      badge.style.backgroundColor = w.color.hex;
      badge.innerHTML = TROPHY_SVG;
      title.textContent = App.displayPlayerName(w, App.getGame().winner) + ' Kazandı!';
      sub.textContent = App.getGame().endedByForfeit
        ? 'Rakip süre aşımıyla elendi.'
        : (App.getGame().endedByFullBoard
          ? 'Tahta doldu — puan üstünlüğüyle kazandı.'
          : (App.getGame().endedByStalemate
            ? 'Puan üstünlüğüyle kazandı.'
            : ((w.wasDisqualified && w.isBot ? 'Bot devraldı · ' : '') + App.getGame().turnNumber + '. turda ' + winPhrase + '.')));
    } else {
      badge.style.backgroundColor = '#6a5b4c';
      badge.innerHTML = DRAW_SVG;
      title.textContent = 'Oyun Berabere!';
      sub.textContent = App.getGame().endedByFullBoard
        ? 'Tahta doldu — puanlar eşit.'
        : 'Hamle kalmadı — puanlar eşit.';
    }

    const stats = $('victory-stats');
    stats.innerHTML = '';
    for (let i = 0; i < App.getGame().players.length; i++) {
      const p = App.getGame().players[i];
      const div = document.createElement('div');
      div.className = 'victory-stat';
      div.style.boxShadow = 'inset 4px 0 0 ' + App.safeHexColor(p.color && p.color.hex, '#2456A8');
      const spentP = Number(typeof p.parensSpent === 'number' ? p.parensSpent : (App.getGame().initialParens - p.parensLeft)) | 0;
      const earnedP = Number(p.parensEarned) | 0;
      const disqTag = p.wasDisqualified ? (p.isBot ? ' · Bot devraldı' : ' · Elendi') : '';
      div.innerHTML = '<strong>' + App.escapeHtml(App.displayPlayerName(p, i)) + '</strong>' + disqTag + '<br>' +
        (Number(p.claimedCount) | 0) + ' kare (' + (Number(p.sealedCount) | 0) + ' mühür) · ' + spentP + ' parantez' +
        (earnedP > 0 ? ' (+' + earnedP + ')' : '');
      stats.appendChild(div);
    }

    const rematchBtn = $('victory-rematch-btn');
    if (ui.onlineMode) {
      const canRematch = Boolean(ui.onlineRoom && ui.onlineRoom.isHost && !ui.onlineRoom.isPublic);
      rematchBtn.classList.toggle('hidden', !canRematch);
      rematchBtn.textContent = 'Tekrar Oyna';
    } else {
      rematchBtn.classList.remove('hidden');
      rematchBtn.textContent = 'Tekrar Oyna';
    }

    App.openModal($('victory-modal'));
    if (App.getGame().winner !== null || App.getGame().winnerTeam !== null) {
      spawnVictoryConfetti();
    }
  }


  Object.assign(App, {
    renderDiscardModal,
    renderDraft,
    renderTurnState,
    renderTopbar,
    renderLastMoveToast,
    renderScoreboard,
    stopDisconnectCountdownLoop,
    syncDisconnectCountdownLoop,
    initBoardDOM,
    syncBoardOwnership,
    syncBoardHighlights,
    renderPinnedTarget,
    updateHoverHint,
    renderExpressionBuilder,
    renderEvalStatus,
    renderHand,
    renderLog,
    renderPrivacyOverlay,
    showVictoryModal
  });
})();
