(function () {
  'use strict';

  const App = window._MathGameApp;
  const { E, $, ui, uiPrefs, DIFF_LABELS } = App;
  const seenCardIds = new Set();
  const prefersReducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function spawnStealSparks(btn) {
    if (prefersReducedMotion()) return;
    for (let i = 0; i < 6; i++) {
      const sp = document.createElement('span');
      sp.className = 'tile-spark sp-' + i;
      sp.setAttribute('aria-hidden', 'true');
      btn.appendChild(sp);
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

  function spawnVictoryConfetti() {
    if (prefersReducedMotion()) return;
    const modal = $('victory-modal');
    if (!modal) return;
    const prev = modal.querySelector('.confetti-layer');
    if (prev) prev.remove();
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 24; i++) {
      const bit = document.createElement('span');
      bit.className = 'confetti-bit cb-' + (i % 6) + ' cl-' + (i % 8);
      layer.appendChild(bit);
    }
    modal.appendChild(layer);
    setTimeout(() => { if (layer.parentNode) layer.parentNode.removeChild(layer); }, 2500);
  }

  function fillCardFace(btn, label) {
    const tl = document.createElement('span');
    tl.className = 'card-corner tl';
    tl.textContent = label;
    const val = document.createElement('span');
    val.className = 'card-face-val';
    val.textContent = label;
    const br = document.createElement('span');
    br.className = 'card-corner br';
    br.textContent = label;
    btn.appendChild(tl);
    btn.appendChild(val);
    btn.appendChild(br);
  }

  function renderDiscardModal() {
    if (!App.getGame()) return;
    const nd = App.getNumDrawCount();
    const od = App.getOpDrawCount();
    $('discard-summary').textContent =
      'Çekme Destesi: ' + nd + ' sayı, ' + od + ' op · ' +
      'Iskarta (Açık): ' + App.getGame().numDiscard.length + ' sayı, ' + App.getGame().opDiscard.length + ' op';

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
      ply.textContent = 'Iskarta: ' + played + '/' + total;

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
    renderEvalStatus(evalRes, eligibleCount);
    renderPinnedTarget(evalRes);
    renderExpressionBuilder(evalRes);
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
    renderEvalStatus(evalRes, eligibleCount);
    renderPinnedTarget(evalRes);
    renderExpressionBuilder(evalRes);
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
        ? ('Duraklatıldı (' + pName + ')')
        : (ui.isBotThinking ? (pName + ' düşünüyor…') : ('Sıra: ' + pName));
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
    const totalNum = nd + App.getGame().numDiscard.length;
    const totalOp = od + App.getGame().opDiscard.length;
    const deckBtn = $('deck-badge');
    const deckLbl = deckBtn.querySelector('.btn-label-desktop');
    if (deckLbl) deckLbl.textContent = 'Sayı: ' + nd + ' · Op: ' + od;
    else deckBtn.textContent = '📊 ' + nd + '/' + od;
    deckBtn.title = 'Iskarta (oynanan) kart tablosunu aç (masada: ' + totalNum + ' sayı, ' + totalOp + ' op)';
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
      el.innerHTML = '<span class="toast-muted">Oyun başladı — ilk hamleni yap!</span>';
      return;
    }

    const topLog = App.getGame().moveLog[0];
    const hadReshuffle = topLog && topLog.type === 'reshuffle' && topLog.turn === entry.turn;
    let reshuffleTag = '';
    if (hadReshuffle) {
      if (topLog.num && topLog.op) reshuffleTag = ' · 🔄 Sayı & Op destesi karıldı';
      else if (topLog.num) reshuffleTag = ' · 🔄 Sayı destesi karıldı';
      else reshuffleTag = ' · 🔄 Op destesi karıldı';
    }

    el.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'toast-dot';
    dot.style.background = App.safeHexColor(entry.playerColor);
    const msg = document.createElement('span');

    const entryName = App.escapeHtml(App.displayNameByIndex(entry.playerIndex, entry.playerName));
    if (entry.type === 'timeout_forfeit') {
      msg.innerHTML = '<strong>' + entryName + '</strong> 3 kez süre aşımı — diskalifiye oldu!';
    } else if (entry.type === 'timeout_bot_takeover') {
      const diffLbl = DIFF_LABELS[entry.botDifficulty] || 'Orta';
      msg.innerHTML = '<strong>' + entryName + '</strong> 3 kez süre aşımı — yerine ' + App.escapeHtml(diffLbl) + ' Bot geçti.';
    } else if (entry.type === 'timeout_pass') {
      msg.innerHTML = '⏱ <strong>' + entryName + '</strong> süresi doldu, pas geçti (sonraki süre: ' + (Number(entry.nextLimitSec) | 0) + ' sn).';
    } else if (entry.type === 'dead_redraw') {
      msg.innerHTML = '<strong>' + entryName + '</strong> ölü el — tüm elini ücretsiz yeniledi (' + (Number(entry.attempt) | 0) + '/' + (Number(entry.maxAttempts) | 0) + ').' + reshuffleTag;
    } else if (entry.type === 'fast_swap') {
      const parts = [];
      const nCnt = Number(entry.numCount) | 0;
      const oCnt = Number(entry.opCount) | 0;
      if (nCnt > 0) parts.push(nCnt + ' sayı');
      if (oCnt > 0) parts.push(oCnt + ' op');
      msg.innerHTML = '⚡ <strong>' + entryName + '</strong> hızlı kart değiştirdi (' + parts.join(', ') + ').' + reshuffleTag;
    } else if (entry.type === 'swap') {
      const parts = [];
      const nCnt = Number(entry.numCount) | 0;
      const oCnt = Number(entry.opCount) | 0;
      if (nCnt > 0) parts.push(nCnt + ' sayı');
      if (oCnt > 0) parts.push(oCnt + ' op');
      msg.innerHTML = '<strong>' + entryName + '</strong> kart değiştirdi (' + parts.join(', ') + ').' + reshuffleTag;
    } else {
      const shieldTxt = (Number(entry.sealLevel) || 0) >= 2 ? ' 🛡🛡' : ((Number(entry.sealLevel) || 0) === 1 ? ' 🛡' : '');
      const earnTag = entry.earnedParen ? ' <span class="earn-badge">+1 ()</span>' : '';
      const hidePrev = ui.onlineMode && ui.onlineRoom && ui.onlineRoom.isPublic && uiPrefs.hidePublicNames;
      const actionTxt = entry.type === 'steal'
        ? ' <strong>' + App.escapeHtml(hidePrev ? 'rakibin' : entry.prevOwnerName) + '</strong> karesini çaldı'
        : '';
      msg.innerHTML = '<strong>' + entryName + '</strong> → <strong>' + App.escapeHtml(entry.coord) + ' (' + (Number(entry.target) | 0) + ')</strong> ' +
        '<span class="toast-expr">' + App.escapeHtml(entry.expression) + '</span>' + actionTxt + shieldTxt + earnTag + reshuffleTag;
    }

    el.appendChild(dot);
    el.appendChild(msg);

    const toastKey = entry.turn + ':' + entry.type + ':' + (entry.coord || '') + ':' + (entry.attempt || 0) + ':' + App.getGame().moveLog.length;
    if (toastKey !== ui.lastToastKey) {
      ui.lastToastKey = toastKey;
      el.classList.remove('toast-flash');
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          el.classList.add('toast-flash');
        });
      });
    }
  }

  function renderScoreboard() {
    const list = $('players-list');
    list.innerHTML = '';
    $('scoreboard-title').textContent = App.getGame().teamMode ? 'Takımlar & Oyuncular' : 'Oyuncular';

    // Remove previous teams bar if exists
    const oldBar = document.querySelector('.teams-bar');
    if (oldBar) oldBar.remove();

    if (App.getGame().teamMode) {
      const bar = document.createElement('div');
      bar.className = 'teams-bar';
      for (let t = 0; t < App.getGame().teams.length; t++) {
        const tm = App.getGame().teams[t];
        const pill = document.createElement('div');
        pill.className = 'team-pill';
        pill.style.background = App.safeHexColor(tm.color && tm.color.soft, '#eff6ff');
        pill.style.borderColor = App.safeHexColor(tm.color && tm.color.hex, '#2563eb');
        pill.style.color = App.safeHexColor(tm.color && tm.color.ink, '#1e3a8a');
        pill.innerHTML = '<span>' + App.escapeHtml(tm.name) + '</span><span>' + (Number(tm.claimedCount) | 0) + ' kare</span>';
        bar.appendChild(pill);
      }
      list.parentNode.insertBefore(bar, list);
    }

    for (let i = 0; i < App.getGame().players.length; i++) {
      const p = App.getGame().players[i];
      const isActive = !App.isGameEnded() && i === App.getGame().currentPlayerIndex;

      const card = document.createElement('div');
      card.className = 'score-card' + (isActive ? ' active' : '');
      if (isActive) {
        card.style.borderColor = p.color.hex;
        card.style.boxShadow = '0 0 0 2px ' + p.color.soft;
      }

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
      shapeBadge.textContent = App.getPlayerShape(p.index, p.teamId, App.getGame().teamMode);
      shapeBadge.style.color = App.safeHexColor(p.color && p.color.hex, '#1f2937');

      const name = document.createElement('span');
      name.className = 'score-name';
      name.textContent = App.displayPlayerName(p, i);

      nameWrap.appendChild(dot);
      nameWrap.appendChild(shapeBadge);
      nameWrap.appendChild(name);
      if (p.isBot) {
        const b = document.createElement('span');
        b.className = 'bot-badge';
        b.textContent = 'BOT';
        b.title = 'Bot Zorluğu: ' + (DIFF_LABELS[p.botDifficulty] || 'Orta');
        nameWrap.appendChild(b);
      }
      if (ui.onlineMode && ui.onlineRoom && ui.onlineRoom.seats && ui.onlineRoom.seats[i]) {
        const rs = ui.onlineRoom.seats[i];
        if (!rs.isBot && !rs.connected && !rs.botTakenOver) {
          const dc = document.createElement('span');
          dc.className = 'seat-status-pill seat-dc-countdown';
          if (rs.disconnectDeadlineTs) {
            dc.dataset.dcDeadline = String(rs.disconnectDeadlineTs);
            const remSec = Math.max(0, Math.ceil((rs.disconnectDeadlineTs - Date.now()) / 1000));
            dc.textContent = '⏳ ' + remSec + 's';
          } else {
            dc.textContent = '⏳ Koptu';
          }
          nameWrap.appendChild(dc);
        }
      }

      const count = document.createElement('span');
      count.className = 'score-count';
      count.textContent = p.claimedCount + ' kare';

      top.appendChild(nameWrap);
      top.appendChild(count);

      const maxP = App.getGame().maxParens || App.getGame().initialParens;
      const parensRow = document.createElement('div');
      parensRow.className = 'score-parens';
      parensRow.setAttribute('aria-label', 'Parantez hakkı: ' + p.parensLeft + '/' + maxP);
      for (let k = 0; k < maxP; k++) {
        const chip = document.createElement('span');
        chip.className = 'paren-chip' + (k >= p.parensLeft ? ' spent' : '');
        chip.textContent = '()';
        chip.setAttribute('aria-hidden', 'true');
        parensRow.appendChild(chip);
      }
      const pCount = document.createElement('span');
      pCount.className = 'paren-count-text';
      pCount.textContent = p.parensLeft + '/' + maxP;
      pCount.title = 'Kalan parantez hakkı';
      parensRow.appendChild(pCount);

      if (App.getGame().turnTimeLimit > 0 && !p.isBot) {
        const bankChip = document.createElement('span');
        bankChip.className = 'bank-chip';
        bankChip.textContent = '+' + Math.max(0, Math.ceil((p.timeBankMs || 0) / 1000)) + 's';
        bankChip.title = 'Kalan ek süre havuzu';
        parensRow.appendChild(bankChip);
      }
      if (p.wasDisqualified) {
        const tWarn = document.createElement('span');
        tWarn.className = 'timeout-badge';
        tWarn.textContent = p.isBot ? 'BOT · Devraldı' : 'Diskalifiye';
        tWarn.title = '3 ardışık süre aşımı';
        parensRow.appendChild(tWarn);
      } else if ((p.consecutiveTimeouts || 0) > 0) {
        const tWarn = document.createElement('span');
        tWarn.className = 'timeout-badge';
        tWarn.textContent = '⏱' + p.consecutiveTimeouts + '/3';
        tWarn.title = 'Ardışık süre aşımı';
        parensRow.appendChild(tWarn);
      }

      card.appendChild(top);
      card.appendChild(parensRow);

      if (App.isSpectatorMode()) {
        const mini = document.createElement('div');
        mini.className = 'mini-hand';
        for (let k = 0; k < p.handNums.length; k++) {
          const mc = document.createElement('span');
          mc.className = 'mini-card';
          mc.textContent = String(p.handNums[k].value);
          mini.appendChild(mc);
        }
        for (let k = 0; k < p.handOps.length; k++) {
          const mc = document.createElement('span');
          mc.className = 'mini-card op';
          mc.textContent = E.displayOp(p.handOps[k].value);
          mini.appendChild(mc);
        }
        card.appendChild(mini);
      }

      list.appendChild(card);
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
        els[i].textContent = '⏳ ' + rem + 's';
      }
    }, 1000);
  }

  function initBoardDOM() {
    const wrap = $('board-wrap');
    wrap.style.setProperty('--board-size', String(App.getGame().size));

    const grid = $('board-grid');
    grid.innerHTML = '';
    ui.boardCells = [];
    ui.cellsByValue = new Map();
    ui.highlightedCells = [];
    ui.lastAnimatedMoveKey = null;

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

    const winSet = new Set();
    for (let i = 0; i < App.getGame().winningCells.length; i++) {
      winSet.add(App.getGame().winningCells[i].r + ',' + App.getGame().winningCells[i].c);
    }

    const moveKey = App.getGame().lastMoveCell
      ? (App.getGame().turnNumber + ':' + App.getGame().lastMoveCell.r + ',' + App.getGame().lastMoveCell.c + ':' + App.getGame().moveLog.length)
      : null;
    const animateLastMove = moveKey !== ui.lastAnimatedMoveKey;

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
            btn.style.background = '';
            btn.style.borderColor = '';
            btn.style.color = '';
            delete btn.dataset.cbShape;
            btn.textContent = String(cell.value);
          } else {
            const owner = App.getGame().players[cell.owner];
            btn.classList.add('owned');
            btn.style.background = App.safeHexColor(owner.color && owner.color.hex, '#2563eb');
            btn.style.borderColor = App.safeHexColor(owner.color && owner.color.border, '#1d4ed8');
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

        btn.classList.toggle('winning-cell', winSet.has(r + ',' + c));

        if (animateLastMove) {
          const isLast = Boolean(App.getGame().lastMoveCell && App.getGame().lastMoveCell.r === r && App.getGame().lastMoveCell.c === c);
          btn.classList.toggle('last-move-cell', isLast);
          if (isLast && !prefersReducedMotion()) {
            const topEntry = App.getGame().moveLog && App.getGame().moveLog[0];
            btn.classList.remove('tile-claim-pop', 'tile-steal-pop');
            void btn.offsetWidth;
            if (topEntry && topEntry.type === 'steal') {
              btn.classList.add('tile-steal-pop');
              spawnStealSparks(btn);
            } else {
              btn.classList.add('tile-claim-pop');
            }
            if (topEntry && topEntry.earnedParen) {
              spawnFloatParen(btn);
            }
          }
        }
      }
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
          title = E.coordLabel(r, c) + ' (' + cell.value + ') — ' +
            ((cell.sealLevel || 0) === 1 ? '2 Parantezle Kır & Çift Mühürle' : 'Parantezle Çal & Mühürle');
          ariaLabel += ', çalınabilir';
        } else if (claimInfo.kind === 'seal') {
          btn.classList.add('eligible-seal');
          title = E.coordLabel(r, c) + ' (' + cell.value + ') — ' +
            (claimInfo.newSealLevel === 2 ? 'Çift Mühürlü Al' : 'Mühürlü Al');
          ariaLabel += ', alınabilir';
        } else {
          btn.classList.add('eligible-claim');
          title = E.coordLabel(r, c) + ' (' + cell.value + ') — ' +
            (claimInfo.willEarnParen ? 'Ele Geçir (+1 parantez kazan)' : 'Ele Geçir');
          ariaLabel += claimInfo.willEarnParen ? ', alınabilir (+1 parantez)' : ', alınabilir';
        }
      } else {
        btn.classList.add('matching-locked');
        title = E.coordLabel(r, c) + ' (' + cell.value + ') — Şu an alınamıyor (hedeflemek için tıkla)';
      }

      btn.title = title;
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
    const coord = E.coordLabel(ui.pinnedTarget.r, ui.pinnedTarget.c);
    const val = ui.pinnedTarget.value;
    const pinnedCell = App.getGame().board[ui.pinnedTarget.r][ui.pinnedTarget.c];
    let ownerText = '';
    if (pinnedCell.owner !== null) {
      const owner = App.getGame().players[pinnedCell.owner];
      const sl = pinnedCell.sealLevel || 0;
      const sealTxt = sl >= 2 ? 'Çift Mühür' : (sl === 1 ? 'Tek Mühür · 2 ()' : 'Açık · 1+ ()');
      ownerText = ' · ' + App.displayPlayerName(owner) + ' (' + sealTxt + ')';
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
        curText = ' · ✓ Tam eşleşti!';
      } else {
        const diffStr = (diff > 0 ? '+' : '') + (Number.isInteger(diff) ? diff : diff.toFixed(2).replace('.', ','));
        const curStr = curFrac.d === 1 ? String(curFrac.n) : E.formatFraction(curFrac);
        curText = ' · Şu an: ' + curStr + ' (' + diffStr + ')';
      }
    }

    $('pinned-target-text').textContent = '🎯 ' + val + ' [' + coord + ']' + ownerText + curText;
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
        hint.textContent = coord + ' (' + cell.value + ') — ' +
          ((cell.sealLevel || 0) === 1 ? '2 Parantezle Kır & Çift Mühürle' : 'Parantezle Çal & Mühürle');
      } else if (claimInfo.kind === 'seal') {
        hint.textContent = coord + ' (' + cell.value + ') — ' +
          (claimInfo.newSealLevel === 2 ? 'Çift Mühürlü Al' : 'Mühürlü Al');
      } else {
        hint.textContent = coord + ' (' + cell.value + ') — ' +
          (claimInfo.willEarnParen ? 'Al (+1 parantez kazan)' : 'Almak için tıkla');
      }
    } else if (cell.owner !== null) {
      const owner = App.getGame().players[cell.owner];
      const sl = cell.sealLevel || 0;
      const viewer = App.getLocalHandPlayer() || App.getGame().players[App.getGame().currentPlayerIndex];
      const sameTeam = App.getGame().teamMode && cell.ownerTeam === viewer.teamId;
      let statusLabel;
      if (sameTeam && owner.index !== viewer.index) statusLabel = ' (Takım Arkadaşı)';
      else if (sl >= 2) statusLabel = ' (Çift Mühür · Kırılmaz)';
      else if (sl === 1) statusLabel = ' (Tek Mühür · 2 parantezle çalınır)';
      else statusLabel = ' (Açık · 1+ parantezle çalınır)';
      hint.textContent = coord + ' (' + cell.value + ') — ' + App.displayPlayerName(owner) + statusLabel;
    } else {
      hint.textContent = coord + ' (' + cell.value + ') — hedeflemek için tıkla';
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
        renderExpressionBuilder(E.evaluateExpression(ui.tokens));
      });
    }
    return gap;
  }

  function renderExpressionBuilder(evalRes) {
    const display = $('expr-display');
    display.innerHTML = '';
    display.classList.remove('valid', 'error');

    const player = App.getGame().players[App.getGame().currentPlayerIndex];
    const localPlayer = App.getLocalHandPlayer() || player;
    const isHumanTurn = App.canHumanAct();

    if (ui.tokens.length === 0) {
      if (isHumanTurn && !ui.swapMode) display.appendChild(makeGap(0, true));
      const ph = document.createElement('span');
      ph.className = 'expr-placeholder';
      ph.textContent = ui.swapMode
        ? '—'
        : (App.isGameEnded()
          ? 'Oyun sona erdi.'
          : (ui.spectatorPaused
            ? 'İzleyici modu duraklatıldı.'
            : (isHumanTurn
              ? 'Kart seç…'
              : (player.isBot
                ? App.displayPlayerName(player) + ' hamlesini hesaplıyor…'
                : (ui.onlineMode ? (App.displayPlayerName(player) + ' sırasını oynuyor…') : '—')))));
      display.appendChild(ph);
    } else {
      const badSet = new Set();
      if (evalRes) {
        if (evalRes.redundantIndices) evalRes.redundantIndices.forEach(i => badSet.add(i));
        if (evalRes.uselessIndices) evalRes.uselessIndices.forEach(i => badSet.add(i));
      }

      display.appendChild(makeGap(0, isHumanTurn));
      for (let i = 0; i < ui.tokens.length; i++) {
        const t = ui.tokens[i];
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'expr-token';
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
        display.appendChild(chip);
        display.appendChild(makeGap(i + 1, isHumanTurn));
      }

      if (evalRes) {
        if (evalRes.valid) display.classList.add('valid');
        else if (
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
    }

    const ps = App.getParenState();
    const usedParenSlots = Math.max(ps.totalLparens, ps.totalRparens);
    const budgetRemaining = Math.max(0, localPlayer.parensLeft - usedParenSlots);
    $('btn-lparen').disabled = !isHumanTurn || ui.swapMode || budgetRemaining <= 0;
    $('btn-rparen').disabled = !isHumanTurn || ui.swapMode || ps.openGlobal <= 0 || ps.openBeforeCaret <= 0;
    $('btn-wrap-paren').disabled = !isHumanTurn || ui.swapMode || ui.tokens.length < 3 || budgetRemaining <= 0 || ps.openGlobal !== 0 || ps.unmatchedRparens !== 0;

    if (usedParenSlots > 0) {
      $('paren-budget-label').textContent = 'Kalan: ' + budgetRemaining + ' (işlemde: ' + usedParenSlots + ')';
    } else {
      $('paren-budget-label').textContent = 'Kalan: ' + localPlayer.parensLeft + ' çift';
    }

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
      el.textContent = pName + ' en iyi hamleyi arıyor…';
      return;
    }
    if (App.getUiPhase() === 'waiting_opponent') {
      el.textContent = pName + ' hamlesini yapıyor…';
      return;
    }
    if (ui.onlinePendingMove) {
      el.textContent = 'Hamle sunucuya gönderiliyor…';
      return;
    }
    if (ui.swapMode) {
      el.classList.add('warn');
      el.textContent = 'Kart değiştirme modu aktif.';
      return;
    }
    if (!evalRes || ui.tokens.length === 0) {
      ui.lastErrorCode = null;
      const deadSt = App.getCachedDeadStatus();
      if (deadSt.canFreeRedraw) {
        el.classList.add('warn');
        el.textContent = '⚡ Bu elle tahtada geçerli hamle yok — aşağıdan tüm elini ücretsiz yenileyebilirsin!';
      } else if (deadSt.isDead && !deadSt.noBoardTargets && deadSt.redrawsUsed >= deadSt.maxRedraws) {
        el.classList.add('warn');
        el.textContent = '3 ücretsiz yenilemede de hamle çıkmadı — Kart Değiştir ile tur geçebilirsin.';
      } else if (deadSt.noBoardTargets) {
        el.classList.add('warn');
        el.textContent = 'Tahtada senin için ulaşılabilir kare kalmadı — Kart Değiştir ile tur geçebilirsin.';
      } else {
        el.textContent = player.parensLeft === 0
          ? 'Parantez hakkın bitti — parantezsiz 3 operatörlü hamleyle +1 parantez kazanabilirsin!'
          : 'Hedef sayı üret.';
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
      if (evalRes.errorCode === 'redundant_paren' || evalRes.errorCode === 'useless_term') {
        el.classList.add('err');
        const valPreview = evalRes.exactFraction ? (' (Sonuç: ' + E.formatFraction(evalRes.exactFraction) + ')') : '';
        el.textContent = '⛔ ' + evalRes.errorMessage + valPreview;
      } else if (evalRes.errorCode === 'paren_unbalanced') {
        el.classList.add('err');
        const partial = E.evaluatePartialPreview(ui.tokens);
        const partialTxt = (partial && partial.ok) ? (' (Ara değer: ' + E.formatFraction(partial.fraction) + ')') : '';
        el.textContent = '⛔ ' + evalRes.errorMessage + partialTxt;
      } else if (evalRes.errorCode === 'div_zero' || evalRes.errorCode === 'syntax' || evalRes.errorCode === 'empty_paren') {
        el.classList.add('err');
        el.textContent = '⛔ ' + evalRes.errorMessage;
      } else if (evalRes.errorCode === 'non_integer' || evalRes.errorCode === 'non_positive') {
        el.classList.add('warn');
        el.textContent = evalRes.errorMessage;
      } else {
        const partial = E.evaluatePartialPreview(ui.tokens);
        const partialTxt = (partial && partial.ok) ? (' (Ara değer: ' + E.formatFraction(partial.fraction) + ')') : '';
        el.textContent = evalRes.errorMessage + partialTxt;
      }
      return;
    }

    ui.lastErrorCode = null;
    if (evalRes.parenPairs > player.parensLeft) {
      el.classList.add('err');
      el.textContent = 'Sonuç = ' + evalRes.value + ', ancak ' + evalRes.parenPairs + ' parantez kullandın (kalan: ' + player.parensLeft + ').';
      return;
    }

    if (eligibleCount === 0) {
      el.classList.add('warn');
      if (!E.getBoardTargetSet(App.getGame().size).has(evalRes.value)) {
        el.textContent = 'Sonuç = ' + evalRes.value + ' — bu sayı tahtada yok.';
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
          el.textContent = 'Sonuç = ' + evalRes.value + ' — bu sayının tüm kareleri zaten ' + (App.getGame().teamMode ? 'takımına' : 'sana') + ' ait.';
        } else if (totalMatch > 0 && friendlyCount + doubleSealedCount === totalMatch) {
          el.textContent = 'Sonuç = ' + evalRes.value + ' — eşleşen rakip kareleri çift mühürlü (kırılmaz).';
        } else if (evalRes.parenPairs === 0) {
          el.textContent = 'Sonuç = ' + evalRes.value + ' — kesikli çerçeveli kareler dolu. Çalmak için 1+ parantez gerekir.';
        } else if (evalRes.parenPairs === 1) {
          el.textContent = 'Sonuç = ' + evalRes.value + ' — kesikli çerçeveli kareler korumalı. Tek mühür için 2 parantez gerekir.';
        } else {
          el.textContent = 'Sonuç = ' + evalRes.value + ' — uygun (boş veya çalınabilir) kare kalmadı.';
        }
      }
      return;
    }

    if (evalRes.parenPairs >= 2) {
      el.classList.add('seal');
      el.textContent = '🛡🛡 ' + evalRes.value + ' — Çift Mühür / Kır';
    } else if (evalRes.parenPairs === 1) {
      el.classList.add('seal');
      el.textContent = '🛡 ' + evalRes.value + ' — Mühürle / Çal';
    } else {
      el.classList.add('ok');
      const maxP = App.getGame().maxParens || App.getGame().initialParens;
      const earnNote = (evalRes.parenPairs === 0 && (evalRes.opCount || 0) >= 3 && player.parensLeft < maxP)
        ? ' (+1 parantez)'
        : '';
      el.textContent = '✓ ' + evalRes.value + ' — Parlayan kareye dokun' + earnNote;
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
    $('num-left-label').textContent = freeNums + '/' + (player.handNums ? player.handNums.length : 0);
    $('op-left-label').textContent = freeOps + '/' + (player.handOps ? player.handOps.length : 0);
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

    $('hand-title').textContent = ui.onlineMode
      ? (isMyOnlineTurn ? 'Elindeki Kartlar (Sıra Sende!)' : ('Elindeki Kartlar · ' + activeDisplayName + ' oynuyor'))
      : (ui.privacyActive
        ? 'Kartlar Gizli'
        : (spectator
          ? (activeDisplayName + ' — Açık El (İzleyici)')
          : (hideCards ? (activeDisplayName + ' — Kapalı El') : 'Elindeki Kartlar')));

    if (App.getGame().turnNumber === 1 && App.getGame().moveLog.length === 0) {
      seenCardIds.clear();
    }
    const animateDeals = !hideCards && !prefersReducedMotion();
    let dealIdx = 0;

    const numsWrap = $('hand-nums');
    numsWrap.innerHTML = '';
    let freeNums = 0;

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
        fillCardFace(btn, String(card.value));
        btn.setAttribute('aria-label', 'Sayı kartı: ' + card.value);
        if (animateDeals && !seenCardIds.has(card.id)) {
          btn.classList.add('card-deal-in', 'deal-d' + Math.min(dealIdx++, 7));
          seenCardIds.add(card.id);
        }
        if (isUsed) btn.classList.add('used');
        if (ui.swapMode && ui.swapSelectedIds.has(card.id)) btn.classList.add('swap-selected');
        btn.disabled = locked || isUsed;
        btn.addEventListener('click', () => {
          App.handleCardClick(card);
        });
      }
      numsWrap.appendChild(btn);
    }

    const opsWrap = $('hand-ops');
    opsWrap.innerHTML = '';
    let freeOps = 0;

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
        fillCardFace(btn, E.displayOp(card.value));
        btn.setAttribute('aria-label', 'Operatör kartı: ' + E.displayOp(card.value));
        if (animateDeals && !seenCardIds.has(card.id)) {
          btn.classList.add('card-deal-in', 'deal-d' + Math.min(dealIdx++, 7));
          seenCardIds.add(card.id);
        }
        if (isUsed) btn.classList.add('used');
        if (ui.swapMode && ui.swapSelectedIds.has(card.id)) btn.classList.add('swap-selected');
        btn.disabled = locked || isUsed;
        btn.addEventListener('click', () => {
          App.handleCardClick(card);
        });
      }
      opsWrap.appendChild(btn);
    }

    $('num-left-label').textContent = hideCards ? '?/5' : (freeNums + '/' + handNums.length);
    $('op-left-label').textContent = hideCards ? '?/3' : (freeOps + '/' + handOps.length);

    $('dead-hand-banner').classList.toggle('hidden', !showDeadBanner);
    if (showDeadBanner) {
      $('dead-hand-text').textContent = '⚡ Geçerli hamle yok — tur kaybetmeden tüm elini yenile (Hak: ' +
        (deadSt.redrawsUsed + 1) + '/' + deadSt.maxRedraws + ').';
      $('btn-free-redraw').disabled = false;
    }

    const fastSwapsLeft = activePlayer.fastSwapsLeft || 0;
    const canFast = fastSwapsLeft > 0 && !App.getGame().usedFastSwapThisTurn;

    const swapHintEl = $('swap-active-hint');
    swapHintEl.classList.toggle('hidden', !ui.swapMode);
    swapHintEl.textContent = canFast
      ? ('Değiştireceğin kartları seç — sıran sende kalır (' + fastSwapsLeft + ' hak).')
      : 'Değiştireceğin kartları seç (tur geçer).';

    const toggleSwapBtn = $('btn-toggle-swap');
    toggleSwapBtn.classList.toggle('hidden', ui.swapMode);
    toggleSwapBtn.disabled = locked;
    toggleSwapBtn.textContent = canFast
      ? ('⚡ Kart Değiştir (' + fastSwapsLeft + ' hızlı)')
      : '↻ Kart Değiştir (Tur geçer)';

    $('swap-actions').classList.toggle('hidden', !ui.swapMode);

    const confirmBtn = $('btn-swap-confirm');
    confirmBtn.textContent = (canFast ? '⚡ Hızlı Değiştir (' : 'Değiştir (') + ui.swapSelectedIds.size + ')';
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
        item.style.borderLeftColor = '#dc2626';
        item.style.background = '#fef2f2';
        item.innerHTML = '⛔ <strong>' + entryName + '</strong> 3 ardışık süre aşımı nedeniyle diskalifiye oldu.';
      } else if (entry.type === 'timeout_bot_takeover') {
        const diffLbl = DIFF_LABELS[entry.botDifficulty] || 'Orta';
        item.style.borderLeftColor = '#ea580c';
        item.style.background = '#fff7ed';
        item.innerHTML = '🤖 <strong>' + entryName + '</strong> diskalifiye oldu — yerine ' + App.escapeHtml(diffLbl) + ' Bot geçti.';
      } else if (entry.type === 'timeout_pass') {
        item.style.borderLeftColor = '#d97706';
        item.style.background = '#fffbeb';
        item.innerHTML = '⏱ <strong>' + entryName + '</strong> süresi doldu, pas geçti (sonraki süre: ' + (Number(entry.nextLimitSec) | 0) + ' sn).';
      } else if (entry.type === 'reshuffle') {
        item.style.borderLeftColor = '#0d9488';
        item.style.background = '#f0fdfa';
        if (entry.num && entry.op) {
          item.textContent = '🔄 Sayı ve operatör desteleri yeniden karıldı.';
        } else if (entry.num) {
          item.textContent = '🔄 Sayı destesi yeniden karıldı (ıskarta sıfırlandı).';
        } else {
          item.textContent = '🔄 Operatör destesi yeniden karıldı (ıskarta sıfırlandı).';
        }
      } else if (entry.type === 'dead_redraw') {
        item.style.borderLeftColor = '#d97706';
        item.style.background = '#fffbeb';
        item.innerHTML = '⚡ <strong>' + entryName + '</strong> ölü el — tüm elini ücretsiz yeniledi (' + (Number(entry.attempt) | 0) + '/' + (Number(entry.maxAttempts) | 0) + ').';
      } else if (entry.type === 'fast_swap') {
        const parts = [];
        const nCnt = Number(entry.numCount) | 0;
        const oCnt = Number(entry.opCount) | 0;
        if (nCnt > 0) parts.push(nCnt + ' sayı');
        if (oCnt > 0) parts.push(oCnt + ' op');
        item.style.borderLeftColor = '#0284c7';
        item.style.background = '#f0f9ff';
        item.innerHTML = '⚡ <strong>' + entryName + '</strong> hızlı kart değiştirdi (' + parts.join(', ') + ').';
      } else if (entry.type === 'swap') {
        const parts = [];
        const nCnt = Number(entry.numCount) | 0;
        const oCnt = Number(entry.opCount) | 0;
        if (nCnt > 0) parts.push(nCnt + ' sayı');
        if (oCnt > 0) parts.push(oCnt + ' op');
        item.innerHTML = '<strong>' + entryName + '</strong> kart değiştirdi (' + parts.join(', ') + ').';
      } else {
        let tag = '';
        const sl = Number(entry.sealLevel) || 0;
        const shieldTxt = sl >= 2 ? '🛡🛡' : '🛡';
        const hidePrev = ui.onlineMode && ui.onlineRoom && ui.onlineRoom.isPublic && uiPrefs.hidePublicNames;
        if (entry.type === 'steal') tag = ' ⚔️ <em>' + App.escapeHtml(hidePrev ? 'rakip' : entry.prevOwnerName) + ' çalındı (' + shieldTxt + ')</em>';
        else if (entry.type === 'seal') tag = ' ' + shieldTxt + ' <em>' + (sl >= 2 ? 'Çift' : 'Tek') + '</em>';
        const earnTag = entry.earnedParen ? ' <span class="earn-badge">+1 ()</span>' : '';
        item.innerHTML = '<strong>' + entryName + '</strong> → <strong>' + App.escapeHtml(entry.coord) + ' (' + (Number(entry.target) | 0) + ')</strong>: ' +
          '<span class="log-expr">' + App.escapeHtml(entry.expression) + '</span>' + tag + earnTag;
      }
      list.appendChild(item);
    }
  }

  function renderPrivacyOverlay() {
    const overlay = $('privacy-overlay');
    if (!ui.privacyActive || !App.getGame() || App.isGameEnded()) {
      overlay.classList.add('hidden');
      return;
    }
    const p = App.getGame().players[App.getGame().currentPlayerIndex];
    $('privacy-dot').style.background = p.color.hex;
    $('privacy-title').textContent = 'Sıra: ' + p.name;
    $('reveal-hand-btn').textContent = 'Kartları Göster (' + p.name + ')';
    overlay.classList.remove('hidden');
  }

  function showVictoryModal() {
    if (!App.getGame()) return;
    const badge = $('victory-badge');
    const title = $('victory-title');
    const sub = $('victory-subtitle');

    const winCoords = (App.getGame().winningCells && App.getGame().winningCells.length > 0)
      ? App.getGame().winningCells.map(cell => E.coordLabel(cell.r, cell.c)).join('–')
      : '';
    const isSquareWin = App.getGame().winPattern === 'square';
    const winPhrase = isSquareWin ? '2×2 kare oluşturdu' : '4 karelik seriyi tamamladı';

    if (App.getGame().winnerTeam !== null) {
      const tm = App.getGame().teams[App.getGame().winnerTeam];
      badge.style.background = tm.color.hex;
      badge.textContent = '🏆';
      title.textContent = tm.name + ' Kazandı!';
      sub.textContent = App.getGame().endedByFullBoard
        ? 'Tahta doldu — kare/mühür üstünlüğüyle kazandı.'
        : (App.getGame().endedByStalemate
          ? 'Oyun kilitlendi — kare/mühür üstünlüğüyle kazandı.'
          : ('Tur ' + App.getGame().turnNumber + ' sonunda ' + winPhrase + (winCoords ? ' (' + winCoords + ').' : '.')));
    } else if (App.getGame().winner !== null) {
      const w = App.getGame().players[App.getGame().winner];
      badge.style.background = w.color.hex;
      badge.textContent = '🏆';
      title.textContent = App.displayPlayerName(w, App.getGame().winner) + (w.wasDisqualified && w.isBot ? ' (Bot Devraldı)' : '') + ' Kazandı!';
      sub.textContent = App.getGame().endedByForfeit
        ? 'Rakip 3 kez süre aşımı nedeniyle diskalifiye oldu.'
        : (App.getGame().endedByFullBoard
          ? 'Tahta doldu — kare/mühür üstünlüğüyle kazandı.'
          : (App.getGame().endedByStalemate
            ? 'Oyun kilitlendi — kare/mühür üstünlüğüyle kazandı.'
            : ('Tur ' + App.getGame().turnNumber + ' sonunda ' + winPhrase + (winCoords ? ' (' + winCoords + ').' : '.'))));
    } else {
      badge.style.background = '#6b7280';
      badge.textContent = '🤝';
      title.textContent = 'Oyun Berabere!';
      sub.textContent = App.getGame().endedByFullBoard
        ? 'Tahta doldu ve eşit puanla berabere bitti.'
        : 'Karşılıklı kilitlenme ve eşit puan nedeniyle berabere bitti.';
    }

    const stats = $('victory-stats');
    stats.innerHTML = '';
    for (let i = 0; i < App.getGame().players.length; i++) {
      const p = App.getGame().players[i];
      const div = document.createElement('div');
      div.className = 'victory-stat';
      div.style.borderLeft = '4px solid ' + App.safeHexColor(p.color && p.color.hex, '#2563eb');
      const spentP = Number(typeof p.parensSpent === 'number' ? p.parensSpent : (App.getGame().initialParens - p.parensLeft)) | 0;
      const earnedP = Number(p.parensEarned) | 0;
      const disqTag = p.wasDisqualified ? (p.isBot ? ' · Bot Devraldı' : ' · Diskalifiye') : '';
      div.innerHTML = '<strong>' + App.escapeHtml(App.displayPlayerName(p, i)) + '</strong>' + disqTag + '<br>' +
        (Number(p.claimedCount) | 0) + ' kare (' + (Number(p.sealedCount) | 0) + ' mühür) · ' + spentP + ' parantez' +
        (earnedP > 0 ? ' (+' + earnedP + ' kazanılan)' : '');
      stats.appendChild(div);
    }

    const rematchBtn = $('victory-rematch-btn');
    if (ui.onlineMode) {
      const canRematch = Boolean(ui.onlineRoom && ui.onlineRoom.isHost && !ui.onlineRoom.isPublic);
      rematchBtn.classList.toggle('hidden', !canRematch);
      rematchBtn.textContent = 'Rövanş Başlat';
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
