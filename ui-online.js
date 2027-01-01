(function () {
  'use strict';

  const App = window._MathGameApp;
  const { E, Online, $, ui, onlineCfg, DIFF_LABELS, BASE_DOC_TITLE } = App;

  // ==================== ONLINE MODE UI & EVENTS ====================
  function renderGameOnlineBanner() {
    const el = $('game-online-banner');
    if (!el) return;
    if (!ui.onlineMode || $('game-screen').classList.contains('hidden')) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }

    el.innerHTML = '';
    let severity = '';
    let text = '';
    let actionLabel = '';
    let actionFn = null;

    if (ui.onlineFatalDisconnected) {
      severity = 'err';
      text = ui.onlineTransientError || 'Oyun başka bir sekmede veya cihazda açıldı.';
      actionLabel = 'Menü';
      actionFn = () => App.returnToSetup(false);
    } else if (ui.onlineConnStatus !== 'online') {
      severity = 'warn';
      text = ui.onlineConnStatus === 'connecting'
        ? 'Yeniden bağlanılıyor…'
        : 'Bağlantı koptu · Tekrar deneniyor…';
      actionLabel = 'Şimdi Dene';
      actionFn = () => {
        if (Online) Online.connect();
      };
    } else if (ui.onlineTransientError) {
      severity = 'err';
      text = ui.onlineTransientError;
    }

    if (!text) {
      el.classList.add('hidden');
      return;
    }

    el.className = 'game-online-banner ' + severity;
    const span = document.createElement('span');
    if (ui.onlineConnStatus !== 'online' && !ui.onlineFatalDisconnected) {
      span.innerHTML = App.UI_ICONS.plug + ' ' + App.escapeHtml(text);
    } else {
      span.textContent = text;
    }
    el.appendChild(span);
    if (actionLabel && actionFn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.textContent = actionLabel;
      btn.addEventListener('click', actionFn);
      el.appendChild(btn);
    }
  }

  function showOnlineError(msg, opts) {
    const persistent = Boolean(opts && opts.persistent);
    App.clearOnlineErrorTimer();
    ui.onlineTransientError = msg || '';

    const el = $('online-error-banner');
    if (el) {
      if (!msg) {
        el.classList.add('hidden');
        el.textContent = '';
      } else {
        el.textContent = msg;
        el.classList.remove('hidden');
      }
    }

    renderGameOnlineBanner();

    if (msg && !persistent) {
      ui.onlineErrorTimer = setTimeout(() => {
        ui.onlineErrorTimer = null;
        if (!ui.onlineFatalDisconnected) {
          ui.onlineTransientError = '';
          if (el) {
            el.classList.add('hidden');
            el.textContent = '';
          }
          renderGameOnlineBanner();
        }
      }, 4500);
    }
  }

  function clearOnlineWakeupHint() {
    if (ui.onlineWakeupTimer) {
      clearTimeout(ui.onlineWakeupTimer);
      ui.onlineWakeupTimer = null;
    }
    const hint = $('online-wakeup-hint');
    if (hint) {
      hint.classList.add('hidden');
      hint.textContent = '';
    }
  }

  function renderOnlineConnBadge(status) {
    ui.onlineConnStatus = status;
    const el = $('online-conn-badge');
    if (el) {
      el.className = 'conn-badge ' + status;
      el.textContent = status === 'online' ? '● Bağlı' : (status === 'connecting' ? 'Bağlanıyor…' : 'Çevrimdışı');
    }
    if (status === 'connecting') {
      if (!ui.onlineWakeupTimer) {
        ui.onlineWakeupTimer = setTimeout(() => {
          ui.onlineWakeupTimer = null;
          if (ui.onlineConnStatus === 'connecting') {
            const hint = $('online-wakeup-hint');
            if (hint) {
              hint.textContent = 'Sunucu uyanıyor, ilk bağlantı 20–40 sn sürebilir…';
              hint.classList.remove('hidden');
            }
          }
        }, 3500);
      }
    } else {
      clearOnlineWakeupHint();
    }
    if (status !== 'online') {
      App.clearOnlinePendingMove();
    }
    if (ui.onlineMode && App.getGame()) {
      renderGameOnlineBanner();
      App.renderHand();
      App.renderExpressionBuilder(ui.swapMode ? null : E.evaluateExpression(ui.tokens));
    }
  }

  function renderOnlinePenalty(penalty) {
    const el = $('online-penalty-banner');
    if (!el) return;
    if (!penalty || (!penalty.banned && !penalty.warningOnly)) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    if (penalty.banned) {
      el.innerHTML = App.UI_ICONS.ban + ' Erken ayrılma cezası: Hızlı Maç ' + Math.ceil(penalty.remainingSec / 60) + ' dk kilitli.';
    } else {
      el.innerHTML = App.UI_ICONS.warn + ' Son hızlı maçtan erken ayrıldın. Tekrarında bekleme cezası uygulanır.';
    }
  }

  function renderOnlineLobby(room) {
    ui.onlineRoom = room;
    if (!room) {
      $('online-hub-view').classList.remove('hidden');
      $('online-lobby-view').classList.add('hidden');
      return;
    }
    $('online-hub-view').classList.add('hidden');
    $('online-lobby-view').classList.remove('hidden');
    const timeTxt = room.turnTimeLimit > 0 ? (room.turnTimeLimit + ' sn') : 'Sınırsız';
    const teamTxt = room.teamMode ? ' · 2v2 Takım' : '';
    const dcTxt = room.isPublic ? 'Orta' : (DIFF_LABELS[room.reconnectBotDifficulty] || 'Orta');
    const codeEl = $('lobby-code');
    const lblEl = $('lobby-header-label');
    if (room.isPublic) {
      if (lblEl) lblEl.textContent = 'Eşleşme';
      codeEl.innerHTML = room.maxPlayers === 2
        ? (App.UI_ICONS.bolt + ' 1v1 · ' + (Number(room.size) | 0) + '×' + (Number(room.size) | 0))
        : (App.UI_ICONS.users + ' ' + (Number(room.maxPlayers) | 0) + ' Kişi · ' + (Number(room.size) | 0) + '×' + (Number(room.size) | 0));
      codeEl.classList.add('is-public');
      $('lobby-meta').textContent = timeTxt + ' · Yedek Bot: ' + dcTxt;
    } else {
      if (lblEl) lblEl.textContent = 'Oda Kodu';
      codeEl.textContent = room.code;
      codeEl.classList.remove('is-public');
      $('lobby-meta').textContent = 'Özel Oda · ' + room.size + '×' + room.size + teamTxt + ' · ' + timeTxt + ' · Yedek Bot: ' + dcTxt;
    }
    $('lobby-copy-link-btn').classList.toggle('hidden', Boolean(room.isPublic));

    const seatsEl = $('lobby-seats');
    seatsEl.innerHTML = '';
    for (let i = 0; i < room.maxPlayers; i++) {
      const s = room.seats[i];
      const row = document.createElement('div');
      row.className = 'lobby-seat-row' + (s ? '' : ' empty');
      const col = (room.maxPlayers === 4 && room.teamMode) ? E.TEAM_COLORS[i % 2] : E.PLAYER_COLORS[i % E.PLAYER_COLORS.length];

      const left = document.createElement('div');
      left.className = 'lobby-seat-left';
      const dot = document.createElement('span');
      dot.className = 'player-dot';
      dot.style.background = col.hex;
      left.appendChild(dot);

      const label = document.createElement('span');
      if (s) {
        label.innerHTML = App.escapeHtml(s.name) + (s.isMe ? ' (Sen)' : '') + (s.isHost ? (' ' + App.UI_ICONS.crown) : '');
      } else {
        label.textContent = 'Oyuncu ' + (i + 1) + ' bekleniyor…';
      }
      left.appendChild(label);

      const right = document.createElement('div');
      right.className = 'lobby-seat-right';
      if (s && s.isBot) {
        const b = document.createElement('span');
        b.className = 'bot-badge';
        b.textContent = 'BOT · ' + (DIFF_LABELS[s.botDifficulty] || 'Orta');
        right.appendChild(b);
        if (room.isHost && !room.isPublic) {
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'btn btn-sm btn-ghost';
          rm.textContent = '✕';
          rm.title = 'Botu kaldır';
          rm.addEventListener('click', () => Online && Online.removeBot(s.index));
          right.appendChild(rm);
        }
      } else if (s) {
        const st = document.createElement('span');
        st.className = 'seat-status-pill' + (s.connected ? ' ok' : '');
        st.innerHTML = s.connected ? 'Hazır' : (App.UI_ICONS.clock + ' Bağlantı yok');
        right.appendChild(st);
      }

      row.appendChild(left);
      row.appendChild(right);
      seatsEl.appendChild(row);
    }

    const canAddBot = room.isHost && !room.isPublic && room.seats.length < room.maxPlayers;
    $('lobby-host-bot-bar').classList.toggle('hidden', !canAddBot);

    const canFillPublic = room.isPublic && room.isHost && room.seats.length < room.maxPlayers;
    $('lobby-fill-bots-btn').classList.toggle('hidden', !canFillPublic);

    const showStart = room.isHost && !room.isPublic;
    $('lobby-start-btn').classList.toggle('hidden', !showStart);
    const startReady = room.seats.length >= 2 && (!room.teamMode || room.seats.length === 4);
    $('lobby-start-btn').disabled = !startReady;

    $('lobby-status-text').textContent = room.isPublic
      ? ('Oyuncu bekleniyor (' + room.seats.length + '/' + room.maxPlayers + ') · Dolunca başlar.')
      : (!room.isHost
        ? 'Kurucunun başlatması bekleniyor…'
        : (startReady ? 'Başlamaya hazır!' : (room.teamMode ? '2v2 için 4 oyuncu gerekli.' : 'Başlamak için en az 2 oyuncu gerekli.')));
  }

  function switchSetupTab(mode) {
    const isOnline = mode === 'online';
    $('mode-switch-group').querySelectorAll('button[data-mode]').forEach((b) => {
      const active = b.dataset.mode === mode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    $('offline-setup-view').classList.toggle('hidden', isOnline);
    $('online-setup-view').classList.toggle('hidden', !isOnline);
    if (isOnline && Online) {
      showOnlineError('');
      const prof = Online.getProfile();
      if ($('online-name-input').value !== prof.name) $('online-name-input').value = prof.name;
      Online.connect(prof.name);
    } else {
      clearOnlineWakeupHint();
    }
  }

  function initEmoteBar() {
    if (!Online) return;
    const wrap = $('emote-buttons');
    wrap.innerHTML = '';
    const list = Online.getQuickEmotes();
    for (let i = 0; i < list.length; i++) {
      const em = list[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'emote-btn';
      b.textContent = em.emoji;
      b.title = em.label;
      b.setAttribute('aria-label', em.label);
      b.addEventListener('click', (e) => {
        App.blurIfPointerClick(e);
        Online.sendEmote(em.id);
      });
      wrap.appendChild(b);
    }
    const syncMute = () => {
      const muted = Online.isEmotesMuted();
      $('btn-mute-emotes').textContent = muted ? '🔕' : '💬';
      $('btn-mute-emotes').title = muted ? 'İfadeler Sessizde' : 'İfadeler Açık';
      $('btn-mute-emotes').setAttribute('aria-pressed', muted ? 'true' : 'false');
    };
    syncMute();
    $('btn-mute-emotes').addEventListener('click', (e) => {
      App.blurIfPointerClick(e);
      Online.setEmotesMuted(!Online.isEmotesMuted());
      syncMute();
    });
  }

  function showEmoteToast(evt) {
    if (!Online || Online.isEmotesMuted()) return;
    const em = Online.getEmoteById(evt.emoteId);
    if (!em) return;
    const el = $('emote-toast');
    const emName = App.displayNameByIndex(evt.seatIndex, evt.playerName);
    el.textContent = emName + ': ' + em.emoji + ' ' + em.label;
    el.classList.remove('hidden');
    if (ui.onlineEmoteTimer) clearTimeout(ui.onlineEmoteTimer);
    ui.onlineEmoteTimer = setTimeout(() => {
      ui.onlineEmoteTimer = null;
      el.classList.add('hidden');
    }, 2600);
  }

  function applyOnlineGameState(payload) {
    App.clearBotTimer();
    App.clearOnlinePendingMove();

    const newGame = payload.state;
    const isFreshMatch = !ui.onlineMode ||
      $('game-screen').classList.contains('hidden') ||
      !App.getGame() ||
      App.getGame().size !== newGame.size ||
      (newGame.turnNumber === 1 && App.getGame().turnNumber > 1);

    const turnKey = newGame.turnNumber + ':' + newGame.currentPlayerIndex + ':' + (newGame.freeRedrawsThisTurn || 0);
    const turnChanged = turnKey !== ui.onlineLastTurnKey;
    ui.onlineLastTurnKey = turnKey;

    ui.onlineMode = true;
    ui.onlineViewerIndex = payload.viewerIndex;
    ui.onlineRoom = payload.room;
    ui.onlineDeadStatus = payload.deadHandStatus || null;
    ui.onlineFatalDisconnected = false;
    ui.privacyActive = false;
    ui.isBotThinking = false;
    ui.spectatorPaused = false;
    App.setGame(newGame);

    if (isFreshMatch) {
      App.stopTimerLoop();
      App.clearVictoryTimer();
      App.clearFanfareTimer();
      App.clearPendingTen();
      ui.onlineVictoryShownKey = '';
      ui.tokens = [];
      ui.caretIndex = 0;
      ui.swapMode = false;
      ui.swapSelectedIds.clear();
      ui.pinnedTarget = null;
      ui.hoveredCell = null;
      ui.lastToastKey = '';
      ui.lastHandSig = '';
      ui.logDirty = false;
      ui.lastErrorCode = null;
      ui.logCollapsed = window.innerWidth <= 760 || window.innerHeight <= 700;
      App.closeModal($('victory-modal'), false);
      App.closeModal($('discard-modal'), false);
      App.closeModal($('rules-modal'), false);
      App.closeModal($('settings-modal'), false);
      App.closeModal($('confirm-modal'), false);
      App.closeModal($('tutorial-modal'), false);
      ui.wasMyOnlineTurn = false;
      $('setup-screen').classList.add('hidden');
      $('game-screen').classList.remove('hidden');
      try { window.scrollTo(0, 0); } catch (e) {}
      $('result-review-btn').classList.add('hidden');
      $('emote-bar').classList.remove('hidden');
      $('mode-tag').classList.toggle('hidden', !App.getGame().teamMode);
      App.initBoardDOM();
      App.renderLogCollapse();
      App.requestWakeLock();
    } else if (turnChanged) {
      ui.tokens = [];
      ui.caretIndex = 0;
      ui.swapMode = false;
      ui.swapSelectedIds.clear();
      ui.lastErrorCode = null;
      App.clearPendingTen();
    }

    if (payload.timer) {
      ui.turnRemainingMs = payload.timer.turnRemainingMs;
      const ap = App.getGame().players[payload.timer.currentPlayerIndex];
      if (ap) ap.timeBankMs = payload.timer.timeBankMs;
      ui.timerLastTickTs = performance.now();
      ui.lastTimerSig = '';
    }

    if (Array.isArray(payload.sfx)) {
      payload.sfx.forEach((s) => { if (s) App.playSfx(s); });
    } else if (payload.sfx) {
      App.playSfx(payload.sfx);
    }

    renderGameOnlineBanner();
    App.renderTurnState();

    if (App.isGameEnded()) {
      App.stopTimerLoop();
      App.releaseWakeLock();
      App.stopDisconnectCountdownLoop();
      ui.wasMyOnlineTurn = false;
      document.title = BASE_DOC_TITLE;
      const winKey = (payload.room ? payload.room.code : '') + ':' + newGame.turnNumber + ':' +
        String(newGame.winner) + ':' + String(newGame.winnerTeam) + ':' + String(newGame.isDraw);
      if (winKey !== ui.onlineVictoryShownKey) {
        ui.onlineVictoryShownKey = winKey;
        App.clearFanfareTimer();
        if (App.getGame().isDraw) {
          ui.fanfareTimer = setTimeout(() => { ui.fanfareTimer = null; App.playSfx('draw'); }, 260);
        } else if (!App.getGame().endedByForfeit) {
          ui.fanfareTimer = setTimeout(() => { ui.fanfareTimer = null; App.playSfx('win'); }, 260);
        }
        App.clearVictoryTimer();
        const winDelay = (App.getGame().winningCells && App.getGame().winningCells.length > 0) ? 1150 : 480;
        ui.victoryModalTimer = setTimeout(() => {
          ui.victoryModalTimer = null;
          if (App.getGame() && App.isGameEnded()) App.showVictoryModal();
        }, winDelay);
      }
    } else {
      const isNowMyTurn = App.getGame().currentPlayerIndex === ui.onlineViewerIndex && !App.getGame().players[App.getGame().currentPlayerIndex].isBot;
      if (!ui.wasMyOnlineTurn && isNowMyTurn && !isFreshMatch) {
        App.playSfx('yourTurn');
        if (document.hidden) document.title = 'Sıra Sende! — İşlem Dörtlüsü';
      }
      ui.wasMyOnlineTurn = isNowMyTurn;
      App.startTimerLoop();
    }
  }

  function applyOnlineMoveDelta(msg) {
    if (!App.getGame() || !ui.onlineMode || !msg) return;
    App.clearBotTimer();
    App.clearOnlinePendingMove();

    if (msg.changedCell) {
      const cc = msg.changedCell;
      const cell = App.getGame().board[cc.r] && App.getGame().board[cc.r][cc.c];
      if (cell) {
        cell.owner = cc.owner;
        cell.ownerTeam = cc.ownerTeam;
        cell.sealLevel = cc.sealLevel || 0;
      }
    }

    App.getGame().numDrawCount = msg.numDrawCount;
    App.getGame().opDrawCount = msg.opDrawCount;
    if (Array.isArray(msg.numDiscardVals)) {
      App.getGame().numDiscard = msg.numDiscardVals.map((v) => ({ value: v }));
    }
    if (Array.isArray(msg.opDiscardVals)) {
      App.getGame().opDiscard = msg.opDiscardVals.map((v) => ({ value: v }));
    }
    if (Array.isArray(msg.players)) {
      for (let i = 0; i < msg.players.length && i < App.getGame().players.length; i++) {
        Object.assign(App.getGame().players[i], msg.players[i]);
      }
    }
    if (msg.myHand && App.getGame().players[ui.onlineViewerIndex]) {
      App.getGame().players[ui.onlineViewerIndex].handNums = msg.myHand.handNums;
      App.getGame().players[ui.onlineViewerIndex].handOps = msg.myHand.handOps;
    }
    if (Array.isArray(msg.teams) && Array.isArray(App.getGame().teams)) {
      for (let i = 0; i < msg.teams.length && i < App.getGame().teams.length; i++) {
        Object.assign(App.getGame().teams[i], msg.teams[i]);
      }
    }
    App.getGame().currentPlayerIndex = msg.currentPlayerIndex;
    App.getGame().turnNumber = msg.turnNumber;
    App.getGame().consecutiveSwaps = msg.consecutiveSwaps;
    App.getGame().freeRedrawsThisTurn = msg.freeRedrawsThisTurn;
    App.getGame().usedFastSwapThisTurn = Boolean(msg.usedFastSwapThisTurn);
    App.getGame().lastMoveCell = msg.lastMoveCell || null;

    if (Array.isArray(msg.newLogEntries) && msg.newLogEntries.length > 0) {
      App.getGame().moveLog = msg.newLogEntries.concat(App.getGame().moveLog).slice(0, 20);
    }
    if (msg.endState) {
      Object.assign(App.getGame(), msg.endState);
      if (ui.onlineRoom) ui.onlineRoom.status = 'ended';
    }

    const turnKey = App.getGame().turnNumber + ':' + App.getGame().currentPlayerIndex + ':' + (App.getGame().freeRedrawsThisTurn || 0) + ':' + (App.getGame().usedFastSwapThisTurn ? 1 : 0);
    if (turnKey !== ui.onlineLastTurnKey) {
      ui.onlineLastTurnKey = turnKey;
      ui.tokens = [];
      ui.caretIndex = 0;
      ui.swapMode = false;
      ui.swapSelectedIds.clear();
      ui.lastErrorCode = null;
      App.clearPendingTen();
    }

    ui.onlineDeadStatus = msg.deadHandStatus || null;
    if (msg.timer) {
      ui.turnRemainingMs = msg.timer.turnRemainingMs;
      const ap = App.getGame().players[msg.timer.currentPlayerIndex];
      if (ap) ap.timeBankMs = msg.timer.timeBankMs;
      ui.timerLastTickTs = performance.now();
      ui.lastTimerSig = '';
    }

    if (Array.isArray(msg.sfx)) {
      msg.sfx.forEach((s) => { if (s) App.playSfx(s); });
    } else if (msg.sfx) {
      App.playSfx(msg.sfx);
    }

    App.renderTurnState();

    if (App.isGameEnded()) {
      App.stopTimerLoop();
      App.releaseWakeLock();
      App.stopDisconnectCountdownLoop();
      ui.wasMyOnlineTurn = false;
      document.title = BASE_DOC_TITLE;
      const winKey = (ui.onlineRoom ? ui.onlineRoom.code : '') + ':' + App.getGame().turnNumber + ':' +
        String(App.getGame().winner) + ':' + String(App.getGame().winnerTeam) + ':' + String(App.getGame().isDraw);
      if (winKey !== ui.onlineVictoryShownKey) {
        ui.onlineVictoryShownKey = winKey;
        App.clearFanfareTimer();
        if (App.getGame().isDraw) {
          ui.fanfareTimer = setTimeout(() => { ui.fanfareTimer = null; App.playSfx('draw'); }, 260);
        } else if (!App.getGame().endedByForfeit) {
          ui.fanfareTimer = setTimeout(() => { ui.fanfareTimer = null; App.playSfx('win'); }, 260);
        }
        App.clearVictoryTimer();
        const winDelay = (App.getGame().winningCells && App.getGame().winningCells.length > 0) ? 1150 : 480;
        ui.victoryModalTimer = setTimeout(() => {
          ui.victoryModalTimer = null;
          if (App.getGame() && App.isGameEnded()) App.showVictoryModal();
        }, winDelay);
      }
    } else {
      const isNowMyTurn = App.getGame().currentPlayerIndex === ui.onlineViewerIndex && !App.getGame().players[App.getGame().currentPlayerIndex].isBot;
      if (!ui.wasMyOnlineTurn && isNowMyTurn) {
        App.playSfx('yourTurn');
        if (document.hidden) document.title = 'Sıra Sende! — İşlem Dörtlüsü';
      }
      ui.wasMyOnlineTurn = isNowMyTurn;
      App.startTimerLoop();
    }
  }

  function applyOnlinePresenceUpdate(msg) {
    if (!ui.onlineMode || !ui.onlineRoom || !msg) return;
    if (ui.onlineRoom.seats && ui.onlineRoom.seats[msg.seatIndex]) {
      const seat = ui.onlineRoom.seats[msg.seatIndex];
      seat.connected = Boolean(msg.connected);
      seat.botTakenOver = Boolean(msg.botTakenOver);
      seat.disconnectDeadlineTs = msg.disconnectDeadlineTs || null;
    }
    if (typeof msg.isHost === 'boolean') ui.onlineRoom.isHost = msg.isHost;
    if (typeof msg.playerIsBot === 'boolean' && App.getGame() && App.getGame().players[msg.seatIndex]) {
      App.getGame().players[msg.seatIndex].isBot = msg.playerIsBot;
    }
    if (App.getGame()) App.renderScoreboard();
  }

  function bindOnlineEvents() {
    if (!Online) return;

    $('mode-switch-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      switchSetupTab(btn.dataset.mode);
    });

    $('online-name-input').addEventListener('change', (e) => {
      Online.setName(e.target.value);
    });
    $('online-name-input').addEventListener('blur', (e) => {
      Online.setName(e.target.value);
    });

    $('qm-1v1-btn').addEventListener('click', () => {
      showOnlineError('');
      Online.setName($('online-name-input').value);
      Online.joinQuickMatch('1v1_8x8');
    });
    $('qm-4p-btn').addEventListener('click', () => {
      showOnlineError('');
      Online.setName($('online-name-input').value);
      Online.joinQuickMatch('4p_10x10');
    });

    $('online-max-players-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-max]');
      if (!btn) return;
      onlineCfg.maxPlayers = Number(btn.dataset.max);
      if (onlineCfg.maxPlayers !== 4) {
        onlineCfg.teamMode = false;
        $('online-team-toggle').checked = false;
      }
      $('online-team-wrap').classList.toggle('hidden', onlineCfg.maxPlayers !== 4);
      $('online-max-players-group').querySelectorAll('button').forEach((b) => {
        const a = b === btn;
        b.classList.toggle('active', a);
        b.setAttribute('aria-pressed', String(a));
      });
    });
    $('online-size-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-size]');
      if (!btn) return;
      onlineCfg.size = Number(btn.dataset.size);
      $('online-size-group').querySelectorAll('button').forEach((b) => {
        const a = b === btn;
        b.classList.toggle('active', a);
        b.setAttribute('aria-pressed', String(a));
      });
    });
    $('online-timer-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-time]');
      if (!btn) return;
      onlineCfg.turnTimeLimit = Number(btn.dataset.time);
      $('online-timer-group').querySelectorAll('button').forEach((b) => {
        const a = b === btn;
        b.classList.toggle('active', a);
        b.setAttribute('aria-pressed', String(a));
      });
    });
    $('online-dc-bot-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-diff]');
      if (!btn) return;
      onlineCfg.reconnectBotDifficulty = btn.dataset.diff;
      $('online-dc-bot-group').querySelectorAll('button').forEach((b) => {
        const a = b === btn;
        b.classList.toggle('active', a);
        b.setAttribute('aria-pressed', String(a));
      });
    });
    $('online-team-toggle').addEventListener('change', (e) => {
      onlineCfg.teamMode = e.target.checked;
    });

    $('online-create-room-btn').addEventListener('click', () => {
      showOnlineError('');
      Online.setName($('online-name-input').value);
      Online.createRoom(onlineCfg);
    });

    $('online-join-code-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('online-join-room-btn').click();
      }
    });

    $('online-join-room-btn').addEventListener('click', () => {
      const code = $('online-join-code-input').value.trim().toUpperCase();
      if (code.length !== 6) {
        showOnlineError('6 haneli oda kodunu gir.');
        return;
      }
      showOnlineError('');
      Online.setName($('online-name-input').value);
      Online.joinRoom(code);
    });

    function copyTextFallback(text) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch (e) {
        return false;
      }
    }

    $('lobby-copy-link-btn').addEventListener('click', () => {
      if (!ui.onlineRoom) return;
      const code = ui.onlineRoom.code;
      let shareText = 'İşlem Dörtlüsü Oda Kodu: ' + code;
      let shareUrl = null;
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        shareUrl = location.origin + location.pathname + '?room=' + code;
        shareText = shareUrl;
      } else if (typeof window.ISLEM_DORTLU_WEB_URL === 'string' && /^https?:\/\//i.test(window.ISLEM_DORTLU_WEB_URL)) {
        shareUrl = window.ISLEM_DORTLU_WEB_URL.replace(/\/$/, '') + '/?room=' + code;
        shareText = shareUrl;
      }

      const markCopied = (lbl) => {
        const btn = $('lobby-copy-link-btn');
        btn.textContent = lbl;
        setTimeout(() => { btn.innerHTML = App.UI_ICONS.copy + ' Daveti Kopyala'; }, 1600);
      };

      if (navigator.share && typeof navigator.share === 'function' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')) {
        navigator.share({
          title: 'İşlem Dörtlüsü — Oda Daveti',
          text: 'Oda Kodu: ' + code,
          url: shareUrl || undefined
        }).catch(() => {});
        return;
      }

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(shareText).then(() => {
          markCopied('✓ Kopyalandı!');
        }).catch(() => {
          if (copyTextFallback(shareText)) markCopied('✓ Kopyalandı!');
          else showOnlineError('Oda kodu: ' + code);
        });
      } else if (copyTextFallback(shareText)) {
        markCopied('✓ Kopyalandı!');
      } else {
        showOnlineError('Oda kodu: ' + code);
      }
    });
    $('lobby-leave-btn').addEventListener('click', () => Online.leaveRoom());
    $('lobby-add-easy-btn').addEventListener('click', () => Online.addBot('easy'));
    $('lobby-add-med-btn').addEventListener('click', () => Online.addBot('medium'));
    $('lobby-add-hard-btn').addEventListener('click', () => Online.addBot('hard'));
    $('lobby-fill-bots-btn').addEventListener('click', () => Online.fillBotsAndStart());
    $('lobby-start-btn').addEventListener('click', () => Online.startMatch());

    Online.setListeners({
      onStatus: renderOnlineConnBadge,
      onAuth: (data) => {
        ui.onlineFatalDisconnected = false;
        renderOnlinePenalty(data.penalty);
        showOnlineError('');
      },
      onPenalty: renderOnlinePenalty,
      onLobbyUpdate: (room) => {
        showOnlineError('');
        renderOnlineLobby(room);
      },
      onGameState: applyOnlineGameState,
      onMoveDelta: applyOnlineMoveDelta,
      onPresenceUpdate: applyOnlinePresenceUpdate,
      onTimerSync: (timer) => {
        if (!App.getGame() || !ui.onlineMode || !timer) return;
        ui.turnRemainingMs = timer.turnRemainingMs;
        const ap = App.getGame().players[timer.currentPlayerIndex];
        if (ap) ap.timeBankMs = timer.timeBankMs;
        ui.timerLastTickTs = performance.now();
        ui.lastTimerSig = '';
        App.renderTimerPill();
        if (App.shouldTimerTick()) App.scheduleNextTimerTick();
      },
      onEmote: showEmoteToast,
      onLeftRoom: () => {
        App.clearOnlinePendingMove();
        renderOnlineLobby(null);
        showOnlineError('');
      },
      onError: (err) => {
        App.clearOnlinePendingMove();
        const isFatal = Boolean(err && err.code === 'session_replaced');
        if (isFatal) ui.onlineFatalDisconnected = true;
        if (err && err.message) showOnlineError(err.message, { persistent: isFatal });
        if (ui.onlineMode && App.getGame()) {
          App.renderHand();
          App.renderExpressionBuilder(ui.swapMode ? null : E.evaluateExpression(ui.tokens));
        }
        if (err && err.code !== 'emote_cooldown' && err.code !== 'rate_limit') {
          App.playSfx('error');
        }
      }
    });

    initEmoteBar();
  }


  Object.assign(App, {
    renderGameOnlineBanner,
    showOnlineError,
    renderOnlineConnBadge,
    renderOnlinePenalty,
    renderOnlineLobby,
    switchSetupTab,
    initEmoteBar,
    showEmoteToast,
    applyOnlineGameState,
    applyOnlineMoveDelta,
    applyOnlinePresenceUpdate,
    bindOnlineEvents
  });

  if (typeof App.init === 'function') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', App.init);
    } else {
      App.init();
    }
  }
})();
