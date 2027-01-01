(function (global) {
  'use strict';

  const STORAGE_KEY = 'islem_dortlu_online_v1';
  const SESSION_TOKEN_KEY = 'islem_dortlu_session_token_v1';
  const TOKEN_RE = /^[a-f0-9]{32}\.[a-f0-9]{16}$/;
  const PENDING_INTENT_TTL_MS = 8000;
  const PONG_TIMEOUT_MS = 3000;

  const E = global.MathGameEngine || null;
  const QUICK_EMOTES = (E && Array.isArray(E.QUICK_EMOTES)) ? E.QUICK_EMOTES : [
    { id: 'nice', emoji: '👏', label: 'İyi hamle!' },
    { id: 'wow', emoji: '😲', label: 'Vay be!' },
    { id: 'thinking', emoji: '🤔', label: 'Düşünüyorum…' },
    { id: 'shield', emoji: '🛡️', label: 'Sağlam savunma!' },
    { id: 'oops', emoji: '😅', label: 'Eyvah!' },
    { id: 'hurry', emoji: '⏱️', label: 'Hadi!' },
    { id: 'thanks', emoji: '🙏', label: 'Teşekkürler!' },
    { id: 'gg', emoji: '🎉', label: 'Tebrikler!' }
  ];

  let profile = { playerToken: null, name: 'Oyuncu', emotesMuted: false };
  let ws = null;
  let status = 'offline'; // 'offline' | 'connecting' | 'online'
  let manualDisconnect = false;
  let hasEverConnected = false;
  let reconnectTimer = null;
  let reconnectDelayMs = 1000;
  let pongTimer = null;
  let pendingIntent = null; // { msg, expiresAt }
  let listeners = {};

  function isNativeCapacitor() {
    try {
      return Boolean(
        global.Capacitor &&
        typeof global.Capacitor.isNativePlatform === 'function' &&
        global.Capacitor.isNativePlatform()
      );
    } catch (e) {
      return false;
    }
  }

  function useSessionStorageForDev() {
    try {
      if (!global.location) return false;
      const host = global.location.hostname;
      if (host !== 'localhost' && host !== '127.0.0.1') return false;
      const params = new URLSearchParams(global.location.search || '');
      return params.get('dev_tab') === '1';
    } catch (e) {
      return false;
    }
  }

  const DEV_TAB_MODE = useSessionStorageForDev();

  function loadProfile() {
    const devTab = DEV_TAB_MODE;
    try {
      const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (!devTab && typeof parsed.playerToken === 'string' && TOKEN_RE.test(parsed.playerToken)) {
            profile.playerToken = parsed.playerToken;
          }
          if (typeof parsed.name === 'string' && parsed.name.trim()) {
            profile.name = parsed.name.trim().slice(0, 18);
          }
          if (typeof parsed.emotesMuted === 'boolean') {
            profile.emotesMuted = parsed.emotesMuted;
          }
        }
      }
    } catch (e) {}
    if (devTab) {
      try {
        const tok = global.sessionStorage && global.sessionStorage.getItem(SESSION_TOKEN_KEY);
        if (typeof tok === 'string' && TOKEN_RE.test(tok)) {
          profile.playerToken = tok;
        }
      } catch (e) {}
    }
  }

  function saveProfile() {
    const devTab = DEV_TAB_MODE;
    if (devTab) {
      if (profile.playerToken) {
        try {
          if (global.sessionStorage) {
            global.sessionStorage.setItem(SESSION_TOKEN_KEY, profile.playerToken);
          }
        } catch (e) {}
      }
      return;
    }
    try {
      if (global.localStorage) {
        const payload = {
          name: profile.name,
          emotesMuted: profile.emotesMuted
        };
        if (profile.playerToken) payload.playerToken = profile.playerToken;
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      }
    } catch (e) {}
  }

  function resolveWsUrl() {
    try {
      if (typeof global.ISLEM_DORTLU_WS_URL === 'string' && /^wss?:\/\//i.test(global.ISLEM_DORTLU_WS_URL.trim())) {
        return global.ISLEM_DORTLU_WS_URL.trim();
      }
      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const meta = document.querySelector('meta[name="ws-url"]');
        const content = meta && meta.getAttribute('content');
        if (typeof content === 'string' && /^wss?:\/\//i.test(content.trim())) {
          return content.trim();
        }
      }
    } catch (e) {}

    if (isNativeCapacitor()) {
      return null;
    }

    try {
      if (global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:')) {
        const proto = global.location.protocol === 'https:' ? 'wss:' : 'ws:';
        return proto + '//' + global.location.host;
      }
    } catch (e) {}
    return 'ws://127.0.0.1:8765';
  }

  function emit(event, data) {
    const fn = listeners[event];
    if (typeof fn === 'function') fn(data);
  }

  function setStatus(next) {
    if (status === next) return;
    status = next;
    emit('onStatus', next);
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function clearPongTimer() {
    if (pongTimer) {
      clearTimeout(pongTimer);
      pongTimer = null;
    }
  }

  function clearPendingIntent() {
    pendingIntent = null;
  }

  function setPendingIntent(msg) {
    pendingIntent = { msg, expiresAt: Date.now() + PENDING_INTENT_TTL_MS };
  }

  function sendRaw(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(obj));
        return true;
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  function flushPendingIntent() {
    if (!pendingIntent) return;
    const intent = pendingIntent;
    pendingIntent = null;
    if (Date.now() > intent.expiresAt) return;
    sendRaw(intent.msg);
  }

  function isHiddenOrOffline() {
    try {
      if (typeof document !== 'undefined' && document.hidden) return true;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    } catch (e) {}
    return false;
  }

  function probeConnection() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    clearPongTimer();
    try {
      ws.send(JSON.stringify({ type: 'ping' }));
    } catch (e) {
      try { ws.close(); } catch (_) {}
      return;
    }
    pongTimer = setTimeout(() => {
      pongTimer = null;
      if (ws) {
        reconnectDelayMs = 1000;
        try { ws.close(); } catch (e) {}
      }
    }, PONG_TIMEOUT_MS);
  }

  function connect(nameOpt) {
    if (typeof nameOpt === 'string' && nameOpt.trim()) {
      profile.name = nameOpt.trim().slice(0, 18);
      saveProfile();
    }
    manualDisconnect = false;
    hasEverConnected = true;
    clearReconnectTimer();
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = resolveWsUrl();
    if (!url) {
      setStatus('offline');
      emit('onError', {
        code: 'server_not_configured',
        message: 'Canlı sunucu adresi henüz yapılandırılmadı.'
      });
      return;
    }

    setStatus('connecting');
    try {
      ws = new WebSocket(url);
    } catch (e) {
      setStatus('offline');
      scheduleReconnect();
      return;
    }

    ws.addEventListener('open', () => {
      reconnectDelayMs = 1000;
      clearPongTimer();
      sendRaw({
        type: 'auth',
        playerToken: profile.playerToken,
        name: profile.name
      });
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'pong') {
        clearPongTimer();
        return;
      }
      if (msg.type === 'auth_ok') {
        profile.playerToken = msg.playerToken;
        profile.name = msg.name;
        saveProfile();
        setStatus('online');
        emit('onAuth', { name: msg.name, penalty: msg.penalty });
        flushPendingIntent();
        return;
      }
      if (msg.type === 'name_ok') {
        profile.name = msg.name;
        saveProfile();
        return;
      }
      if (msg.type === 'penalty_update') {
        emit('onPenalty', msg.penalty);
        return;
      }
      if (msg.type === 'lobby_update') {
        emit('onLobbyUpdate', msg.room);
        return;
      }
      if (msg.type === 'game_state') {
        emit('onGameState', msg);
        return;
      }
      if (msg.type === 'move_delta') {
        emit('onMoveDelta', msg);
        return;
      }
      if (msg.type === 'presence_update') {
        emit('onPresenceUpdate', msg);
        return;
      }
      if (msg.type === 'timer_sync') {
        emit('onTimerSync', msg.timer);
        return;
      }
      if (msg.type === 'emote') {
        emit('onEmote', msg);
        return;
      }
      if (msg.type === 'left_room') {
        clearPendingIntent();
        emit('onLeftRoom', null);
        return;
      }
      if (msg.type === 'error') {
        emit('onError', msg);
      }
    });

    ws.addEventListener('close', (ev) => {
      clearPongTimer();
      ws = null;
      setStatus('offline');
      if (ev && ev.code === 4000) {
        manualDisconnect = true;
        clearPendingIntent();
        emit('onError', { code: 'session_replaced', message: 'Oturum başka bir sekmede veya cihazda devralındı.' });
        return;
      }
      if (!manualDisconnect) scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // Close event handles reconnect
    });
  }

  function scheduleReconnect() {
    if (manualDisconnect || reconnectTimer || isHiddenOrOffline()) return;
    const base = reconnectDelayMs;
    reconnectDelayMs = Math.min(8000, reconnectDelayMs * 2);
    const jitter = 0.75 + Math.random() * 0.5;
    const delay = Math.round(base * jitter);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!manualDisconnect && !isHiddenOrOffline()) connect();
    }, delay);
  }

  function disconnect() {
    manualDisconnect = true;
    clearPendingIntent();
    clearReconnectTimer();
    clearPongTimer();
    if (ws) {
      try { ws.close(); } catch (e) {}
      ws = null;
    }
    setStatus('offline');
  }

  function handleWake() {
    if (manualDisconnect || !hasEverConnected) return;
    if (typeof document !== 'undefined' && document.hidden) {
      clearReconnectTimer();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (ws && ws.readyState === WebSocket.OPEN) {
      probeConnection();
    } else if (!ws) {
      reconnectDelayMs = 1000;
      connect();
    }
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearReconnectTimer();
      else handleWake();
    });
  }
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('pageshow', handleWake);
    global.addEventListener('online', handleWake);
    global.addEventListener('offline', () => {
      clearReconnectTimer();
      clearPongTimer();
    });
  }

  loadProfile();

  function sendOrQueueLobbyIntent(msg) {
    if (status === 'online' && ws && ws.readyState === WebSocket.OPEN) {
      return sendRaw(msg);
    }
    setPendingIntent(msg);
    connect();
    return false;
  }

  const OnlineApi = {
    setListeners: (cbs) => { listeners = cbs || {}; },
    getStatus: () => status,
    getProfile: () => ({ name: profile.name, emotesMuted: profile.emotesMuted }),
    getQuickEmotes: () => QUICK_EMOTES.slice(),
    getEmoteById: (id) => QUICK_EMOTES.find((e) => e.id === id) || null,
    isEmotesMuted: () => profile.emotesMuted,
    setEmotesMuted: (muted) => {
      profile.emotesMuted = Boolean(muted);
      saveProfile();
      return profile.emotesMuted;
    },
    connect,
    disconnect,
    setName: (name) => {
      const cleaned = (E && typeof E.sanitizePlayerName === 'function')
        ? E.sanitizePlayerName(name, '')
        : (typeof name === 'string' ? name.trim().slice(0, 18) : '');
      if (!cleaned) return;
      profile.name = cleaned;
      saveProfile();
      if (status === 'online') sendRaw({ type: 'set_name', name: cleaned });
    },
    createRoom: (config) => sendOrQueueLobbyIntent({ type: 'create_room', config }),
    joinRoom: (code) => sendOrQueueLobbyIntent({ type: 'join_room', code: String(code || '').trim().toUpperCase() }),
    updateRoomConfig: (config) => sendRaw({ type: 'update_room_config', config }),
    addBot: (difficulty) => sendRaw({ type: 'add_bot', difficulty }),
    removeBot: (seatIndex) => sendRaw({ type: 'remove_bot', seatIndex }),
    setBotDifficulty: (seatIndex, difficulty) => sendRaw({ type: 'set_bot_difficulty', seatIndex, difficulty }),
    startMatch: () => sendRaw({ type: 'start_match' }),
    joinQuickMatch: (presetId) => sendOrQueueLobbyIntent({ type: 'join_quick_match', presetId }),
    fillBotsAndStart: () => sendRaw({ type: 'fill_bots_and_start' }),
    leaveRoom: () => {
      clearPendingIntent();
      return sendRaw({ type: 'leave_room' });
    },
    sendClaim: (r, c, tokens) => sendRaw({ type: 'claim_move', r, c, tokens }),
    sendSwap: (cardIds) => sendRaw({ type: 'swap_move', cardIds }),
    sendFastSwap: (cardIds) => sendRaw({ type: 'fast_swap', cardIds }),
    sendFreeRedraw: () => sendRaw({ type: 'free_redraw' }),
    sendRematch: () => sendRaw({ type: 'rematch' }),
    sendEmote: (emoteId) => sendRaw({ type: 'emote', emoteId })
  };

  global.MathGameOnline = OnlineApi;
})(typeof globalThis !== 'undefined' ? globalThis : window);
