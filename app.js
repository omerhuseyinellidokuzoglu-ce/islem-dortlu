(function () {
  'use strict';

  const E = window.MathGameEngine;
  const Bot = window.MathGameBot;
  const Sfx = window.MathGameAudio || null;
  const Tut = window.MathGameTutorial || null;
  const Online = window.MathGameOnline || null;

  const DIFF_LABELS = { easy: 'Kolay', medium: 'Orta', hard: 'Zor' };
  const UI_PREFS_KEY = 'islem_dortlu_ui_prefs_v1';
  const CB_SHAPES = ['●', '▲', '■', '◆'];
  const BASE_DOC_TITLE = 'İşlem Dörtlüsü — Aritmetik Strateji Oyunu';

  const uiPrefs = {
    colorblind: false,
    hidePublicNames: false
  };

  function loadUiPrefs() {
    try {
      const raw = window.localStorage && window.localStorage.getItem(UI_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.colorblind === 'boolean') uiPrefs.colorblind = parsed.colorblind;
          if (typeof parsed.hidePublicNames === 'boolean') uiPrefs.hidePublicNames = parsed.hidePublicNames;
        }
      }
    } catch (e) {}
  }

  function saveUiPrefs() {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify(uiPrefs));
      }
    } catch (e) {}
  }

  function applyUiPrefs() {
    document.body.classList.toggle('colorblind-mode', Boolean(uiPrefs.colorblind));
  }

  function getPlayerShape(playerIndex, teamId, teamMode) {
    const idx = teamMode ? (teamId % 2) : (playerIndex % CB_SHAPES.length);
    return CB_SHAPES[Math.max(0, idx)] || '●';
  }

  function displayPlayerName(playerOrSeat, indexOverride) {
    if (!playerOrSeat) return '';
    const rawName = playerOrSeat.name || '';
    const idx = typeof indexOverride === 'number'
      ? indexOverride
      : (typeof playerOrSeat.index === 'number' ? playerOrSeat.index : -1);
    if (
      ui.onlineMode &&
      ui.onlineRoom &&
      ui.onlineRoom.isPublic &&
      uiPrefs.hidePublicNames &&
      !playerOrSeat.isBot &&
      idx !== ui.onlineViewerIndex &&
      idx >= 0
    ) {
      return 'Oyuncu ' + (idx + 1);
    }
    return rawName;
  }

  function displayNameByIndex(idx, fallbackName) {
    if (game && game.players && game.players[idx]) {
      return displayPlayerName(game.players[idx], idx);
    }
    return fallbackName || '';
  }

  let wakeLockSentinel = null;

  function requestWakeLock() {
    try {
      const capKeep = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.KeepAwake;
      if (capKeep && typeof capKeep.keepAwake === 'function') {
        const p = capKeep.keepAwake();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return;
      }
    } catch (e) {}
    if (wakeLockSentinel || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
    if (document.hidden) return;
    navigator.wakeLock.request('screen').then((sentinel) => {
      wakeLockSentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
      });
    }).catch(() => {});
  }

  function releaseWakeLock() {
    try {
      const capKeep = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.KeepAwake;
      if (capKeep && typeof capKeep.allowSleep === 'function') {
        const p = capKeep.allowSleep();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) {}
    if (wakeLockSentinel) {
      const s = wakeLockSentinel;
      wakeLockSentinel = null;
      try { s.release().catch(() => {}); } catch (e) {}
    }
  }

  const onlineCfg = {
    maxPlayers: 2,
    size: 8,
    teamMode: false,
    turnTimeLimit: 45,
    reconnectBotDifficulty: 'medium'
  };

  function playSfx(name, arg) {
    if (Sfx && typeof Sfx[name] === 'function') Sfx[name](arg);
  }

  function getNumDrawCount() {
    if (!game) return 0;
    return typeof game.numDrawCount === 'number' ? game.numDrawCount : game.numDraw.length;
  }

  function getOpDrawCount() {
    if (!game) return 0;
    return typeof game.opDrawCount === 'number' ? game.opDrawCount : game.opDraw.length;
  }

  function getLocalHandPlayer() {
    if (!game) return null;
    if (ui.onlineMode && ui.onlineViewerIndex >= 0 && game.players[ui.onlineViewerIndex]) {
      return game.players[ui.onlineViewerIndex];
    }
    return game.players[game.currentPlayerIndex];
  }

  // Setup state
  const setup = {
    playerCount: 2,
    size: 8, // recommended default for 2 players
    teamMode: false,
    privacyCurtain: true,
    turnTimeLimit: 0,
    players: [
      { name: 'Oyuncu 1', isBot: false, botDifficulty: 'medium' },
      { name: 'Bot 1', isBot: true, botDifficulty: 'medium' },
      { name: 'Oyuncu 3', isBot: false, botDifficulty: 'medium' },
      { name: 'Bot 2', isBot: true, botDifficulty: 'medium' }
    ]
  };

  // Active game state & consolidated UI state
  let game = null;
  let lastConfig = null;
  const ui = {
    tokens: [],
    caretIndex: 0,
    swapMode: false,
    swapSelectedIds: new Set(),
    privacyActive: false,
    lastHumanPlayerIndex: null,
    botTimer: null,
    victoryModalTimer: null,
    isBotThinking: false,
    spectatorPaused: false,
    hoveredCell: null,
    pinnedTarget: null, // { r, c, value }
    lastToastKey: '',
    logCollapsed: false,
    logDirty: false,
    deadStatusCacheKey: null,
    deadStatusCache: null,
    pendingTenPrefix: false,
    pendingTenTimer: null,
    boardCells: [],
    cellsByValue: new Map(),
    highlightedCells: [],
    lastHandSig: '',
    lastAnimatedMoveKey: null,
    activeModal: null,
    modalReturnFocus: null,
    turnRemainingMs: 0,
    timerLastTickTs: null,
    timerTimeout: null,
    timerPillEl: null,
    timerTurnEl: null,
    timerBankEl: null,
    fanfareTimer: null,
    lastTickSecPlayed: null,
    lastTimerSig: '',
    lastErrorCode: null,
    confirmCallback: null,
    onlineMode: false,
    onlineViewerIndex: -1,
    onlineRoom: null,
    onlineDeadStatus: null,
    onlineLastTurnKey: '',
    onlineEmoteTimer: null,
    onlineConnStatus: Online ? Online.getStatus() : 'offline',
    onlinePendingMove: false,
    onlinePendingTimer: null,
    onlineErrorTimer: null,
    onlineTransientError: '',
    onlineVictoryShownKey: '',
    onlineFatalDisconnected: false,
    wasMyOnlineTurn: false,
    dcCountdownInterval: null
  };

  function getUiPhase() {
    if (!game || $('game-screen').classList.contains('hidden')) return 'setup';
    if (isGameEnded()) return 'ended';
    if (ui.privacyActive) return 'privacy';
    if (ui.spectatorPaused) return 'bot_paused';
    const player = game.players[game.currentPlayerIndex];
    if (player.isBot || ui.isBotThinking) return 'bot_thinking';
    if (ui.onlineMode && game.currentPlayerIndex !== ui.onlineViewerIndex) return 'waiting_opponent';
    if (ui.swapMode) return 'swap';
    return 'build';
  }

  function canHumanAct() {
    if (!game || isGameEnded() || ui.privacyActive || ui.isBotThinking) return false;
    if (ui.onlineMode) {
      return ui.onlineConnStatus === 'online' &&
        !ui.onlinePendingMove &&
        !ui.onlineFatalDisconnected &&
        game.currentPlayerIndex === ui.onlineViewerIndex &&
        !game.players[game.currentPlayerIndex].isBot;
    }
    return !game.players[game.currentPlayerIndex].isBot;
  }

  function canHumanBuild() {
    return canHumanAct() && !ui.swapMode;
  }

  function clearPendingTen() {
    ui.pendingTenPrefix = false;
    if (ui.pendingTenTimer !== null) {
      clearTimeout(ui.pendingTenTimer);
      ui.pendingTenTimer = null;
    }
  }

  function getCachedDeadStatus() {
    if (!game || isGameEnded()) {
      return {
        isDead: false,
        canFreeRedraw: false,
        noBoardTargets: false,
        redrawsUsed: 0,
        maxRedraws: E.MAX_FREE_REDRAWS_PER_TURN
      };
    }
    if (ui.onlineMode) {
      return ui.onlineDeadStatus || {
        isDead: false,
        canFreeRedraw: false,
        noBoardTargets: false,
        redrawsUsed: 0,
        maxRedraws: E.MAX_FREE_REDRAWS_PER_TURN
      };
    }
    const key = game.turnNumber + ':' + game.currentPlayerIndex + ':' + (game.freeRedrawsThisTurn || 0) + ':' + (game.usedFastSwapThisTurn ? 1 : 0);
    if (ui.deadStatusCacheKey !== key) {
      ui.deadStatusCache = E.getDeadHandStatus(game);
      ui.deadStatusCacheKey = key;
    }
    return ui.deadStatusCache;
  }

  const $ = (id) => document.getElementById(id);

  // Metallic 2-tone Shield SVG helpers
  const SHIELD_WHITE_SVG = '<svg class="seal-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" fill="#c9d1d9" stroke="#3b2d22" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91V2z" fill="#fbf7ef"/>' +
    '</svg>';
  const SHIELD_GOLD_SVG = '<svg class="seal-icon gold" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" fill="#c9942a" stroke="#5c3b09" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91V2z" fill="#fff2b8"/>' +
    '</svg>';
  const SOUND_ON_SVG = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  const SOUND_OFF_SVG = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';

  const SHIELD_INLINE_SILVER = '<svg class="inline-shield" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" fill="#c9d1d9" stroke="#3b2d22" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91V2z" fill="#fbf7ef"/>' +
    '</svg>';
  const SHIELD_INLINE_GOLD = '<svg class="inline-shield" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" fill="#c9942a" stroke="#5c3b09" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91V2z" fill="#fff2b8"/>' +
    '</svg>';
  const UI_ICONS = {
    bolt: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    refresh: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
    clock: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
    swords: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/><path d="M9.5 17.5L21 6V3h-3L6.5 14.5"/></svg>',
    ban: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/></svg>',
    bot: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/></svg>',
    copy: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    crown: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18l-2-10-4.5 4L12 6l-2.5 6L5 8l-2 10z"/></svg>',
    plug: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a6 6 0 0 1-12 0V8z"/></svg>',
    users: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    warn: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    check: '<svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>'
  };

  function renderSealBadges(level) {
    if (!level || level <= 0) return '';
    if (level === 1) return '<span class="seal-badges">' + SHIELD_WHITE_SVG + '</span>';
    return '<span class="seal-badges">' + SHIELD_GOLD_SVG + SHIELD_GOLD_SVG + '</span>';
  }

  function renderInlineShield(level) {
    if (!level || level <= 0) return '';
    if (level === 1) return SHIELD_INLINE_SILVER;
    return SHIELD_INLINE_GOLD + SHIELD_INLINE_GOLD;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHexColor(hex, fallback) {
    return (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) ? hex : (fallback || '#4b5563');
  }

  function clearOnlinePendingMove() {
    ui.onlinePendingMove = false;
    if (ui.onlinePendingTimer !== null) {
      clearTimeout(ui.onlinePendingTimer);
      ui.onlinePendingTimer = null;
    }
  }

  function setOnlinePendingMove(flag) {
    clearOnlinePendingMove();
    if (!flag) return;
    ui.onlinePendingMove = true;
    ui.onlinePendingTimer = setTimeout(() => {
      ui.onlinePendingTimer = null;
      if (ui.onlinePendingMove) {
        ui.onlinePendingMove = false;
        if (game && ui.onlineMode) {
          renderHand();
          renderExpressionBuilder(ui.swapMode ? null : E.evaluateExpression(ui.tokens));
        }
      }
    }, 5000);
  }

  function clearOnlineErrorTimer() {
    if (ui.onlineErrorTimer !== null) {
      clearTimeout(ui.onlineErrorTimer);
      ui.onlineErrorTimer = null;
    }
  }

  // ==================== SETUP SCREEN ====================
  function renderPlayerRows() {
    const container = $('player-rows');
    container.innerHTML = '';
    const isTeam = setup.playerCount === 4 && setup.teamMode;

    for (let i = 0; i < setup.playerCount; i++) {
      const p = setup.players[i];
      const teamId = isTeam ? (i % 2) : i;
      const col = isTeam ? E.TEAM_COLORS[teamId] : E.PLAYER_COLORS[i];

      const rowWrap = document.createElement('div');
      rowWrap.className = 'player-row-wrap';
      rowWrap.style.boxShadow = 'inset 3.5px 0 0 ' + col.hex;

      const row = document.createElement('div');
      row.className = 'player-row';

      const dot = document.createElement('span');
      dot.className = 'player-dot';
      dot.style.background = col.hex;

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'player-name-input';
      input.value = p.name;
      input.maxLength = 18;
      input.placeholder = 'Oyuncu ' + (i + 1);
      input.addEventListener('input', () => {
        setup.players[i].name = input.value;
      });

      const teamBadge = document.createElement('span');
      teamBadge.className = 'player-team-pill' + (isTeam ? '' : ' hidden');
      if (isTeam) {
        teamBadge.style.background = col.soft;
        teamBadge.style.color = col.ink;
        teamBadge.textContent = teamId === 0 ? 'Mavi' : 'Kırmızı';
      }

      const seg = document.createElement('div');
      seg.className = 'segmented';

      const btnHuman = document.createElement('button');
      btnHuman.type = 'button';
      btnHuman.className = 'seg-btn' + (!p.isBot ? ' active' : '');
      btnHuman.setAttribute('aria-pressed', String(!p.isBot));
      btnHuman.textContent = 'İnsan';

      const btnBot = document.createElement('button');
      btnBot.type = 'button';
      btnBot.className = 'seg-btn' + (p.isBot ? ' active' : '');
      btnBot.setAttribute('aria-pressed', String(p.isBot));
      btnBot.textContent = 'Bot';

      const diffRow = document.createElement('div');
      diffRow.className = 'bot-diff-row' + (p.isBot ? '' : ' hidden');
      const diffLbl = document.createElement('span');
      diffLbl.className = 'bot-diff-label';
      diffLbl.textContent = 'Zorluk:';
      diffRow.appendChild(diffLbl);
      const diffBtns = [];
      ['easy', 'medium', 'hard'].forEach((diffKey) => {
        const db = document.createElement('button');
        db.type = 'button';
        db.className = 'diff-pill' + (p.botDifficulty === diffKey ? ' active' : '');
        db.setAttribute('aria-pressed', String(p.botDifficulty === diffKey));
        db.textContent = DIFF_LABELS[diffKey];
        db.addEventListener('click', () => {
          setup.players[i].botDifficulty = diffKey;
          diffBtns.forEach((other, idx) => {
            const active = ['easy', 'medium', 'hard'][idx] === diffKey;
            other.classList.toggle('active', active);
            other.setAttribute('aria-pressed', String(active));
          });
        });
        diffBtns.push(db);
        diffRow.appendChild(db);
      });

      btnHuman.addEventListener('click', () => {
        setup.players[i].isBot = false;
        const trimmed = setup.players[i].name.trim();
        if (!trimmed || /^(Oyuncu|Bot) \d+$/.test(trimmed)) {
          setup.players[i].name = nextAvailableDefaultName('Oyuncu', i);
        }
        input.value = setup.players[i].name;
        btnHuman.classList.toggle('active', true);
        btnHuman.setAttribute('aria-pressed', 'true');
        btnBot.classList.toggle('active', false);
        btnBot.setAttribute('aria-pressed', 'false');
        diffRow.classList.add('hidden');
        updatePrivacyToggleVisibility();
      });

      btnBot.addEventListener('click', () => {
        setup.players[i].isBot = true;
        const trimmed = setup.players[i].name.trim();
        if (!trimmed || /^(Oyuncu|Bot) \d+$/.test(trimmed)) {
          setup.players[i].name = nextAvailableDefaultName('Bot', i);
        }
        input.value = setup.players[i].name;
        btnHuman.classList.toggle('active', false);
        btnHuman.setAttribute('aria-pressed', 'false');
        btnBot.classList.toggle('active', true);
        btnBot.setAttribute('aria-pressed', 'true');
        diffRow.classList.remove('hidden');
        updatePrivacyToggleVisibility();
      });

      seg.appendChild(btnHuman);
      seg.appendChild(btnBot);

      row.appendChild(dot);
      row.appendChild(input);
      row.appendChild(teamBadge);
      row.appendChild(seg);
      rowWrap.appendChild(row);
      rowWrap.appendChild(diffRow);
      container.appendChild(rowWrap);
    }
  }

  function updateBoardSizeButtons() {
    $('board-size-group').querySelectorAll('button[data-size]').forEach(b => {
      const isActive = Number(b.dataset.size) === setup.size;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-pressed', String(isActive));
    });
  }

  function updateTeamControlsVisibility() {
    const showTeam = setup.playerCount === 4;
    $('team-mode-wrap').classList.toggle('hidden', !showTeam);
  }

  function updatePrivacyToggleVisibility() {
    let humans = 0;
    for (let i = 0; i < setup.playerCount; i++) {
      if (!setup.players[i].isBot) humans++;
    }
    $('privacy-row-wrap').classList.toggle('hidden', humans < 2);
  }

  function bindSetupEvents() {
    $('player-count-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-count]');
      if (!btn) return;
      setup.playerCount = Number(btn.dataset.count);
      if (setup.playerCount !== 4) setup.teamMode = false;

      // Auto-pick recommended board size
      setup.size = setup.playerCount === 2 ? 8 : 10;
      updateBoardSizeButtons();

      $('player-count-group').querySelectorAll('button').forEach(b => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', String(isActive));
      });
      $('team-mode-wrap').querySelectorAll('button').forEach(b => {
        const isActive = (b.dataset.team === '1') === setup.teamMode;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', String(isActive));
      });
      updateTeamControlsVisibility();
      renderPlayerRows();
      updatePrivacyToggleVisibility();
    });

    $('team-mode-wrap').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-team]');
      if (!btn) return;
      setup.teamMode = btn.dataset.team === '1';
      $('team-mode-wrap').querySelectorAll('button').forEach(b => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', String(isActive));
      });
      updateTeamControlsVisibility();
      renderPlayerRows();
    });

    $('board-size-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-size]');
      if (!btn) return;
      setup.size = Number(btn.dataset.size);
      updateBoardSizeButtons();
    });

    $('turn-timer-group').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-time]');
      if (!btn) return;
      setup.turnTimeLimit = Number(btn.dataset.time);
      $('turn-timer-group').querySelectorAll('button').forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', String(isActive));
      });
      if ($('timer-setup-hint')) {
        $('timer-setup-hint').classList.toggle('hidden', setup.turnTimeLimit === 0);
      }
    });

    $('privacy-toggle').addEventListener('change', (e) => {
      setup.privacyCurtain = e.target.checked;
    });

    $('start-game-btn').addEventListener('click', () => {
      const isTeam = setup.playerCount === 4 && setup.teamMode;
      const players = [];
      for (let i = 0; i < setup.playerCount; i++) {
        const name = (setup.players[i].name || '').trim() || (setup.players[i].isBot ? 'Bot ' + (i + 1) : 'Oyuncu ' + (i + 1));
        players.push({
          name,
          isBot: setup.players[i].isBot,
          botDifficulty: setup.players[i].botDifficulty || 'medium',
          color: isTeam ? E.TEAM_COLORS[i % 2] : E.PLAYER_COLORS[i]
        });
      }
      startGame({
        size: setup.size,
        teamMode: isTeam,
        privacyCurtain: setup.privacyCurtain,
        turnTimeLimit: setup.turnTimeLimit,
        players
      });
    });

    $('setup-tutorial-btn').addEventListener('click', openTutorial);
    if ($('game-tutorial-btn')) $('game-tutorial-btn').addEventListener('click', openTutorial);
    if ($('rules-tutorial-btn')) $('rules-tutorial-btn').addEventListener('click', () => { closeRulesModal(); openTutorial(); });
    $('close-tutorial-btn').addEventListener('click', closeTutorial);
    $('tutorial-modal').addEventListener('click', (e) => {
      if (e.target === $('tutorial-modal')) closeTutorial();
    });

    $('confirm-cancel-btn').addEventListener('click', () => closeConfirmModal(false));
    $('confirm-ok-btn').addEventListener('click', () => closeConfirmModal(true));
    $('confirm-modal').addEventListener('click', (e) => {
      if (e.target === $('confirm-modal')) closeConfirmModal(false);
    });

    $('sound-toggle-btn').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!Sfx) return;
      Sfx.toggleSound();
      syncSoundButton();
    });

    $('setup-rules-btn').addEventListener('click', openRulesModal);
    $('game-rules-btn').addEventListener('click', openRulesModal);
    $('close-rules-btn').addEventListener('click', closeRulesModal);
    $('rules-modal').addEventListener('click', (e) => {
      if (e.target === $('rules-modal')) closeRulesModal();
    });

    $('deck-badge').addEventListener('click', () => {
      openDiscardModal();
    });
    $('close-discard-btn').addEventListener('click', closeDiscardModal);
    $('discard-modal').addEventListener('click', (e) => {
      if (e.target === $('discard-modal')) closeDiscardModal();
    });

    $('back-to-setup-btn').addEventListener('click', () => returnToSetup(true));
    $('victory-setup-btn').addEventListener('click', () => {
      closeModal($('victory-modal'), false);
      returnToSetup(false);
    });
    $('victory-rematch-btn').addEventListener('click', () => {
      closeModal($('victory-modal'), false);
      getActiveSession().submitRematch();
    });
    $('victory-inspect-btn').addEventListener('click', () => {
      closeVictoryModal(true);
    });
    $('result-review-btn').addEventListener('click', () => {
      showVictoryModal();
    });

    $('setup-settings-btn').addEventListener('click', openSettingsModal);
    $('game-settings-btn').addEventListener('click', openSettingsModal);
    $('close-settings-btn').addEventListener('click', closeSettingsModal);
    $('settings-modal').addEventListener('click', (e) => {
      if (e.target === $('settings-modal')) closeSettingsModal();
    });
    $('setting-sound-toggle').addEventListener('change', (e) => {
      if (Sfx) Sfx.setSoundEnabled(e.target.checked);
      syncSoundButton();
    });
    $('setting-haptics-toggle').addEventListener('change', (e) => {
      if (Sfx) Sfx.setHapticsEnabled(e.target.checked);
    });
    $('setting-colorblind-toggle').addEventListener('change', (e) => {
      uiPrefs.colorblind = e.target.checked;
      saveUiPrefs();
      applyUiPrefs();
      if (game) renderScoreboard();
    });
    $('setting-hide-names-toggle').addEventListener('change', (e) => {
      uiPrefs.hidePublicNames = e.target.checked;
      saveUiPrefs();
      if (game) renderTurnState();
    });
    $('setting-reset-data-btn').addEventListener('click', () => {
      openConfirmModal(
        'Veriler Sıfırlansın mı?',
        'Ayarların, takma adın ve yerel kayıtların cihazdan silinecek.',
        () => {
          resetAllLocalData();
        },
        'Sıfırla'
      );
    });
  }

  function nextAvailableDefaultName(prefix, excludeIdx) {
    const used = new Set();
    for (let k = 0; k < setup.playerCount; k++) {
      if (k === excludeIdx) continue;
      used.add(setup.players[k].name.trim());
    }
    const preferred = prefix + ' ' + (excludeIdx + 1);
    if (!used.has(preferred)) return preferred;
    let n = 1;
    while (used.has(prefix + ' ' + n)) n++;
    return prefix + ' ' + n;
  }

  function getFocusableElements(container) {
    if (!container) return [];
    const list = container.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    const out = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].offsetParent !== null) out.push(list[i]);
    }
    return out;
  }

  function openModal(modalEl) {
    if (!modalEl) return;
    if (modalEl._closeTimer) {
      clearTimeout(modalEl._closeTimer);
      modalEl._closeTimer = null;
    }
    // Pause bot moves while any modal is open so bots never play/win behind Tutorial/Rules/Confirm
    clearBotTimer();
    if (ui.activeModal && ui.activeModal !== modalEl) {
      const prev = ui.activeModal;
      if (prev._closeTimer) {
        clearTimeout(prev._closeTimer);
        prev._closeTimer = null;
      }
      if (prev === $('tutorial-modal') && Tut) Tut.close(true);
      if (prev === $('confirm-modal')) ui.confirmCallback = null;
      prev.classList.remove('is-closing');
      prev.classList.add('hidden');
      // Preserve original ui.modalReturnFocus from before the modal stack
    } else if (ui.activeModal !== modalEl) {
      ui.modalReturnFocus = (document.activeElement instanceof HTMLElement) ? document.activeElement : null;
    }
    ui.activeModal = modalEl;
    modalEl.classList.remove('is-closing', 'hidden');
    if ($('setup-screen')) $('setup-screen').inert = true;
    if ($('game-screen')) $('game-screen').inert = true;
    const focusables = getFocusableElements(modalEl);
    if (focusables.length > 0) focusables[0].focus();
  }

  function closeModal(modalEl, restoreFocus) {
    if (!modalEl) return;
    const shouldRestore = restoreFocus !== false;
    const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (modalEl._closeTimer) {
      clearTimeout(modalEl._closeTimer);
      modalEl._closeTimer = null;
    }
    if (reduced || modalEl.classList.contains('hidden')) {
      modalEl.classList.remove('is-closing');
      modalEl.classList.add('hidden');
    } else {
      modalEl.classList.add('is-closing');
      modalEl._closeTimer = setTimeout(() => {
        modalEl._closeTimer = null;
        modalEl.classList.add('hidden');
        modalEl.classList.remove('is-closing');
      }, 155);
    }
    if (ui.activeModal === modalEl) {
      const target = ui.modalReturnFocus;
      ui.activeModal = null;
      ui.modalReturnFocus = null;
      if ($('setup-screen')) $('setup-screen').inert = false;
      if ($('game-screen')) $('game-screen').inert = false;
      ui.timerLastTickTs = performance.now();
      if (shouldRestore && target && target.isConnected && target.offsetParent !== null) {
        target.focus();
      }
      if (!ui.onlineMode && game && !isGameEnded() && !ui.spectatorPaused && game.players[game.currentPlayerIndex].isBot) {
        maybeTriggerBotTurn();
      } else if (shouldTimerTick()) {
        startTimerLoop();
      }
    }
  }

  function openRulesModal() {
    openModal($('rules-modal'));
  }

  function closeRulesModal() {
    closeModal($('rules-modal'), true);
  }

  function openDiscardModal() {
    if (!game) return;
    renderDiscardModal();
    openModal($('discard-modal'));
  }

  function closeDiscardModal() {
    closeModal($('discard-modal'), true);
  }

  function closeVictoryModal(showReviewBtn) {
    closeModal($('victory-modal'), true);
    if (showReviewBtn) $('result-review-btn').classList.remove('hidden');
  }

  function openConfirmModal(title, message, onConfirm, okLabel) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    $('confirm-ok-btn').textContent = okLabel || 'Onayla';
    ui.confirmCallback = onConfirm;
    openModal($('confirm-modal'));
  }

  function closeConfirmModal(confirmed) {
    const cb = ui.confirmCallback;
    ui.confirmCallback = null;
    closeModal($('confirm-modal'), !confirmed);
    if (confirmed && typeof cb === 'function') cb();
  }

  function openTutorial() {
    if (!Tut) return;
    Tut.open({
      onOpen: () => openModal($('tutorial-modal')),
      onClose: () => closeModal($('tutorial-modal'), true)
    });
  }

  function closeTutorial() {
    if (Tut) Tut.close();
    else closeModal($('tutorial-modal'), true);
    syncTutorialNudge();
  }

  function syncTutorialNudge() {
    const btn = $('setup-tutorial-btn');
    if (!btn) return;
    const done = Boolean(Tut && typeof Tut.isDone === 'function' && Tut.isDone());
    btn.classList.toggle('tut-nudge', !done);
  }

  function syncSettingsControls() {
    $('setting-sound-toggle').checked = Sfx ? Sfx.isSoundEnabled() : true;
    $('setting-haptics-toggle').checked = Sfx ? Sfx.isHapticsEnabled() : true;
    $('setting-colorblind-toggle').checked = Boolean(uiPrefs.colorblind);
    $('setting-hide-names-toggle').checked = Boolean(uiPrefs.hidePublicNames);
  }

  function openSettingsModal() {
    syncSettingsControls();
    openModal($('settings-modal'));
  }

  function closeSettingsModal() {
    closeModal($('settings-modal'), true);
  }

  function resetAllLocalData() {
    try {
      if (window.localStorage) {
        const toDel = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith('islem_dortlu_')) toDel.push(k);
        }
        toDel.forEach((k) => window.localStorage.removeItem(k));
      }
      if (window.sessionStorage) {
        const toDel = [];
        for (let i = 0; i < window.sessionStorage.length; i++) {
          const k = window.sessionStorage.key(i);
          if (k && k.startsWith('islem_dortlu_')) toDel.push(k);
        }
        toDel.forEach((k) => window.sessionStorage.removeItem(k));
      }
    } catch (e) {}
    uiPrefs.colorblind = false;
    uiPrefs.hidePublicNames = false;
    applyUiPrefs();
    if (Sfx) {
      Sfx.setSoundEnabled(true);
      Sfx.setHapticsEnabled(true);
    }
    syncSoundButton();
    syncSettingsControls();
    syncTutorialNudge();
    if ($('online-name-input')) $('online-name-input').value = 'Oyuncu';
    if (game) renderTurnState();
    showOnlineError('Yerel veriler sıfırlandı.');
  }

  function syncSoundButton() {
    const btn = $('sound-toggle-btn');
    if (!btn || !Sfx) return;
    const on = Sfx.isSoundEnabled();
    btn.innerHTML = on ? SOUND_ON_SVG : SOUND_OFF_SVG;
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Ses Açık' : 'Ses Kapalı';
  }

  function clearBotTimer() {
    if (ui.botTimer !== null) {
      clearTimeout(ui.botTimer);
      ui.botTimer = null;
    }
    ui.isBotThinking = false;
  }

  function blurIfPointerClick(e) {
    // Preserve focus for keyboard (Tab + Enter/Space) users; avoid Space/Enter re-firing after mouse clicks
    if (e && e.detail > 0 && e.currentTarget && typeof e.currentTarget.blur === 'function') {
      e.currentTarget.blur();
    }
  }

  function clearVictoryTimer() {
    if (ui.victoryModalTimer !== null) {
      clearTimeout(ui.victoryModalTimer);
      ui.victoryModalTimer = null;
    }
  }

  function clearFanfareTimer() {
    if (ui.fanfareTimer !== null) {
      clearTimeout(ui.fanfareTimer);
      ui.fanfareTimer = null;
    }
  }

  function isActiveHumanMatch() {
    if (!game || isGameEnded() || isSpectatorMode()) return false;
    return ui.onlineMode || game.turnNumber > 1;
  }

  function returnToSetup(requireConfirm) {
    if (requireConfirm && isActiveHumanMatch()) {
      openConfirmModal(
        ui.onlineMode ? 'Maçtan Ayrıl' : 'Menüye Dön',
        ui.onlineMode
          ? (ui.onlineRoom && ui.onlineRoom.isPublic
            ? 'Hızlı maçtan ayrılırsan yerine bot geçer; tekrarında bekleme cezası uygulanır.'
            : 'Maçtan ayrılırsan yerine bot devam eder.')
          : 'Devam eden maç sonlandırılacak.',
        () => returnToSetup(false),
        ui.onlineMode ? 'Ayrıl' : 'Menüye Dön'
      );
      return;
    }
    const wasOnline = ui.onlineMode;
    stopTimerLoop();
    stopDisconnectCountdownLoop();
    releaseWakeLock();
    clearBotTimer();
    clearVictoryTimer();
    clearFanfareTimer();
    clearPendingTen();
    clearOnlinePendingMove();
    clearOnlineErrorTimer();
    document.title = BASE_DOC_TITLE;
    if (ui.onlineEmoteTimer) {
      clearTimeout(ui.onlineEmoteTimer);
      ui.onlineEmoteTimer = null;
    }
    ui.spectatorPaused = false;
    ui.confirmCallback = null;
    ui.onlineMode = false;
    ui.onlineViewerIndex = -1;
    ui.onlineDeadStatus = null;
    ui.onlineLastTurnKey = '';
    ui.onlineVictoryShownKey = '';
    ui.onlineFatalDisconnected = false;
    ui.onlineTransientError = '';
    ui.wasMyOnlineTurn = false;
    ui.onlineRoom = null;
    if (wasOnline && Online) Online.leaveRoom();
    renderOnlineLobby(null);
    if (Tut) Tut.close(true);
    closeModal($('victory-modal'), false);
    closeModal($('discard-modal'), false);
    closeModal($('rules-modal'), false);
    closeModal($('settings-modal'), false);
    closeModal($('confirm-modal'), false);
    closeModal($('tutorial-modal'), false);
    $('game-screen').classList.add('hidden');
    $('setup-screen').classList.remove('hidden');
    $('result-review-btn').classList.add('hidden');
    $('timer-pill').classList.add('hidden');
    $('emote-bar').classList.add('hidden');
    $('emote-toast').classList.add('hidden');
    $('game-online-banner').classList.add('hidden');
    ui.boardCells = [];
    ui.cellsByValue = new Map();
    ui.highlightedCells = [];
    ui.lastHandSig = '';
    ui.lastToastKey = '';
    ui.logDirty = false;
    ui.lastAnimatedMoveKey = null;
    ui.lastTimerSig = '';
    ui.scoreboardDom = null;
    ui.lastHandHideCards = null;
    if (Sfx && typeof Sfx.setHapticsSuppressed === 'function') Sfx.setHapticsSuppressed(false);
    game = null;
  }

  // ==================== TURN TIMER (Monotonic performance.now) ====================
  function formatMmSs(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function shouldTimerTick() {
    if (!game || !game.turnTimeLimit || game.turnTimeLimit <= 0) return false;
    if (isGameEnded()) return false;
    if (ui.onlineMode) {
      return !game.players[game.currentPlayerIndex].isBot;
    }
    if (document.hidden || ui.privacyActive || ui.spectatorPaused || ui.isBotThinking) return false;
    // Allow viewing discard tracker without freezing the turn clock; pause only for Rules/Tutorial/Confirm/Victory
    if (ui.activeModal && ui.activeModal !== $('discard-modal') && !ui.activeModal.classList.contains('hidden')) return false;
    return !game.players[game.currentPlayerIndex].isBot;
  }

  function resetTurnTimerForCurrentPlayer() {
    if (!game || !game.turnTimeLimit || game.turnTimeLimit <= 0) {
      ui.turnRemainingMs = 0;
      ui.lastTickSecPlayed = null;
      ui.timerLastTickTs = null;
      renderTimerPill();
      return;
    }
    const player = game.players[game.currentPlayerIndex];
    ui.turnRemainingMs = E.getEffectiveTurnLimitSec(game, player) * 1000;
    ui.lastTickSecPlayed = null;
    ui.timerLastTickTs = performance.now();
    ui.lastTimerSig = '';
    renderTimerPill();
  }

  function ensureTimerEls() {
    if (!ui.timerPillEl) ui.timerPillEl = $('timer-pill');
    if (!ui.timerTurnEl) ui.timerTurnEl = $('timer-turn');
    if (!ui.timerBankEl) ui.timerBankEl = $('timer-bank');
    return ui.timerPillEl;
  }

  function renderTimerPill() {
    const pill = ensureTimerEls();
    if (!pill) return;
    if (!game || !game.turnTimeLimit || game.turnTimeLimit <= 0 || isGameEnded()) {
      pill.classList.add('hidden');
      return;
    }
    pill.classList.remove('hidden');
    const player = game.players[game.currentPlayerIndex];
    const inBank = ui.turnRemainingMs <= 0 && !player.isBot;
    const bankSec = Math.max(0, Math.ceil((player.timeBankMs || 0) / 1000));
    const turnStr = player.isBot ? 'BOT' : (inBank ? '00:00' : formatMmSs(ui.turnRemainingMs));
    const bankStr = player.isBot ? '' : ('+' + bankSec + 's');
    const totalLeftMs = ui.turnRemainingMs + (player.timeBankMs || 0);
    const mode = player.isBot
      ? ''
      : (inBank
        ? (player.timeBankMs <= 5000 ? 'danger' : 'bank')
        : (ui.turnRemainingMs <= 5000 ? 'danger' : (ui.turnRemainingMs <= 10000 ? 'warn' : '')));
    const sig = turnStr + '|' + bankStr + '|' + mode + '|' + (totalLeftMs <= 0 ? '0' : '1');
    if (sig === ui.lastTimerSig) return;
    ui.lastTimerSig = sig;
    if (ui.timerTurnEl) ui.timerTurnEl.textContent = turnStr;
    if (ui.timerBankEl) {
      ui.timerBankEl.textContent = bankStr;
      ui.timerBankEl.classList.toggle('hidden', player.isBot);
    }
    pill.className = 'timer-pill' + (mode ? ' ' + mode : '');
  }

  function stopTimerLoop() {
    if (ui.timerTimeout !== null) {
      clearTimeout(ui.timerTimeout);
      ui.timerTimeout = null;
    }
    ui.timerLastTickTs = null;
  }

  function scheduleNextTimerTick() {
    if (ui.timerTimeout !== null) {
      clearTimeout(ui.timerTimeout);
      ui.timerTimeout = null;
    }
    if (!shouldTimerTick()) {
      renderTimerPill();
      return;
    }
    const player = game.players[game.currentPlayerIndex];
    const totalLeftMs = ui.turnRemainingMs + (player.timeBankMs || 0);
    const rem = totalLeftMs % 1000;
    const delay = totalLeftMs <= 0 ? 1000 : Math.min(1000, Math.max(50, rem === 0 ? 1000 : rem));

    ui.timerTimeout = setTimeout(() => {
      ui.timerTimeout = null;
      const now = performance.now();
      if (!shouldTimerTick()) {
        ui.timerLastTickTs = now;
        renderTimerPill();
        return;
      }
      const prev = ui.timerLastTickTs !== null ? ui.timerLastTickTs : now;
      const dt = Math.min(2000, Math.max(0, now - prev));
      ui.timerLastTickTs = now;

      const cur = game.players[game.currentPlayerIndex];
      const nextClock = E.deductTurnClock(ui.turnRemainingMs, cur.timeBankMs, dt);
      ui.turnRemainingMs = nextClock.turnRemainingMs;
      cur.timeBankMs = nextClock.timeBankMs;

      const newTotalLeftMs = nextClock.totalLeftMs;
      const secLeft = Math.ceil(newTotalLeftMs / 1000);
      if (newTotalLeftMs > 0 && newTotalLeftMs <= 5000 && secLeft !== ui.lastTickSecPlayed) {
        ui.lastTickSecPlayed = secLeft;
        if (!ui.onlineMode || game.currentPlayerIndex === ui.onlineViewerIndex) {
          playSfx('tick', true);
        }
      }

      renderTimerPill();

      if (newTotalLeftMs <= 0) {
        if (ui.onlineMode) {
          // Server is authoritative for online timeouts
          return;
        }
        const prevIdx = game.currentPlayerIndex;
        const res = E.applyTimeoutMove(game);
        if (res.ok) {
          playSfx('timeout');
          afterTurnAdvanced(prevIdx);
        }
        return;
      }

      scheduleNextTimerTick();
    }, delay);
  }

  function startTimerLoop() {
    stopTimerLoop();
    if (!game || !game.turnTimeLimit || game.turnTimeLimit <= 0) return;
    ui.timerLastTickTs = performance.now();
    renderTimerPill();
    scheduleNextTimerTick();
  }

  // ==================== GAME LIFECYCLE ====================
  function isGameEnded() {
    return E.isGameEnded(game);
  }

  function isSpectatorMode() {
    return Boolean(game && humanCount() === 0);
  }

  function startGame(config) {
    if (ui.onlineRoom && Online) {
      Online.leaveRoom();
      ui.onlineRoom = null;
      renderOnlineLobby(null);
    }
    stopDisconnectCountdownLoop();
    document.title = BASE_DOC_TITLE;
    ui.onlineMode = false;
    ui.onlineViewerIndex = -1;
    ui.onlineDeadStatus = null;
    ui.onlineLastTurnKey = '';
    ui.onlineVictoryShownKey = '';
    ui.onlineFatalDisconnected = false;
    ui.onlineTransientError = '';
    ui.wasMyOnlineTurn = false;
    clearOnlinePendingMove();
    clearOnlineErrorTimer();
    $('game-online-banner').classList.add('hidden');
    $('emote-bar').classList.add('hidden');
    $('emote-toast').classList.add('hidden');

    clearBotTimer();
    clearVictoryTimer();
    clearFanfareTimer();
    lastConfig = JSON.parse(JSON.stringify(config));
    game = E.createGame(config);
    ui.tokens = [];
    ui.caretIndex = 0;
    ui.swapMode = false;
    ui.swapSelectedIds.clear();
    ui.privacyActive = false;
    ui.spectatorPaused = false;
    ui.lastHumanPlayerIndex = game.players[0].isBot ? null : 0;
    ui.hoveredCell = null;
    ui.pinnedTarget = null;
    ui.lastToastKey = '';
    ui.lastHandSig = '';
    ui.logDirty = false;
    ui.lastAnimatedMoveKey = null;
    ui.lastErrorCode = null;
    clearPendingTen();
    ui.logCollapsed = window.innerWidth <= 760 || window.innerHeight <= 700;
    ui.deadStatusCacheKey = null;
    ui.deadStatusCache = null;

    closeModal($('victory-modal'), false);
    closeModal($('discard-modal'), false);
    closeModal($('rules-modal'), false);
    closeModal($('settings-modal'), false);
    closeModal($('confirm-modal'), false);
    closeModal($('tutorial-modal'), false);
    $('setup-screen').classList.add('hidden');
    $('game-screen').classList.remove('hidden');
    try { window.scrollTo(0, 0); } catch (e) {}
    $('result-review-btn').classList.add('hidden');
    $('mode-tag').classList.toggle('hidden', !game.teamMode);

    initBoardDOM();
    if (Sfx && typeof Sfx.setHapticsSuppressed === 'function') Sfx.setHapticsSuppressed(isSpectatorMode());
    resetTurnTimerForCurrentPlayer();
    startTimerLoop();
    requestWakeLock();
    renderLogCollapse();
    renderTurnState();
    maybeTriggerBotTurn();
  }

  function renderLogCollapse() {
    const logList = $('log-list');
    const logPanel = $('log-panel');
    const toggleBtn = $('btn-toggle-log');
    if (!logList || !toggleBtn) return;
    logList.classList.toggle('hidden', ui.logCollapsed);
    if (logPanel) logPanel.classList.toggle('panel-collapsed', ui.logCollapsed);
    toggleBtn.textContent = ui.logCollapsed ? 'Göster' : 'Gizle';
    toggleBtn.setAttribute('aria-expanded', String(!ui.logCollapsed));
  }

  function getUsedCardIds() {
    const used = new Set();
    for (let i = 0; i < ui.tokens.length; i++) {
      if (ui.tokens[i].cardId) used.add(ui.tokens[i].cardId);
    }
    return used;
  }

  // Stack-based parenthesis state (never breaks when deleting an earlier '(')
  function getParenState() {
    let totalLparens = 0;
    let totalRparens = 0;
    let unmatchedRparens = 0;
    let openGlobal = 0;
    let openBeforeCaret = 0;
    for (let i = 0; i < ui.tokens.length; i++) {
      const t = ui.tokens[i];
      if (t.type === 'lparen') {
        totalLparens++;
        openGlobal++;
      } else if (t.type === 'rparen') {
        totalRparens++;
        if (openGlobal > 0) openGlobal--;
        else unmatchedRparens++;
      }
      if (i === ui.caretIndex - 1) openBeforeCaret = openGlobal;
    }
    if (ui.caretIndex === 0) openBeforeCaret = 0;
    return { totalLparens, totalRparens, unmatchedRparens, openGlobal, openBeforeCaret };
  }

  function humanCount() {
    if (!game) return 0;
    let cnt = 0;
    for (let i = 0; i < game.players.length; i++) {
      if (!game.players[i].isBot) cnt++;
    }
    return cnt;
  }

  function afterTurnAdvanced(prevPlayerIndex) {
    ui.tokens = [];
    ui.caretIndex = 0;
    ui.swapMode = false;
    ui.swapSelectedIds.clear();
    ui.hoveredCell = null;
    ui.pinnedTarget = null;
    ui.lastErrorCode = null;
    clearPendingTen();

    if (!game.players[prevPlayerIndex].isBot) {
      ui.lastHumanPlayerIndex = prevPlayerIndex;
    }

    if (isGameEnded()) {
      stopTimerLoop();
      releaseWakeLock();
      ui.privacyActive = false;
      renderTurnState();
      clearFanfareTimer();
      if (game.isDraw) {
        ui.fanfareTimer = setTimeout(() => { ui.fanfareTimer = null; playSfx('draw'); }, 260);
      } else if (!game.endedByForfeit) {
        ui.fanfareTimer = setTimeout(() => { ui.fanfareTimer = null; playSfx('win'); }, 260);
      }
      clearVictoryTimer();
      const winDelay = (game.winningCells && game.winningCells.length > 0) ? 1150 : 480;
      ui.victoryModalTimer = setTimeout(() => {
        ui.victoryModalTimer = null;
        if (game && isGameEnded()) showVictoryModal();
      }, winDelay);
      return;
    }

    const nextPlayer = game.players[game.currentPlayerIndex];
    // Correctly triggers privacy curtain even across Human 1 -> Bot -> Human 2
    const shouldShowCurtain =
      game.privacyCurtain &&
      humanCount() >= 2 &&
      !nextPlayer.isBot &&
      ui.lastHumanPlayerIndex !== null &&
      ui.lastHumanPlayerIndex !== game.currentPlayerIndex;

    ui.privacyActive = shouldShowCurtain;
    resetTurnTimerForCurrentPlayer();
    renderTurnState();
    startTimerLoop();
    maybeTriggerBotTurn();
  }

  function maybeTriggerBotTurn() {
    if (ui.onlineMode) return;
    if (!game || isGameEnded() || ui.botTimer !== null) return;
    if (ui.activeModal && !ui.activeModal.classList.contains('hidden')) return;
    const player = game.players[game.currentPlayerIndex];
    if (!player.isBot) return;

    if (ui.spectatorPaused) {
      ui.isBotThinking = false;
      renderTopbar();
      renderEvalStatus(null, 0);
      return;
    }

    ui.isBotThinking = true;
    renderTopbar();
    renderHand();
    renderEvalStatus(null, 0);

    const delayMs = isSpectatorMode() ? 1050 : 780;

    ui.botTimer = setTimeout(() => {
      ui.botTimer = null;
      if (!game || isGameEnded() || ui.spectatorPaused) return;
      if (ui.activeModal && !ui.activeModal.classList.contains('hidden')) {
        ui.isBotThinking = false;
        return;
      }
      const prevIdx = game.currentPlayerIndex;
      const move = Bot.chooseMove(game, player.botDifficulty);
      let res = null;
      if (move.type === 'claim') {
        res = E.applyClaimMove(game, move.r, move.c, move.tokens);
        if (res.ok) playMoveSfx(res);
      } else if (move.type === 'dead_redraw') {
        res = E.applyFreeDeadHandRedraw(game);
        if (res.ok) {
          playSfx('swap');
          if (res.nextStatus) {
            ui.deadStatusCache = res.nextStatus;
            ui.deadStatusCacheKey = game.turnNumber + ':' + game.currentPlayerIndex + ':' + (game.freeRedrawsThisTurn || 0) + ':' + (game.usedFastSwapThisTurn ? 1 : 0);
          } else {
            ui.deadStatusCacheKey = null;
          }
          ui.isBotThinking = false;
          renderTurnState();
          maybeTriggerBotTurn();
          return;
        }
      } else if (move.type === 'fast_swap') {
        res = E.applyFastSwapMove(game, move.cardIds);
        if (res.ok) {
          playSfx('swap');
          if (res.nextStatus) {
            ui.deadStatusCache = res.nextStatus;
            ui.deadStatusCacheKey = game.turnNumber + ':' + game.currentPlayerIndex + ':' + (game.freeRedrawsThisTurn || 0) + ':' + (game.usedFastSwapThisTurn ? 1 : 0);
          } else {
            ui.deadStatusCacheKey = null;
          }
          ui.isBotThinking = false;
          renderTurnState();
          maybeTriggerBotTurn();
          return;
        }
      } else {
        res = E.applySwapMove(game, move.cardIds);
        if (res.ok) playSfx('swap');
      }

      if (!res || !res.ok) {
        const fallbackId = player.handNums[0] ? player.handNums[0].id : (player.handOps[0] ? player.handOps[0].id : null);
        if (fallbackId) {
          const fb = E.applySwapMove(game, [fallbackId]);
          if (fb.ok) playSfx('swap');
          else {
            ui.isBotThinking = false;
            return;
          }
        } else {
          ui.isBotThinking = false;
          return;
        }
      }
      ui.isBotThinking = false;
      afterTurnAdvanced(prevIdx);
    }, delayMs);
  }

  function playMoveSfx(res) {
    playSfxPayload(E.resolveMoveSfx(res));
  }

  // ==================== INTERACTIONS ====================
  function insertTokenAtCaret(tok) {
    ui.lastInsertedIdx = ui.caretIndex;
    ui.tokens.splice(ui.caretIndex, 0, tok);
    ui.caretIndex++;
    renderDraft();
  }

  function handleCardClick(card) {
    if (!canHumanAct()) return;

    if (ui.swapMode) {
      if (ui.swapSelectedIds.has(card.id)) ui.swapSelectedIds.delete(card.id);
      else ui.swapSelectedIds.add(card.id);
      playSfx('cardTap');
      renderHand();
      return;
    }

    playSfx('cardTap');
    insertTokenAtCaret({
      type: card.type,
      value: card.value,
      cardId: card.id
    });
  }

  function handleCellClick(r, c) {
    if (!canHumanBuild()) return;

    const evalRes = E.evaluateExpression(ui.tokens);
    const info = E.getCellClaimInfo(game, r, c, evalRes);

    if (info.allowed) {
      getActiveSession().submitClaim(r, c, ui.tokens, evalRes);
      return;
    }

    // Non-eligible matching cell: shake + error cue; otherwise toggle pinned target + show twin
    const isLockedMatch = Boolean(evalRes && evalRes.valid && game.board[r][c].value === evalRes.value);
    if (isLockedMatch) {
      const btn = ui.boardCells[r] && ui.boardCells[r][c];
      if (btn) {
        btn.classList.remove('tile-locked-shake');
        void btn.offsetWidth;
        btn.classList.add('tile-locked-shake');
      }
      playSfx('error');
    } else {
      playSfx('cardTap');
    }
    if (ui.pinnedTarget && ui.pinnedTarget.r === r && ui.pinnedTarget.c === c) {
      ui.pinnedTarget = null;
    } else {
      ui.pinnedTarget = { r, c, value: game.board[r][c].value };
    }
    renderDraft();
  }

  function handleKeyboardInput(e) {
    // Modal focus trap & Escape handling (works on both Setup and Game screens)
    if (ui.activeModal && !ui.activeModal.classList.contains('hidden')) {
      if (e.key === 'Tab') {
        const focusables = getFocusableElements(ui.activeModal);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !ui.activeModal.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (active === last || !ui.activeModal.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (e.key === 'Escape') {
        if (ui.activeModal === $('rules-modal')) closeRulesModal();
        else if (ui.activeModal === $('discard-modal')) closeDiscardModal();
        else if (ui.activeModal === $('settings-modal')) closeSettingsModal();
        else if (ui.activeModal === $('victory-modal')) closeVictoryModal(true);
        else if (ui.activeModal === $('confirm-modal')) closeConfirmModal(false);
        else if (ui.activeModal === $('tutorial-modal')) closeTutorial();
      }
      return;
    }

    if (!game || $('game-screen').classList.contains('hidden')) return;

    // Never hijack browser shortcuts like Ctrl+1..9, Ctrl+x, Ctrl++, Alt+ArrowLeft
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (!canHumanAct()) return;
    const player = game.players[game.currentPlayerIndex];

    if (e.key === 'Escape') {
      clearPendingTen();
      if (ui.swapMode) { ui.swapMode = false; ui.swapSelectedIds.clear(); renderTurnState(); }
      else if (ui.tokens.length > 0) { ui.tokens = []; ui.caretIndex = 0; ui.lastErrorCode = null; playSfx('deleteTap'); renderDraft(); }
      else if (ui.pinnedTarget) { ui.pinnedTarget = null; renderDraft(); }
      return;
    }

    if (ui.swapMode) return;

    if (e.key === 'Backspace') {
      clearPendingTen();
      if (ui.caretIndex > 0) {
        e.preventDefault();
        ui.tokens.splice(ui.caretIndex - 1, 1);
        ui.caretIndex--;
        ui.lastErrorCode = null;
        playSfx('deleteTap');
        renderDraft();
      }
      return;
    }
    if (e.key === 'ArrowLeft') {
      clearPendingTen();
      if (ui.caretIndex > 0) { e.preventDefault(); ui.caretIndex--; renderExpressionBuilder(E.evaluateExpression(ui.tokens)); }
      return;
    }
    if (e.key === 'ArrowRight') {
      clearPendingTen();
      if (ui.caretIndex < ui.tokens.length) { e.preventDefault(); ui.caretIndex++; renderExpressionBuilder(E.evaluateExpression(ui.tokens)); }
      return;
    }

    // Parentheses
    if (e.key === '(') {
      clearPendingTen();
      e.preventDefault();
      const ps = getParenState();
      const usedParenSlots = Math.max(ps.totalLparens, ps.totalRparens);
      if (usedParenSlots < player.parensLeft) {
        playSfx('parenTap');
        insertTokenAtCaret({ type: 'lparen' });
      }
      return;
    }
    if (e.key === ')') {
      clearPendingTen();
      e.preventDefault();
      const ps = getParenState();
      if (ps.openGlobal > 0 && ps.openBeforeCaret > 0) {
        playSfx('parenTap');
        insertTokenAtCaret({ type: 'rparen' });
      }
      return;
    }

    // Operators
    const opMap = { '+': '+', '-': '-', '*': '*', 'x': '*', 'X': '*', '/': '/' };
    if (opMap[e.key]) {
      clearPendingTen();
      const targetOp = opMap[e.key];
      const usedIds = getUsedCardIds();
      const card = player.handOps.find(c => c.value === targetOp && !usedIds.has(c.id));
      if (card) {
        e.preventDefault();
        playSfx('cardTap');
        insertTokenAtCaret({ type: 'op', value: card.value, cardId: card.id });
      }
      return;
    }

    // Digits 0-9 (supports typing 10 with or without a 1 card in hand, via "10" or "0")
    if (/^[0-9]$/.test(e.key)) {
      const usedIds = getUsedCardIds();
      const digit = Number(e.key);
      if (digit === 0) {
        const tenCard = player.handNums.find(c => c.value === 10 && !usedIds.has(c.id));
        if (tenCard) {
          e.preventDefault();
          const hadPending = ui.pendingTenPrefix;
          clearPendingTen();
          playSfx('cardTap');
          if (!hadPending && ui.caretIndex > 0 && ui.tokens[ui.caretIndex - 1].type === 'num' && ui.tokens[ui.caretIndex - 1].value === 1) {
            ui.tokens[ui.caretIndex - 1] = { type: 'num', value: 10, cardId: tenCard.id };
            renderDraft();
          } else {
            insertTokenAtCaret({ type: 'num', value: 10, cardId: tenCard.id });
          }
        } else {
          clearPendingTen();
        }
        return;
      }
      if (digit === 1) {
        const oneCard = player.handNums.find(c => c.value === 1 && !usedIds.has(c.id));
        if (oneCard) {
          clearPendingTen();
          e.preventDefault();
          playSfx('cardTap');
          insertTokenAtCaret({ type: 'num', value: 1, cardId: oneCard.id });
        } else {
          const tenCard = player.handNums.find(c => c.value === 10 && !usedIds.has(c.id));
          if (tenCard) {
            e.preventDefault();
            clearPendingTen();
            ui.pendingTenPrefix = true;
            ui.pendingTenTimer = setTimeout(clearPendingTen, 1000);
          }
        }
        return;
      }
      clearPendingTen();
      const card = player.handNums.find(c => c.value === digit && !usedIds.has(c.id));
      if (card) {
        e.preventDefault();
        playSfx('cardTap');
        insertTokenAtCaret({ type: 'num', value: card.value, cardId: card.id });
      }
    }
  }

  function bindGameEvents() {
    // Delegated board interactions (board cells are built once per match)
    const boardGrid = $('board-grid');
    boardGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.board-cell');
      if (!btn) return;
      handleCellClick(Number(btn.dataset.r), Number(btn.dataset.c));
    });
    boardGrid.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const btn = e.target.closest('.board-cell');
      if (!btn) return;
      const r = Number(btn.dataset.r), c = Number(btn.dataset.c);
      if (!ui.hoveredCell || ui.hoveredCell.r !== r || ui.hoveredCell.c !== c) {
        ui.hoveredCell = { r, c };
        updateHoverHint();
      }
    });
    boardGrid.addEventListener('pointerleave', () => {
      if (ui.hoveredCell) {
        ui.hoveredCell = null;
        updateHoverHint();
      }
    });

    $('expr-display').addEventListener('click', () => {
      if (!canHumanBuild()) return;
      ui.caretIndex = ui.tokens.length;
      renderExpressionBuilder(E.evaluateExpression(ui.tokens));
    });

    $('btn-lparen').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!canHumanBuild()) return;
      const player = game.players[game.currentPlayerIndex];
      const ps = getParenState();
      const usedParenSlots = Math.max(ps.totalLparens, ps.totalRparens);
      if (usedParenSlots >= player.parensLeft) return;
      playSfx('parenTap');
      insertTokenAtCaret({ type: 'lparen' });
    });

    $('btn-rparen').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!canHumanBuild()) return;
      const ps = getParenState();
      if (ps.openGlobal <= 0 || ps.openBeforeCaret <= 0) return;
      playSfx('parenTap');
      insertTokenAtCaret({ type: 'rparen' });
    });

    $('btn-wrap-paren').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!canHumanBuild() || ui.tokens.length < 3) return;
      const player = game.players[game.currentPlayerIndex];
      const ps = getParenState();
      const usedParenSlots = Math.max(ps.totalLparens, ps.totalRparens);
      if (usedParenSlots >= player.parensLeft || ps.openGlobal !== 0 || ps.unmatchedRparens !== 0) return;
      ui.tokens.unshift({ type: 'lparen' });
      ui.tokens.push({ type: 'rparen' });
      ui.caretIndex = ui.tokens.length;
      playSfx('parenTap');
      renderDraft();
    });

    $('btn-backspace').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!canHumanBuild() || ui.caretIndex === 0) return;
      ui.tokens.splice(ui.caretIndex - 1, 1);
      ui.caretIndex--;
      ui.lastErrorCode = null;
      playSfx('deleteTap');
      renderDraft();
    });

    $('btn-clear').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!canHumanBuild() || ui.tokens.length === 0) return;
      ui.tokens = [];
      ui.caretIndex = 0;
      ui.lastErrorCode = null;
      playSfx('deleteTap');
      renderDraft();
    });

    $('pinned-target-clear').addEventListener('click', () => {
      ui.pinnedTarget = null;
      renderDraft();
    });

    $('btn-toggle-swap').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!canHumanAct()) return;
      ui.swapMode = true;
      ui.swapSelectedIds.clear();
      ui.tokens = [];
      ui.caretIndex = 0;
      renderTurnState();
    });

    $('btn-swap-cancel').addEventListener('click', () => {
      ui.swapMode = false;
      ui.swapSelectedIds.clear();
      renderTurnState();
    });

    $('btn-swap-all').addEventListener('click', () => {
      if (!canHumanAct() || !ui.swapMode) return;
      const player = game.players[game.currentPlayerIndex];
      const allCount = player.handNums.length + player.handOps.length;
      if (ui.swapSelectedIds.size === allCount) {
        ui.swapSelectedIds.clear();
      } else {
        player.handNums.forEach(c => ui.swapSelectedIds.add(c.id));
        player.handOps.forEach(c => ui.swapSelectedIds.add(c.id));
      }
      renderHand();
    });

    $('btn-swap-confirm').addEventListener('click', () => {
      if (!canHumanAct() || !ui.swapMode || ui.swapSelectedIds.size === 0) return;
      const ids = Array.from(ui.swapSelectedIds);
      if (canUseFastSwap()) getActiveSession().submitFastSwap(ids);
      else getActiveSession().submitSwap(ids);
    });

    $('reveal-hand-btn').addEventListener('click', () => {
      ui.privacyActive = false;
      ui.forceHandFlip = true;
      renderTurnState();
      startTimerLoop();
    });

    $('spectator-pause-btn').addEventListener('click', () => {
      if (!game || !isSpectatorMode() || isGameEnded()) return;
      ui.spectatorPaused = !ui.spectatorPaused;
      if (ui.spectatorPaused) {
        clearBotTimer();
        stopTimerLoop();
        renderTurnState();
      } else {
        renderTurnState();
        startTimerLoop();
        maybeTriggerBotTurn();
      }
    });

    $('btn-free-redraw').addEventListener('click', (e) => {
      blurIfPointerClick(e);
      if (!canHumanAct()) return;
      getActiveSession().submitFreeRedraw();
    });

    $('btn-toggle-log').addEventListener('click', () => {
      ui.logCollapsed = !ui.logCollapsed;
      renderLogCollapse();
      if (!ui.logCollapsed && ui.logDirty && game) renderLog();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (!ui.onlineMode) {
          stopTimerLoop();
        }
        releaseWakeLock();
        if (Sfx) Sfx.suspend();
      } else {
        document.title = BASE_DOC_TITLE;
        if (game && !isGameEnded()) requestWakeLock();
        if (!ui.onlineMode && shouldTimerTick()) {
          startTimerLoop();
        }
      }
    });

    window.addEventListener('beforeunload', (e) => {
      if (isActiveHumanMatch() && window.innerWidth > 760) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    document.addEventListener('keydown', handleKeyboardInput);
  }

  function initPWA() {
    if (location.protocol !== 'file:') {
      if (!document.querySelector('link[rel="manifest"]')) {
        const link = document.createElement('link');
        link.rel = 'manifest';
        link.href = 'manifest.json';
        document.head.appendChild(link);
      }
    }

    const isNativeCapacitor = Boolean(
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform()
    );
    const isSecureOrigin =
      location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';

    if ('serviceWorker' in navigator && isSecureOrigin && !isNativeCapacitor) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        const onSetup = $('game-screen') && $('game-screen').classList.contains('hidden');
        if (onSetup) {
          reloading = true;
          location.reload();
        }
      });
      navigator.serviceWorker.register('service-worker.js').catch(() => {});
    }
  }

  function canUseFastSwap() {
    if (!game || isGameEnded() || game.usedFastSwapThisTurn) return false;
    const p = game.players[game.currentPlayerIndex];
    return Boolean(p && (p.fastSwapsLeft || 0) > 0);
  }

  function handleBackNavigation() {
    if (ui.activeModal && !ui.activeModal.classList.contains('hidden')) {
      if (ui.activeModal === $('rules-modal')) closeRulesModal();
      else if (ui.activeModal === $('discard-modal')) closeDiscardModal();
      else if (ui.activeModal === $('settings-modal')) closeSettingsModal();
      else if (ui.activeModal === $('victory-modal')) closeVictoryModal(true);
      else if (ui.activeModal === $('confirm-modal')) closeConfirmModal(false);
      else if (ui.activeModal === $('tutorial-modal')) closeTutorial();
      return true;
    }
    if (game && !$('game-screen').classList.contains('hidden')) {
      returnToSetup(true);
      return true;
    }
    if (ui.onlineRoom && Online) {
      Online.leaveRoom();
      return true;
    }
    return false;
  }

  function initCapacitorBackHandler() {
    try {
      const capApp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
      if (!capApp || typeof capApp.addListener !== 'function') return;
      capApp.addListener('backButton', () => {
        if (handleBackNavigation()) return;
        if (typeof capApp.exitApp === 'function') {
          capApp.exitApp();
        }
      });
    } catch (e) {}
  }

  function initPwaBackHandler() {
    try {
      const isNativeCapacitor = Boolean(
        window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === 'function' &&
        window.Capacitor.isNativePlatform()
      );
      if (isNativeCapacitor) return;
      if (!window.history || typeof window.history.pushState !== 'function') return;

      let lastExitBackTs = 0;
      let exitToastTimer = null;
      let allowBrowserExit = false;
      let guardArmed = false;

      const currentUrl = () => location.pathname + location.search + location.hash;

      try {
        window.history.replaceState({ islemBackBase: 1 }, '', currentUrl());
      } catch (e) {}

      // Arm one user-activated history guard on any tap/key when unarmed.
      // Never push un-activated entries from setTimeout/popstate so Chromium's
      // Back-button History Manipulation Intervention never skips our guard.
      const armOnGesture = () => {
        if (allowBrowserExit || guardArmed) return;
        try {
          window.history.pushState({ islemBackGuard: 1 }, '', currentUrl());
          guardArmed = true;
        } catch (e) {}
      };
      window.addEventListener('pointerdown', armOnGesture, { capture: true });
      window.addEventListener('keydown', armOnGesture, { capture: true });

      window.addEventListener('popstate', () => {
        if (allowBrowserExit) return;
        guardArmed = false;
        if (handleBackNavigation()) {
          return;
        }
        const now = Date.now();
        const toast = $('app-exit-toast');
        if (now - lastExitBackTs < 2000) {
          if (exitToastTimer) {
            clearTimeout(exitToastTimer);
            exitToastTimer = null;
          }
          if (toast) toast.classList.add('hidden');
          allowBrowserExit = true;
          window.history.back();
        } else {
          lastExitBackTs = now;
          if (toast) {
            toast.classList.remove('hidden');
            if (exitToastTimer) clearTimeout(exitToastTimer);
            exitToastTimer = setTimeout(() => {
              toast.classList.add('hidden');
              exitToastTimer = null;
            }, 2000);
          }
        }
      });
    } catch (e) {}
  }


  // ==================== SESSION ADAPTER (Offline vs Online) ====================
  const OfflineSession = {
    submitClaim(r, c, tokens) {
      const prevIdx = game.currentPlayerIndex;
      const res = E.applyClaimMove(game, r, c, tokens);
      if (res.ok) {
        playSfxPayload(E.resolveMoveSfx(res));
        afterTurnAdvanced(prevIdx);
      }
      return res.ok;
    },
    submitSwap(cardIds) {
      const prevIdx = game.currentPlayerIndex;
      const res = E.applySwapMove(game, cardIds);
      if (res.ok) {
        playSfx('swap');
        afterTurnAdvanced(prevIdx);
      }
      return res.ok;
    },
    submitFastSwap(cardIds) {
      const res = E.applyFastSwapMove(game, cardIds);
      if (res.ok) {
        playSfx('swap');
        ui.tokens = [];
        ui.caretIndex = 0;
        ui.swapMode = false;
        ui.swapSelectedIds.clear();
        ui.lastErrorCode = null;
        if (game.turnTimeLimit > 0 && ui.turnRemainingMs < 10000) {
          ui.turnRemainingMs = 10000;
          ui.lastTickSecPlayed = null;
          ui.timerLastTickTs = performance.now();
          renderTimerPill();
        }
        if (res.nextStatus) {
          ui.deadStatusCache = res.nextStatus;
          ui.deadStatusCacheKey = game.turnNumber + ':' + game.currentPlayerIndex + ':' + (game.freeRedrawsThisTurn || 0) + ':' + (game.usedFastSwapThisTurn ? 1 : 0);
        } else {
          ui.deadStatusCacheKey = null;
        }
        renderTurnState();
      }
      return res.ok;
    },
    submitFreeRedraw() {
      const res = E.applyFreeDeadHandRedraw(game);
      if (res.ok) {
        playSfx('swap');
        ui.tokens = [];
        ui.caretIndex = 0;
        ui.swapMode = false;
        ui.swapSelectedIds.clear();
        ui.lastErrorCode = null;
        if (game.turnTimeLimit > 0 && ui.turnRemainingMs < 10000) {
          ui.turnRemainingMs = 10000;
          ui.lastTickSecPlayed = null;
          ui.timerLastTickTs = performance.now();
          renderTimerPill();
        }
        if (res.nextStatus) {
          ui.deadStatusCache = res.nextStatus;
          ui.deadStatusCacheKey = game.turnNumber + ':' + game.currentPlayerIndex + ':' + (game.freeRedrawsThisTurn || 0) + ':' + (game.usedFastSwapThisTurn ? 1 : 0);
        } else {
          ui.deadStatusCacheKey = null;
        }
        renderTurnState();
      }
      return res.ok;
    },
    submitRematch() {
      if (lastConfig) startGame(lastConfig);
    }
  };

  const OnlineSession = {
    submitClaim(r, c, tokens, evalRes) {
      if (Online && Online.sendClaim(r, c, tokens)) {
        setOnlinePendingMove(true);
        renderHand();
        renderEvalStatus(evalRes, 0);
        return true;
      }
      showOnlineError('Bağlantı yok — tekrar dene.');
      return false;
    },
    submitSwap(cardIds) {
      if (Online && Online.sendSwap(cardIds)) {
        setOnlinePendingMove(true);
        renderHand();
        return true;
      }
      showOnlineError('Bağlantı yok — tekrar dene.');
      return false;
    },
    submitFastSwap(cardIds) {
      if (Online && Online.sendFastSwap(cardIds)) {
        setOnlinePendingMove(true);
        renderHand();
        return true;
      }
      showOnlineError('Bağlantı yok — tekrar dene.');
      return false;
    },
    submitFreeRedraw() {
      if (Online && Online.sendFreeRedraw()) {
        setOnlinePendingMove(true);
        renderHand();
        return true;
      }
      showOnlineError('Bağlantı yok — yenileme isteği gönderilemedi.');
      return false;
    },
    submitRematch() {
      if (Online && ui.onlineRoom && ui.onlineRoom.isHost && !ui.onlineRoom.isPublic) {
        Online.sendRematch();
      } else {
        returnToSetup(false);
      }
    }
  };

  function getActiveSession() {
    return ui.onlineMode ? OnlineSession : OfflineSession;
  }

  function playSfxPayload(sfx) {
    if (Array.isArray(sfx)) sfx.forEach((s) => { if (s) playSfx(s); });
    else if (sfx) playSfx(sfx);
  }

  // Shared bridge for ui-render.js and ui-online.js (classic <script defer> modules)
  const App = window._MathGameApp = {
    E, Bot, Sfx, Tut, Online, $, setup, ui, onlineCfg, uiPrefs,
    DIFF_LABELS, CB_SHAPES, BASE_DOC_TITLE, UI_ICONS,
    getGame: () => game,
    setGame: (g) => { game = g; },
    isGameEnded, isSpectatorMode, getNumDrawCount, getOpDrawCount,
    getLocalHandPlayer, getCachedDeadStatus, getUsedCardIds, getParenState,
    getUiPhase, canHumanAct, canHumanBuild, escapeHtml, safeHexColor,
    getPlayerShape, displayPlayerName, displayNameByIndex, renderSealBadges, renderInlineShield,
    openModal, closeModal, returnToSetup, blurIfPointerClick, handleCardClick,
    playSfx, playSfxPayload,
    clearBotTimer, stopTimerLoop, startTimerLoop, scheduleNextTimerTick,
    shouldTimerTick, clearVictoryTimer, clearFanfareTimer, clearPendingTen,
    clearOnlinePendingMove, setOnlinePendingMove, clearOnlineErrorTimer,
    renderTimerPill, renderLogCollapse,
    requestWakeLock, releaseWakeLock, getActiveSession
  };

  // Thin delegators into ui-render.js / ui-online.js
  const renderDiscardModal = () => App.renderDiscardModal();
  const renderDraft = () => App.renderDraft();
  const renderTurnState = () => App.renderTurnState();
  const renderTopbar = () => App.renderTopbar();
  const renderScoreboard = () => App.renderScoreboard();
  const stopDisconnectCountdownLoop = () => App.stopDisconnectCountdownLoop();
  const initBoardDOM = () => App.initBoardDOM();
  const updateHoverHint = (ev) => App.updateHoverHint(ev);
  const renderExpressionBuilder = (ev, cnt) => App.renderExpressionBuilder(ev, cnt);
  const renderEvalStatus = (ev, cnt) => App.renderEvalStatus(ev, cnt);
  const renderHand = () => App.renderHand();
  const renderLog = () => App.renderLog();
  const showVictoryModal = () => App.showVictoryModal();
  const showOnlineError = (msg, opts) => App.showOnlineError(msg, opts);
  const renderOnlineLobby = (room) => App.renderOnlineLobby(room);
  const switchSetupTab = (mode) => App.switchSetupTab(mode);
  const bindOnlineEvents = () => App.bindOnlineEvents();

  // ==================== INIT ====================
  function init() {
    loadUiPrefs();
    applyUiPrefs();
    renderPlayerRows();
    updateBoardSizeButtons();
    updateTeamControlsVisibility();
    updatePrivacyToggleVisibility();
    syncSoundButton();
    syncSettingsControls();
    syncTutorialNudge();
    bindSetupEvents();
    bindGameEvents();
    bindOnlineEvents();
    initPWA();
    initCapacitorBackHandler();

    // Auto-switch to Online tab and join when opening an invite link (?room=XXXXXX)
    try {
      const params = new URLSearchParams(location.search);
      const roomCode = (params.get('room') || '').trim().toUpperCase();
      if (/^[A-Z0-9]{6}$/.test(roomCode) && Online) {
        switchSetupTab('online');
        $('online-join-code-input').value = roomCode;
        Online.joinRoom(roomCode);
        if (window.history && typeof window.history.replaceState === 'function') {
          params.delete('room');
          const qs = params.toString();
          const cleanUrl = location.pathname + (qs ? '?' + qs : '') + (location.hash || '');
          window.history.replaceState(null, '', cleanUrl);
        }
      }
    } catch (e) {}

    initPwaBackHandler();
  }

  App.init = init;
})();
