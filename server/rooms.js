'use strict';

const crypto = require('crypto');
const { WebSocket } = require('ws');

const E = require('../engine.js');
const Bot = require('../bot.js');

const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const EMOTE_COOLDOWN_MS = 2500;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PENALTY_RECORDS = 50000;
const MAX_FAILED_JOINS_PER_MIN = 10;
const MAX_ROOM_AGE_MS = 6 * 60 * 60 * 1000;

const QUICK_MATCH_PRESETS = Object.assign(Object.create(null), {
  '1v1_8x8': {
    id: '1v1_8x8',
    size: 8,
    maxPlayers: 2,
    teamMode: false,
    turnTimeLimit: 45,
    reconnectBotDifficulty: 'medium',
    isPublic: true
  },
  '4p_10x10': {
    id: '4p_10x10',
    size: 10,
    maxPlayers: 4,
    teamMode: false,
    turnTimeLimit: 60,
    reconnectBotDifficulty: 'medium',
    isPublic: true
  }
});

const PROFANITY_RE = /(?:amk|aq\b|amina|amcik|siktir|sikim|sikerim|orospu|piç|pic\b|yarrak|yarak|göt|got\b|ibne|pezevenk|kahpe|kaltak|gerizekali|salak|aptal|fuck|shit|bitch|asshole|cunt|nigger|retard)/i;

function cryptoRng() {
  return crypto.randomInt(0, 0x100000000) / 0x100000000;
}

function normalizeForFilter(s) {
  return String(s || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[0]/g, 'o')
    .replace(/[1!]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/[7]/g, 't')
    .replace(/[ıİ]/g, 'i')
    .replace(/[şŞ]/g, 's')
    .replace(/[ğĞ]/g, 'g')
    .replace(/[üÜ]/g, 'u')
    .replace(/[öÖ]/g, 'o')
    .replace(/[çÇ]/g, 'c')
    .replace(/[\s._\-*]+/g, '');
}

function isProfaneName(name) {
  if (!name) return false;
  if (PROFANITY_RE.test(String(name).toLocaleLowerCase('tr-TR'))) return true;
  return PROFANITY_RE.test(normalizeForFilter(name));
}

function sanitizeName(raw, fallback) {
  const cleaned = E.sanitizePlayerName(raw, '');
  if (!cleaned || isProfaneName(cleaned)) return fallback;
  return cleaned;
}

function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function isValidDifficulty(d) {
  return E.BOT_DIFFICULTIES.indexOf(d) !== -1;
}

function isValidTimer(t) {
  return typeof t === 'number' && Number.isInteger(t) && E.TURN_TIME_OPTIONS.indexOf(t) !== -1;
}

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_CHARS[crypto.randomInt(0, ROOM_CODE_CHARS.length)];
  }
  return code;
}

function send(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch (e) {}
  }
}

function sendError(ws, code, message, extra) {
  send(ws, Object.assign({ type: 'error', code, message }, extra || {}));
}

function createRoomManager(config) {
  const RECONNECT_GRACE_MS = config.reconnectGraceMs;
  const BOT_DELAY_MS = config.botDelayMs;
  const ROOM_IDLE_CLEANUP_MS = config.roomIdleCleanupMs;
  const TOKEN_SECRET = config.tokenSecret;
  const MAX_ROOMS = config.maxRooms;
  const MAX_ROOMS_PER_IP = config.maxRoomsPerIp;
  const PUBLIC_FILL_BOTS_WAIT_MS = config.publicFillBotsWaitMs;
  const TRUST_PROXY = config.trustProxy;
  const ALLOWED_ORIGINS = config.allowedOrigins;

  const rooms = new Map();
  const tokenToRoom = new Map();
  const tokenToSocket = new Map();
  const penalties = new Map();
  const ipFailedJoins = new Map();

  function signTokenId(id) {
    return crypto.createHmac('sha256', TOKEN_SECRET).update(id).digest('hex').slice(0, 16);
  }

  function generateToken() {
    const id = crypto.randomBytes(16).toString('hex');
    return id + '.' + signTokenId(id);
  }

  function verifyToken(tok) {
    if (typeof tok !== 'string' || !/^[a-f0-9]{32}\.[a-f0-9]{16}$/.test(tok)) return false;
    const dot = tok.indexOf('.');
    const id = tok.slice(0, dot);
    const sig = tok.slice(dot + 1);
    const expected = signTokenId(id);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function getClientIp(req) {
    if (TRUST_PROXY && req && req.headers) {
      const direct = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'];
      if (typeof direct === 'string' && direct.trim()) {
        return direct.trim();
      }
      const xff = req.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.trim()) {
        return xff.split(',')[0].trim();
      }
    }
    return (req && req.socket && req.socket.remoteAddress) || 'unknown';
  }

  function isAllowedOrigin(origin, hostHeader) {
    if (ALLOWED_ORIGINS) {
      return Boolean(origin && ALLOWED_ORIGINS.has(origin));
    }
    if (!origin || origin === 'null') return true;
    if (origin === 'capacitor://localhost' || origin === 'https://localhost') return true;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
    if (hostHeader && (origin === 'http://' + hostHeader || origin === 'https://' + hostHeader)) return true;
    return false;
  }

  function nextBotName(room) {
    const used = new Set();
    for (let i = 0; i < room.seats.length; i++) used.add(room.seats[i].name);
    let n = 1;
    while (used.has('Bot ' + n)) n++;
    return 'Bot ' + n;
  }

  function hasLiveOrGraceHuman(room) {
    return room.seats.some((s) => !s.isBot && !s.departed && (s.connected || s.disconnectTimer !== null));
  }

  function countRoomsByIp(ip) {
    if (!ip) return 0;
    let cnt = 0;
    for (const r of rooms.values()) {
      if (r.creatorIp === ip) cnt++;
    }
    return cnt;
  }

  function canAcceptFailedJoin(ip) {
    const now = Date.now();
    const list = (ipFailedJoins.get(ip) || []).filter((ts) => now - ts < 60000);
    if (list.length >= MAX_FAILED_JOINS_PER_MIN) {
      ipFailedJoins.set(ip, list);
      return false;
    }
    return true;
  }

  function recordFailedJoin(ip) {
    const now = Date.now();
    const list = (ipFailedJoins.get(ip) || []).filter((ts) => now - ts < 60000);
    list.push(now);
    ipFailedJoins.set(ip, list);
  }

  function getOrCreatePenaltyRecord(token) {
    const now = Date.now();
    let rec = penalties.get(token);
    if (!rec) {
      if (penalties.size >= MAX_PENALTY_RECORDS) {
        const oldestKey = penalties.keys().next().value;
        if (oldestKey !== undefined) penalties.delete(oldestKey);
      }
      rec = { tier: 0, banUntil: 0, lastOffenseTs: 0, cleanStreak: 0 };
      penalties.set(token, rec);
    } else if (rec.lastOffenseTs && now - rec.lastOffenseTs > DAY_MS && rec.banUntil <= now) {
      rec.tier = 0;
      rec.cleanStreak = 0;
    }
    return rec;
  }

  function getPenaltyInfo(token) {
    const rec = penalties.get(token);
    if (!rec) return { tier: 0, banned: false, remainingSec: 0, warningOnly: false };
    const now = Date.now();
    if (rec.lastOffenseTs && now - rec.lastOffenseTs > DAY_MS && rec.banUntil <= now) {
      penalties.delete(token);
      return { tier: 0, banned: false, remainingSec: 0, warningOnly: false };
    }
    const remainingSec = rec.banUntil > now ? Math.ceil((rec.banUntil - now) / 1000) : 0;
    return {
      tier: rec.tier,
      banned: remainingSec > 0,
      remainingSec,
      warningOnly: rec.tier === 1 && remainingSec === 0
    };
  }

  function recordPublicAbandon(token) {
    if (!token) return;
    const rec = getOrCreatePenaltyRecord(token);
    const now = Date.now();
    rec.tier += 1;
    rec.lastOffenseTs = now;
    rec.cleanStreak = 0;
    if (rec.tier === 2) rec.banUntil = now + 5 * 60 * 1000;
    else if (rec.tier === 3) rec.banUntil = now + 30 * 60 * 1000;
    else if (rec.tier >= 4) rec.banUntil = now + 2 * 60 * 60 * 1000;

    const sock = tokenToSocket.get(token);
    if (sock) send(sock, { type: 'penalty_update', penalty: getPenaltyInfo(token) });
  }

  function recordPublicCleanMatch(token) {
    if (!token) return;
    const rec = penalties.get(token);
    if (!rec) return;
    const now = Date.now();
    if (rec.lastOffenseTs && now - rec.lastOffenseTs > DAY_MS && rec.banUntil <= now) {
      penalties.delete(token);
      return;
    }
    if (rec.tier <= 0) {
      penalties.delete(token);
      return;
    }
    rec.cleanStreak += 1;
    if (rec.cleanStreak >= 2) {
      rec.tier = Math.max(0, rec.tier - 1);
      rec.cleanStreak = 0;
    }
    if (rec.tier <= 0 && rec.banUntil <= now) penalties.delete(token);
    const sock = tokenToSocket.get(token);
    if (sock) send(sock, { type: 'penalty_update', penalty: getPenaltyInfo(token) });
  }

  function serializeRoom(room, viewerToken) {
    const viewerSeat = room.seats.find((s) => !s.isBot && s.playerToken === viewerToken);
    return {
      code: room.code,
      status: room.status,
      isPublic: room.isPublic,
      presetId: room.presetId || null,
      hostToken: room.hostToken === viewerToken ? 'me' : 'other',
      isHost: Boolean(room.hostToken === viewerToken),
      viewerSeatIndex: viewerSeat ? viewerSeat.index : -1,
      size: room.size,
      maxPlayers: room.maxPlayers,
      teamMode: room.teamMode,
      turnTimeLimit: room.turnTimeLimit,
      reconnectBotDifficulty: room.reconnectBotDifficulty,
      seats: room.seats.map((s) => ({
        index: s.index,
        isBot: s.isBot,
        botDifficulty: s.botDifficulty,
        name: s.name,
        connected: s.isBot ? true : Boolean(s.connected),
        botTakenOver: Boolean(s.botTakenOver),
        disconnectDeadlineTs: s.disconnectDeadlineTs || null,
        isMe: Boolean(!s.isBot && s.playerToken === viewerToken),
        isHost: Boolean(!s.isBot && s.playerToken === room.hostToken)
      }))
    };
  }

  function getTimerPayload(room) {
    if (!room.game) return null;
    const p = room.game.players[room.game.currentPlayerIndex];
    return {
      serverTs: Date.now(),
      turnTimeLimit: room.game.turnTimeLimit,
      turnRemainingMs: Math.max(0, Math.round(room.turnRemainingMs)),
      timeBankMs: p ? Math.max(0, Math.round(p.timeBankMs || 0)) : 0,
      currentPlayerIndex: room.game.currentPlayerIndex,
      isBot: Boolean(p && p.isBot)
    };
  }

  function broadcastLobby(room) {
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.isBot || !s.connected) continue;
      const sock = tokenToSocket.get(s.playerToken);
      if (sock) send(sock, { type: 'lobby_update', room: serializeRoom(room, s.playerToken) });
    }
  }

  function getRoomDeadHandStatus(room, precomputed) {
    if (!room.game || room.status !== 'playing' || E.isGameEnded(room.game)) return null;
    const g = room.game;
    const activeIdx = g.currentPlayerIndex;
    const activePlayer = g.players[activeIdx];
    const activeSeat = room.seats[activeIdx];
    if (!activePlayer || activePlayer.isBot || !activeSeat || !activeSeat.connected) return null;
    const key = g.turnNumber + ':' + activeIdx + ':' + (g.freeRedrawsThisTurn || 0);
    if (precomputed !== undefined) {
      room.deadHandCache = { key, value: precomputed };
      return precomputed;
    }
    if (room.deadHandCache && room.deadHandCache.key === key) return room.deadHandCache.value;
    const computed = E.getDeadHandStatus(g);
    room.deadHandCache = { key, value: computed };
    return computed;
  }

  function collectNewLogs(game, prevTopLog) {
    const out = [];
    for (let i = 0; i < game.moveLog.length; i++) {
      const entry = game.moveLog[i];
      if (entry === prevTopLog) break;
      out.push(Object.assign({}, entry));
    }
    return out;
  }

  function broadcastPresenceUpdate(room, seatIndex, extra) {
    const seat = room.seats[seatIndex];
    if (!seat) return;
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.isBot || !s.connected) continue;
      if (extra && extra.skipSeatIndex === s.index) continue;
      const sock = tokenToSocket.get(s.playerToken);
      if (!sock) continue;
      const payload = {
        type: 'presence_update',
        seatIndex,
        connected: seat.isBot ? true : Boolean(seat.connected),
        botTakenOver: Boolean(seat.botTakenOver),
        disconnectDeadlineTs: seat.disconnectDeadlineTs || null,
        isHost: Boolean(room.hostToken === s.playerToken)
      };
      if (extra && typeof extra.playerIsBot === 'boolean') payload.playerIsBot = extra.playerIsBot;
      send(sock, payload);
    }
  }

  function sendGameStateToSeat(room, seat, sfxHint, baseSnapshot, deadStatusForActive, timer) {
    const sock = tokenToSocket.get(seat.playerToken);
    if (!sock) return;
    const g = room.game;
    const activeIdx = g.currentPlayerIndex;
    const isEnded = room.status === 'ended';
    const playersForViewer = baseSnapshot.players.map((p, idx) => {
      if (idx === seat.index) return p;
      const stripped = Object.assign({}, p);
      delete stripped.handNums;
      delete stripped.handOps;
      return stripped;
    });
    send(sock, {
      type: 'game_state',
      viewerIndex: seat.index,
      room: serializeRoom(room, seat.playerToken),
      state: Object.assign({}, baseSnapshot, { players: playersForViewer }),
      deadHandStatus: (seat.index === activeIdx && !isEnded) ? deadStatusForActive : null,
      timer,
      sfx: sfxHint || null
    });
  }

  function broadcastGameState(room, sfxHint) {
    if (!room.game) return;
    const deadStatusForActive = getRoomDeadHandStatus(room);
    const timer = getTimerPayload(room);
    const baseSnapshot = E.serializeStateForPlayer(room.game, -1);
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.isBot || !s.connected) continue;
      sendGameStateToSeat(room, s, sfxHint, baseSnapshot, deadStatusForActive, timer);
    }
  }

  function broadcastMoveDelta(room, opts) {
    if (!room.game) return;
    const g = room.game;
    const activeIdx = g.currentPlayerIndex;
    const isEnded = room.status === 'ended';
    const deadStatusForActive = isEnded ? null : getRoomDeadHandStatus(room, opts.precomputedDeadStatus);
    const timer = getTimerPayload(room);
    const actor = Number.isInteger(opts.actorIndex) ? g.players[opts.actorIndex] : null;
    const actorHand = actor ? {
      handNums: actor.handNums.map((c) => ({ id: c.id, type: c.type, value: c.value })),
      handOps: actor.handOps.map((c) => ({ id: c.id, type: c.type, value: c.value }))
    } : null;

    const baseDelta = {
      type: 'move_delta',
      turnNumber: g.turnNumber,
      currentPlayerIndex: activeIdx,
      consecutiveSwaps: g.consecutiveSwaps,
      freeRedrawsThisTurn: g.freeRedrawsThisTurn,
      usedFastSwapThisTurn: Boolean(g.usedFastSwapThisTurn),
      lastMoveCell: g.lastMoveCell ? { r: g.lastMoveCell.r, c: g.lastMoveCell.c } : null,
      changedCell: opts.changedCell || null,
      numDrawCount: g.numDraw.length,
      opDrawCount: g.opDraw.length,
      numDiscardVals: g.numDiscard.map((c) => c.value),
      opDiscardVals: g.opDiscard.map((c) => c.value),
      players: g.players.map((p) => ({
        claimedCount: p.claimedCount,
        sealedCount: p.sealedCount,
        parensLeft: p.parensLeft,
        parensSpent: p.parensSpent,
        parensEarned: p.parensEarned,
        fastSwapsLeft: p.fastSwapsLeft,
        handNumCount: p.handNums.length,
        handOpCount: p.handOps.length,
        timeBankMs: p.timeBankMs,
        consecutiveTimeouts: p.consecutiveTimeouts,
        wasDisqualified: p.wasDisqualified,
        isBot: p.isBot
      })),
      teams: g.teams.map((t) => ({ claimedCount: t.claimedCount, sealedCount: t.sealedCount })),
      newLogEntries: opts.newLogEntries || [],
      endState: isEnded ? {
        winner: g.winner,
        winnerTeam: g.winnerTeam,
        winningCells: g.winningCells.map((c) => ({ r: c.r, c: c.c })),
        winPattern: g.winPattern,
        isDraw: g.isDraw,
        endedByStalemate: g.endedByStalemate,
        endedByFullBoard: g.endedByFullBoard,
        endedByForfeit: g.endedByForfeit
      } : null,
      timer,
      sfx: opts.sfx || null
    };

    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.isBot || !s.connected) continue;
      const sock = tokenToSocket.get(s.playerToken);
      if (!sock) continue;
      send(sock, Object.assign({}, baseDelta, {
        myHand: (s.index === opts.actorIndex) ? actorHand : null,
        deadHandStatus: (s.index === activeIdx && !isEnded) ? deadStatusForActive : null
      }));
    }
  }

  function broadcastTimerSync(room) {
    if (!room.game || room.status !== 'playing') return;
    const timer = getTimerPayload(room);
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.isBot || !s.connected) continue;
      const sock = tokenToSocket.get(s.playerToken);
      if (sock) send(sock, { type: 'timer_sync', timer });
    }
  }

  function broadcastEmote(room, payload) {
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.isBot || !s.connected) continue;
      const sock = tokenToSocket.get(s.playerToken);
      if (sock) send(sock, payload);
    }
  }

  function reindexSeats(room) {
    for (let i = 0; i < room.seats.length; i++) room.seats[i].index = i;
  }

  function makeSeat(overrides) {
    return Object.assign({
      index: 0,
      isBot: false,
      botDifficulty: 'medium',
      playerToken: null,
      name: 'Misafir',
      connected: true,
      departed: false,
      penalizedThisMatch: false,
      botTakenOver: false,
      disconnectDeadlineTs: null,
      disconnectTimer: null,
      lastEmoteTs: 0
    }, overrides);
  }

  function createRoom(hostToken, hostName, cfg, isPublic, presetId, creatorIp) {
    if (rooms.size >= MAX_ROOMS) return null;
    if (creatorIp && countRoomsByIp(creatorIp) >= MAX_ROOMS_PER_IP) return null;

    let code = generateRoomCode();
    while (rooms.has(code)) code = generateRoomCode();

    const maxPlayers = (cfg.maxPlayers === 3 || cfg.maxPlayers === 4) ? cfg.maxPlayers : 2;
    const size = cfg.size === 8 ? 8 : 10;
    const teamMode = maxPlayers === 4 && Boolean(cfg.teamMode);
    const turnTimeLimit = isValidTimer(cfg.turnTimeLimit) ? cfg.turnTimeLimit : 45;
    const reconnectBotDifficulty = isValidDifficulty(cfg.reconnectBotDifficulty) ? cfg.reconnectBotDifficulty : 'medium';
    const now = Date.now();

    const room = {
      code,
      status: 'lobby',
      isPublic: Boolean(isPublic),
      presetId: presetId || null,
      hostToken,
      creatorIp: creatorIp || null,
      createdAt: now,
      hadMultipleHumans: false,
      size,
      maxPlayers,
      teamMode,
      turnTimeLimit,
      reconnectBotDifficulty: isPublic ? 'medium' : reconnectBotDifficulty,
      seats: [makeSeat({ playerToken: hostToken, name: hostName })],
      game: null,
      deadHandCache: { key: '', value: null },
      turnRemainingMs: 0,
      lastTimerTickTs: 0,
      lastTimerBroadcastTs: 0,
      botTimer: null,
      lastActivityTs: now
    };

    rooms.set(code, room);
    tokenToRoom.set(hostToken, code);
    return room;
  }

  function clearBotTimer(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function clearRoomTimers(room) {
    clearBotTimer(room);
    for (let i = 0; i < room.seats.length; i++) {
      if (room.seats[i].disconnectTimer) {
        clearTimeout(room.seats[i].disconnectTimer);
        room.seats[i].disconnectTimer = null;
      }
    }
  }

  function destroyRoom(room) {
    clearRoomTimers(room);
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (!s.isBot && s.playerToken && tokenToRoom.get(s.playerToken) === room.code) {
        tokenToRoom.delete(s.playerToken);
      }
    }
    rooms.delete(room.code);
  }

  function transferHostIfNeeded(room) {
    const currentHost = room.seats.find((s) => !s.isBot && !s.departed && s.playerToken === room.hostToken);
    if (currentHost) return;
    const nextHuman = room.seats.find((s) => !s.isBot && !s.departed && s.connected)
      || room.seats.find((s) => !s.isBot && !s.departed);
    if (nextHuman) room.hostToken = nextHuman.playerToken;
  }

  function detachFromEndedRoom(room, token) {
    const seat = room.seats.find((s) => !s.isBot && s.playerToken === token);
    if (seat) {
      seat.connected = false;
      seat.departed = true;
      if (seat.disconnectTimer) {
        clearTimeout(seat.disconnectTimer);
        seat.disconnectTimer = null;
      }
      seat.disconnectDeadlineTs = null;
    }
    if (tokenToRoom.get(token) === room.code) tokenToRoom.delete(token);
    transferHostIfNeeded(room);
    if (!room.seats.some((s) => !s.isBot && !s.departed && s.connected)) destroyRoom(room);
  }

  function resetTurnTimer(room) {
    const now = Date.now();
    if (!room.game || !room.game.turnTimeLimit || room.game.turnTimeLimit <= 0) {
      room.turnRemainingMs = 0;
      room.lastTimerTickTs = now;
      return;
    }
    const active = room.game.players[room.game.currentPlayerIndex];
    room.turnRemainingMs = E.getEffectiveTurnLimitSec(room.game, active) * 1000;
    room.lastTimerTickTs = now;
    room.lastTimerBroadcastTs = now;
  }

  function finishMatch(room) {
    room.status = 'ended';
    clearBotTimer(room);
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.isBot) continue;
      if (s.disconnectTimer) {
        clearTimeout(s.disconnectTimer);
        s.disconnectTimer = null;
      }
      s.disconnectDeadlineTs = null;
      if (!s.connected && tokenToRoom.get(s.playerToken) === room.code) {
        tokenToRoom.delete(s.playerToken);
        s.departed = true;
      }
    }
    if (room.isPublic && room.hadMultipleHumans) {
      for (let i = 0; i < room.seats.length; i++) {
        const s = room.seats[i];
        const gp = room.game && room.game.players[s.index];
        if (!s.isBot && !s.botTakenOver && !s.departed && s.connected && !(gp && gp.wasDisqualified)) {
          recordPublicCleanMatch(s.playerToken);
        }
      }
    }
  }

  function tickTimedRooms() {
    const now = Date.now();
    for (const room of Array.from(rooms.values())) {
      if (!room.game || room.status !== 'playing' || !room.game.turnTimeLimit || room.game.turnTimeLimit <= 0 || E.isGameEnded(room.game)) {
        continue;
      }
      const dt = Math.min(2000, Math.max(0, now - (room.lastTimerTickTs || now)));
      room.lastTimerTickTs = now;

      const active = room.game.players[room.game.currentPlayerIndex];
      if (!active || active.isBot) continue;

      const nextClock = E.deductTurnClock(room.turnRemainingMs, active.timeBankMs, dt);
      room.turnRemainingMs = nextClock.turnRemainingMs;
      active.timeBankMs = nextClock.timeBankMs;

      if (nextClock.totalLeftMs <= 0) {
        const takeoverDiff = room.isPublic ? 'medium' : room.reconnectBotDifficulty;
        const res = E.applyTimeoutMove(room.game, takeoverDiff);
        if (res.ok) {
          room.lastActivityTs = now;
          const timedOutSeat = (Number.isInteger(res.timedOutPlayerIndex) && room.seats[res.timedOutPlayerIndex])
            ? room.seats[res.timedOutPlayerIndex]
            : null;
          if ((res.forfeit || res.botTakeover) && timedOutSeat) {
            if (res.botTakeover) timedOutSeat.botTakenOver = true;
            if (timedOutSeat.disconnectTimer) {
              clearTimeout(timedOutSeat.disconnectTimer);
              timedOutSeat.disconnectTimer = null;
            }
            timedOutSeat.disconnectDeadlineTs = null;
            if (room.isPublic && room.hadMultipleHumans && !timedOutSeat.isBot && !timedOutSeat.penalizedThisMatch) {
              timedOutSeat.penalizedThisMatch = true;
              recordPublicAbandon(timedOutSeat.playerToken);
            }
          }
          if (E.isGameEnded(room.game)) {
            finishMatch(room);
            broadcastGameState(room, 'timeout');
          } else {
            resetTurnTimer(room);
            broadcastGameState(room, 'timeout');
            maybeScheduleBotTurn(room);
          }
        }
        continue;
      }

      if (now - room.lastTimerBroadcastTs >= 5000) {
        room.lastTimerBroadcastTs = now;
        broadcastTimerSync(room);
      }
    }
  }

  function maybeScheduleBotTurn(room) {
    if (!room.game || room.status !== 'playing' || E.isGameEnded(room.game) || room.botTimer) return;
    const active = room.game.players[room.game.currentPlayerIndex];
    if (!active || !active.isBot) return;

    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (!room.game || room.status !== 'playing' || E.isGameEnded(room.game)) return;
      const p = room.game.players[room.game.currentPlayerIndex];
      if (!p || !p.isBot) return;

      const actorIndex = p.index;
      const prevTopLog = room.game.moveLog[0] || null;
      const move = Bot.chooseMove(room.game, p.botDifficulty);
      let res = null;
      let sfx = null;
      let changedCell = null;

      if (move.type === 'claim') {
        res = E.applyClaimMove(room.game, move.r, move.c, move.tokens);
        if (res.ok) {
          sfx = E.resolveMoveSfx(res);
          const cell = room.game.board[move.r][move.c];
          changedCell = { r: move.r, c: move.c, owner: cell.owner, ownerTeam: cell.ownerTeam, sealLevel: cell.sealLevel || 0 };
        }
      } else if (move.type === 'dead_redraw') {
        res = E.applyFreeDeadHandRedraw(room.game);
        if (res.ok) {
          room.lastActivityTs = Date.now();
          broadcastMoveDelta(room, { actorIndex, changedCell: null, newLogEntries: collectNewLogs(room.game, prevTopLog), sfx: 'swap' });
          maybeScheduleBotTurn(room);
          return;
        }
      } else if (move.type === 'fast_swap') {
        res = E.applyFastSwapMove(room.game, move.cardIds);
        if (res.ok) {
          room.lastActivityTs = Date.now();
          broadcastMoveDelta(room, {
            actorIndex,
            changedCell: null,
            newLogEntries: collectNewLogs(room.game, prevTopLog),
            sfx: 'swap',
            precomputedDeadStatus: res.nextStatus
          });
          maybeScheduleBotTurn(room);
          return;
        }
      } else {
        res = E.applySwapMove(room.game, move.cardIds);
        if (res.ok) sfx = 'swap';
      }

      if (!res || !res.ok) {
        const fallbackId = p.handNums[0] ? p.handNums[0].id : (p.handOps[0] ? p.handOps[0].id : null);
        if (!fallbackId) return;
        res = E.applySwapMove(room.game, [fallbackId]);
        if (!res.ok) return;
        sfx = 'swap';
      }

      room.lastActivityTs = Date.now();
      const newLogEntries = collectNewLogs(room.game, prevTopLog);
      if (E.isGameEnded(room.game)) {
        finishMatch(room);
        broadcastMoveDelta(room, { actorIndex, changedCell, newLogEntries, sfx });
      } else {
        resetTurnTimer(room);
        broadcastMoveDelta(room, { actorIndex, changedCell, newLogEntries, sfx });
        maybeScheduleBotTurn(room);
      }
    }, BOT_DELAY_MS);
  }

  function startRoomMatch(room) {
    clearBotTimer(room);
    const kept = [];
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s.disconnectTimer) {
        clearTimeout(s.disconnectTimer);
        s.disconnectTimer = null;
      }
      s.disconnectDeadlineTs = null;
      if (!s.isBot && (!s.connected || s.departed || tokenToRoom.get(s.playerToken) !== room.code)) {
        if (s.playerToken && tokenToRoom.get(s.playerToken) === room.code) tokenToRoom.delete(s.playerToken);
        continue;
      }
      s.botTakenOver = false;
      s.penalizedThisMatch = false;
      s.departed = false;
      kept.push(s);
    }
    room.seats = kept;
    reindexSeats(room);
    transferHostIfNeeded(room);

    if (room.seats.length < 2) return false;
    if (room.teamMode && room.seats.length !== 4) return false;

    const teamMode = room.seats.length === 4 && room.teamMode;
    room.teamMode = teamMode;
    room.hadMultipleHumans = room.seats.filter((s) => !s.isBot).length >= 2;
    room.status = 'playing';
    room.game = E.createGame({
      size: room.size,
      teamMode,
      privacyCurtain: false,
      turnTimeLimit: room.turnTimeLimit,
      players: room.seats.map((s) => ({ name: s.name, isBot: s.isBot, botDifficulty: s.botDifficulty }))
    }, cryptoRng);

    room.deadHandCache = { key: '', value: null };
    const now = Date.now();
    room.lastActivityTs = now;
    resetTurnTimer(room);
    room.lastTimerBroadcastTs = now;
    broadcastGameState(room, null);
    maybeScheduleBotTurn(room);
    return true;
  }

  function removeSeatFromLobby(room, token) {
    const idx = room.seats.findIndex((s) => !s.isBot && s.playerToken === token);
    if (idx === -1) return;
    const seat = room.seats[idx];
    if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
    room.seats.splice(idx, 1);
    tokenToRoom.delete(token);
    reindexSeats(room);
    transferHostIfNeeded(room);
    if (!room.seats.some((s) => !s.isBot)) destroyRoom(room);
    else broadcastLobby(room);
  }

  function leavePreviousRoom(token, exceptCode) {
    const prevCode = tokenToRoom.get(token);
    if (!prevCode || prevCode === exceptCode || !rooms.has(prevCode)) return true;
    const prevRoom = rooms.get(prevCode);
    if (prevRoom.status === 'lobby') {
      removeSeatFromLobby(prevRoom, token);
      return true;
    }
    if (prevRoom.status === 'ended') {
      detachFromEndedRoom(prevRoom, token);
      return true;
    }
    return false;
  }

  function handleDisconnect(token, ws) {
    if (tokenToSocket.get(token) !== ws) return;
    tokenToSocket.delete(token);

    const code = tokenToRoom.get(token);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) {
      tokenToRoom.delete(token);
      return;
    }
    const seat = room.seats.find((s) => !s.isBot && s.playerToken === token);
    if (!seat) return;

    seat.connected = false;
    room.lastActivityTs = Date.now();

    if (room.status === 'lobby') {
      if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
      seat.disconnectTimer = setTimeout(() => {
        seat.disconnectTimer = null;
        if (!seat.connected && room.status === 'lobby') removeSeatFromLobby(room, token);
      }, Math.min(RECONNECT_GRACE_MS, 15000));
      broadcastLobby(room);
      return;
    }

    if (room.status === 'playing' && room.game && !seat.botTakenOver && !seat.departed) {
      seat.disconnectDeadlineTs = Date.now() + RECONNECT_GRACE_MS;
      if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
      seat.disconnectTimer = setTimeout(() => {
        seat.disconnectTimer = null;
        if (seat.connected || seat.botTakenOver || seat.departed || room.status !== 'playing' || !room.game) return;
        const p = room.game.players[seat.index];
        if (!p) return;
        p.isBot = true;
        p.botDifficulty = room.isPublic ? 'medium' : room.reconnectBotDifficulty;
        seat.botTakenOver = true;
        seat.disconnectDeadlineTs = null;
        if (room.isPublic && room.hadMultipleHumans && !seat.penalizedThisMatch) {
          seat.penalizedThisMatch = true;
          recordPublicAbandon(seat.playerToken);
        }
        if (!hasLiveOrGraceHuman(room)) {
          destroyRoom(room);
          return;
        }
        broadcastPresenceUpdate(room, seat.index, { playerIsBot: true });
        maybeScheduleBotTurn(room);
      }, RECONNECT_GRACE_MS);
      broadcastPresenceUpdate(room, seat.index);
    }
  }

  function handleReconnectToRoom(token, ws, name) {
    const code = tokenToRoom.get(token);
    if (!code) return false;
    const room = rooms.get(code);
    if (!room) {
      tokenToRoom.delete(token);
      return false;
    }
    const seat = room.seats.find((s) => !s.isBot && !s.departed && s.playerToken === token);
    if (!seat) {
      tokenToRoom.delete(token);
      return false;
    }

    if (seat.disconnectTimer) {
      clearTimeout(seat.disconnectTimer);
      seat.disconnectTimer = null;
    }
    seat.connected = true;
    seat.disconnectDeadlineTs = null;
    if (room.status === 'lobby') {
      seat.name = name;
      broadcastLobby(room);
      return true;
    }

    let reclaimedFromBot = false;
    if (room.game && seat.botTakenOver && !room.game.players[seat.index].wasDisqualified) {
      const p = room.game.players[seat.index];
      p.isBot = false;
      seat.botTakenOver = false;
      seat.penalizedThisMatch = false;
      reclaimedFromBot = true;
      if (room.game.currentPlayerIndex === seat.index) {
        clearBotTimer(room);
        if (room.game.turnTimeLimit > 0 && room.turnRemainingMs < 3000) room.turnRemainingMs = 3000;
        room.lastTimerTickTs = Date.now();
      }
    }

    const deadStatusForActive = getRoomDeadHandStatus(room);
    const timer = getTimerPayload(room);
    const baseSnapshot = E.serializeStateForPlayer(room.game, -1);
    sendGameStateToSeat(room, seat, null, baseSnapshot, deadStatusForActive, timer);
    broadcastPresenceUpdate(room, seat.index, {
      skipSeatIndex: seat.index,
      playerIsBot: reclaimedFromBot ? false : undefined
    });
    return true;
  }

  function requireActiveTurn(ws, room, seat) {
    if (room.status !== 'playing' || !room.game || E.isGameEnded(room.game)) {
      sendError(ws, 'not_playing', 'Aktif maç yok.');
      return false;
    }
    const activePlayer = room.game.players[room.game.currentPlayerIndex];
    if (room.game.currentPlayerIndex !== seat.index || activePlayer.isBot) {
      sendError(ws, 'not_your_turn', 'Şu an senin sıran değil.');
      return false;
    }
    return true;
  }

  const MESSAGE_HANDLERS = {
    set_name(ws, session, msg) {
      const token = session.playerToken;
      session.name = sanitizeName(msg.name, session.name || 'Misafir');
      const room = rooms.get(tokenToRoom.get(token));
      if (room && room.status === 'lobby') {
        const seat = room.seats.find((s) => !s.isBot && s.playerToken === token);
        if (seat) {
          seat.name = session.name;
          broadcastLobby(room);
        }
      }
      send(ws, { type: 'name_ok', name: session.name });
    },

    create_room(ws, session, msg) {
      const token = session.playerToken;
      if (!leavePreviousRoom(token, null)) {
        return sendError(ws, 'already_in_match', 'Aktif maçtan ayrılmadan yeni oda kuramazsın.');
      }
      const cfg = isPlainObject(msg.config) ? msg.config : {};
      const room = createRoom(token, session.name, cfg, false, null, session.ip);
      if (!room) return sendError(ws, 'room_limit', 'Şu anda yeni oda açılamıyor. Biraz sonra tekrar dene.');
      broadcastLobby(room);
    },

    join_room(ws, session, msg) {
      const token = session.playerToken;
      if (!canAcceptFailedJoin(session.ip)) {
        return sendError(ws, 'rate_limit', 'Çok fazla başarısız deneme. Biraz bekle.');
      }
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
      if (!/^[A-Z0-9]{6}$/.test(code)) {
        recordFailedJoin(session.ip);
        return sendError(ws, 'invalid_code', 'Geçersiz oda kodu.');
      }
      const room = rooms.get(code);
      if (!room) {
        recordFailedJoin(session.ip);
        return sendError(ws, 'room_not_found', 'Oda bulunamadı.');
      }
      const existing = room.seats.find((s) => !s.isBot && !s.departed && s.playerToken === token);
      if (existing) {
        handleReconnectToRoom(token, ws, session.name);
        return;
      }
      if (room.isPublic) {
        recordFailedJoin(session.ip);
        return sendError(ws, 'room_not_found', 'Oda bulunamadı.');
      }
      if (room.status !== 'lobby') return sendError(ws, 'match_started', 'Bu oda zaten oyunda.');
      if (room.seats.length >= room.maxPlayers) return sendError(ws, 'room_full', 'Bu oda dolu.');
      if (!leavePreviousRoom(token, code)) {
        return sendError(ws, 'already_in_match', 'Önce mevcut maçtan ayrılmalısın.');
      }
      room.seats.push(makeSeat({ index: room.seats.length, playerToken: token, name: session.name }));
      tokenToRoom.set(token, room.code);
      room.lastActivityTs = Date.now();
      broadcastLobby(room);
    },

    join_quick_match(ws, session, msg) {
      const token = session.playerToken;
      const penalty = getPenaltyInfo(token);
      if (penalty.banned) {
        return sendError(
          ws,
          'leaver_penalty',
          'Ardışık maç terk etme nedeniyle geçici bekleme: ' + Math.ceil(penalty.remainingSec / 60) + ' dk.',
          { remainingSec: penalty.remainingSec }
        );
      }
      const preset = (typeof msg.presetId === 'string' && Object.prototype.hasOwnProperty.call(QUICK_MATCH_PRESETS, msg.presetId))
        ? QUICK_MATCH_PRESETS[msg.presetId]
        : null;
      if (!preset) return sendError(ws, 'invalid_preset', 'Geçersiz hızlı maç modu.');
      if (!leavePreviousRoom(token, null)) {
        return sendError(ws, 'already_in_match', 'Zaten aktif bir maçtasın.');
      }

      let found = null;
      for (const r of rooms.values()) {
        if (r.isPublic && r.status === 'lobby' && r.presetId === preset.id && r.seats.length < r.maxPlayers) {
          found = r;
          break;
        }
      }
      if (!found) {
        found = createRoom(token, session.name, preset, true, preset.id, session.ip);
        if (!found) return sendError(ws, 'room_limit', 'Şu anda hızlı maç açılamıyor. Biraz sonra tekrar dene.');
        broadcastLobby(found);
        return;
      }

      found.seats.push(makeSeat({ index: found.seats.length, playerToken: token, name: session.name }));
      tokenToRoom.set(token, found.code);
      found.lastActivityTs = Date.now();
      if (found.seats.length >= found.maxPlayers) {
        if (!startRoomMatch(found)) broadcastLobby(found);
      } else {
        broadcastLobby(found);
      }
    },

    leave_room(ws, session, msg, room, seat) {
      const token = session.playerToken;
      if (room.status === 'playing' && room.game) {
        if (!seat.botTakenOver) {
          const p = room.game.players[seat.index];
          if (p) {
            p.isBot = true;
            p.botDifficulty = room.isPublic ? 'medium' : room.reconnectBotDifficulty;
          }
          seat.botTakenOver = true;
          if (room.isPublic && room.hadMultipleHumans && !seat.penalizedThisMatch) {
            seat.penalizedThisMatch = true;
            recordPublicAbandon(token);
          }
        }
        seat.connected = false;
        seat.departed = true;
        if (seat.disconnectTimer) {
          clearTimeout(seat.disconnectTimer);
          seat.disconnectTimer = null;
        }
        seat.disconnectDeadlineTs = null;
        tokenToRoom.delete(token);
        transferHostIfNeeded(room);
        send(ws, { type: 'left_room' });
        if (!hasLiveOrGraceHuman(room)) destroyRoom(room);
        else {
          broadcastGameState(room, null);
          maybeScheduleBotTurn(room);
        }
        return;
      }
      if (room.status === 'lobby') {
        removeSeatFromLobby(room, token);
        send(ws, { type: 'left_room' });
        return;
      }
      detachFromEndedRoom(room, token);
      send(ws, { type: 'left_room' });
    },

    fill_bots_and_start(ws, session, msg, room) {
      if (room.status !== 'lobby') return;
      if (room.hostToken !== session.playerToken) {
        return sendError(ws, 'not_host', 'Bu işlemi yalnızca oda kuran yapabilir.');
      }
      if (room.isPublic) {
        const connectedHumans = room.seats.filter((s) => !s.isBot && s.connected && !s.departed).length;
        if (connectedHumans >= 2 && Date.now() - room.createdAt < PUBLIC_FILL_BOTS_WAIT_MS) {
          return sendError(ws, 'wait_for_players', 'Diğer oyuncuların katılması için biraz bekle.');
        }
      }
      while (room.seats.length < room.maxPlayers) {
        room.seats.push(makeSeat({ index: room.seats.length, isBot: true, botDifficulty: 'medium', name: nextBotName(room) }));
      }
      if (!startRoomMatch(room)) {
        broadcastLobby(room);
        sendError(ws, 'need_players', 'Maç başlatılamadı.');
      }
    },

    update_room_config(ws, session, msg, room) {
      if (room.status !== 'lobby' || room.isPublic || room.hostToken !== session.playerToken) return;
      const cfg = isPlainObject(msg.config) ? msg.config : {};
      if (cfg.size === 8 || cfg.size === 10) room.size = cfg.size;
      if ((cfg.maxPlayers === 2 || cfg.maxPlayers === 3 || cfg.maxPlayers === 4) && cfg.maxPlayers >= room.seats.length) {
        room.maxPlayers = cfg.maxPlayers;
      }
      if (typeof cfg.teamMode === 'boolean') room.teamMode = room.maxPlayers === 4 && cfg.teamMode;
      if (isValidTimer(cfg.turnTimeLimit)) room.turnTimeLimit = cfg.turnTimeLimit;
      if (isValidDifficulty(cfg.reconnectBotDifficulty)) room.reconnectBotDifficulty = cfg.reconnectBotDifficulty;
      broadcastLobby(room);
    },

    add_bot(ws, session, msg, room) {
      if (room.status !== 'lobby' || room.isPublic || room.hostToken !== session.playerToken) return;
      if (room.seats.length >= room.maxPlayers) return sendError(ws, 'room_full', 'Oda dolu.');
      const diff = isValidDifficulty(msg.difficulty) ? msg.difficulty : 'medium';
      room.seats.push(makeSeat({ index: room.seats.length, isBot: true, botDifficulty: diff, name: nextBotName(room) }));
      broadcastLobby(room);
    },

    remove_bot(ws, session, msg, room) {
      if (room.status !== 'lobby' || room.isPublic || room.hostToken !== session.playerToken) return;
      const idx = Number(msg.seatIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.seats.length || !room.seats[idx].isBot) return;
      room.seats.splice(idx, 1);
      reindexSeats(room);
      broadcastLobby(room);
    },

    set_bot_difficulty(ws, session, msg, room) {
      if (room.status !== 'lobby' || room.isPublic || room.hostToken !== session.playerToken) return;
      const idx = Number(msg.seatIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.seats.length || !room.seats[idx].isBot) return;
      if (!isValidDifficulty(msg.difficulty)) return;
      room.seats[idx].botDifficulty = msg.difficulty;
      broadcastLobby(room);
    },

    start_match(ws, session, msg, room) {
      if (room.status !== 'lobby' || room.isPublic || room.hostToken !== session.playerToken) return;
      if (!startRoomMatch(room)) {
        broadcastLobby(room);
        if (room.seats.length < 2) return sendError(ws, 'need_players', 'Başlamak için en az 2 oyuncu gerekir.');
        if (room.teamMode && room.seats.length !== 4) return sendError(ws, 'need_4_for_team', '2v2 takım modu için 4 koltuk dolu olmalı.');
        return sendError(ws, 'need_players', 'Maç başlatılamadı.');
      }
    },

    rematch(ws, session, msg, room) {
      if (room.status !== 'ended' || room.isPublic || room.hostToken !== session.playerToken) return;
      if (!startRoomMatch(room)) {
        room.status = 'lobby';
        if (room.seats.length === 0) destroyRoom(room);
        else broadcastLobby(room);
        sendError(ws, 'need_players', 'Rövanş için yeterli oyuncu kalmadı.');
      }
    },

    emote(ws, session, msg, room, seat, now) {
      if (!E.QUICK_EMOTE_IDS.includes(msg.emoteId)) return;
      if (now - (seat.lastEmoteTs || 0) < EMOTE_COOLDOWN_MS) {
        return sendError(ws, 'emote_cooldown', 'Biraz bekle.');
      }
      seat.lastEmoteTs = now;
      const pColor = room.game && room.game.players[seat.index]
        ? room.game.players[seat.index].color.hex
        : E.PLAYER_COLORS[seat.index % E.PLAYER_COLORS.length].hex;
      broadcastEmote(room, {
        type: 'emote',
        seatIndex: seat.index,
        playerName: seat.name,
        playerColor: pColor,
        emoteId: msg.emoteId
      });
    },

    claim_move(ws, session, msg, room, seat) {
      if (!requireActiveTurn(ws, room, seat)) return;
      const actorIndex = seat.index;
      const prevTopLog = room.game.moveLog[0] || null;
      const res = E.applyClaimMove(room.game, msg.r, msg.c, msg.tokens);
      if (!res.ok) return sendError(ws, res.reason || 'invalid_move', 'Geçersiz hamle.');
      room.lastActivityTs = Date.now();
      const cell = room.game.board[msg.r][msg.c];
      const changedCell = { r: msg.r, c: msg.c, owner: cell.owner, ownerTeam: cell.ownerTeam, sealLevel: cell.sealLevel || 0 };
      const newLogEntries = collectNewLogs(room.game, prevTopLog);
      const sfx = E.resolveMoveSfx(res);
      if (E.isGameEnded(room.game)) {
        finishMatch(room);
        broadcastMoveDelta(room, { actorIndex, changedCell, newLogEntries, sfx });
      } else {
        resetTurnTimer(room);
        broadcastMoveDelta(room, { actorIndex, changedCell, newLogEntries, sfx });
        maybeScheduleBotTurn(room);
      }
    },

    swap_move(ws, session, msg, room, seat) {
      if (!requireActiveTurn(ws, room, seat)) return;
      const actorIndex = seat.index;
      const prevTopLog = room.game.moveLog[0] || null;
      const res = E.applySwapMove(room.game, msg.cardIds);
      if (!res.ok) return sendError(ws, res.reason || 'invalid_swap', 'Geçersiz kart değiştirme.');
      room.lastActivityTs = Date.now();
      const newLogEntries = collectNewLogs(room.game, prevTopLog);
      if (E.isGameEnded(room.game)) {
        finishMatch(room);
        broadcastMoveDelta(room, { actorIndex, changedCell: null, newLogEntries, sfx: 'swap' });
      } else {
        resetTurnTimer(room);
        broadcastMoveDelta(room, { actorIndex, changedCell: null, newLogEntries, sfx: 'swap' });
        maybeScheduleBotTurn(room);
      }
    },

    fast_swap(ws, session, msg, room, seat) {
      if (!requireActiveTurn(ws, room, seat)) return;
      const actorIndex = seat.index;
      const prevTopLog = room.game.moveLog[0] || null;
      const res = E.applyFastSwapMove(room.game, msg.cardIds);
      if (!res.ok) return sendError(ws, res.reason || 'invalid_fast_swap', 'Hızlı kart değiştirme kullanılamaz.');
      room.lastActivityTs = Date.now();
      if (room.game.turnTimeLimit > 0 && room.turnRemainingMs < 10000) {
        room.turnRemainingMs = 10000;
        room.lastTimerTickTs = Date.now();
      }
      broadcastMoveDelta(room, {
        actorIndex,
        changedCell: null,
        newLogEntries: collectNewLogs(room.game, prevTopLog),
        sfx: 'swap',
        precomputedDeadStatus: res.nextStatus
      });
    },

    free_redraw(ws, session, msg, room, seat) {
      if (!requireActiveTurn(ws, room, seat)) return;
      const actorIndex = seat.index;
      const prevTopLog = room.game.moveLog[0] || null;
      const res = E.applyFreeDeadHandRedraw(room.game);
      if (!res.ok) return sendError(ws, res.reason || 'cannot_redraw', 'Ücretsiz yenileme kullanılamaz.');
      room.lastActivityTs = Date.now();
      if (room.game.turnTimeLimit > 0 && room.turnRemainingMs < 10000) {
        room.turnRemainingMs = 10000;
        room.lastTimerTickTs = Date.now();
      }
      broadcastMoveDelta(room, {
        actorIndex,
        changedCell: null,
        newLogEntries: collectNewLogs(room.game, prevTopLog),
        sfx: 'swap',
        precomputedDeadStatus: res.nextStatus
      });
    }
  };

  const ROOM_LESS_TYPES = new Set(['set_name', 'create_room', 'join_room', 'join_quick_match']);

  function handleMessage(ws, session, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      return sendError(ws, 'bad_message', 'Geçersiz mesaj formatı.');
    }

    const now = Date.now();
    if (msg.type === 'ping') {
      if (now - (session.lastPingTs || 0) >= 500) {
        session.lastPingTs = now;
        ws._isAlive = true;
        send(ws, { type: 'pong', ts: now });
      }
      return;
    }

    session.msgTimes = session.msgTimes.filter((ts) => now - ts < 2000);
    if (session.msgTimes.length >= 20) {
      return sendError(ws, 'rate_limit', 'Çok hızlı işlem yapıyorsun.');
    }
    session.msgTimes.push(now);

    if (msg.type === 'auth') {
      if (session.playerToken) return sendError(ws, 'already_authed', 'Oturum zaten açık.');
      if (session.authTimer) {
        clearTimeout(session.authTimer);
        session.authTimer = null;
      }
      const rawTok = verifyToken(msg.playerToken) ? msg.playerToken : generateToken();
      const name = sanitizeName(msg.name, 'Misafir');
      const prevSock = tokenToSocket.get(rawTok);
      if (prevSock && prevSock !== ws) {
        try { prevSock.close(4000, 'replaced'); } catch (e) {}
      }
      session.playerToken = rawTok;
      session.name = name;
      tokenToSocket.set(rawTok, ws);
      send(ws, { type: 'auth_ok', playerToken: rawTok, name, penalty: getPenaltyInfo(rawTok) });
      handleReconnectToRoom(rawTok, ws, name);
      return;
    }

    if (!session.playerToken) return sendError(ws, 'unauth', 'Önce oturum açmalısın.');
    if (!Object.prototype.hasOwnProperty.call(MESSAGE_HANDLERS, msg.type)) {
      return sendError(ws, 'unknown_type', 'Bilinmeyen komut.');
    }

    const handler = MESSAGE_HANDLERS[msg.type];
    if (ROOM_LESS_TYPES.has(msg.type)) {
      handler(ws, session, msg, null, null, now);
      return;
    }

    const roomCode = tokenToRoom.get(session.playerToken);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return sendError(ws, 'no_room', 'Herhangi bir odada değilsin.');
    const seat = room.seats.find((s) => !s.isBot && s.playerToken === session.playerToken);
    if (!seat) return sendError(ws, 'no_seat', 'Bu odada koltuğun yok.');

    handler(ws, session, msg, room, seat, now);
  }

  function gcTick() {
    const now = Date.now();
    for (const room of Array.from(rooms.values())) {
      const anyLiveSocket = room.seats.some((s) => {
        if (s.isBot || s.departed) return false;
        const sock = tokenToSocket.get(s.playerToken);
        return Boolean(sock && sock.readyState === WebSocket.OPEN);
      });
      if (room.status === 'playing' && !hasLiveOrGraceHuman(room)) {
        destroyRoom(room);
        continue;
      }
      if (now - room.createdAt > MAX_ROOM_AGE_MS && !anyLiveSocket) {
        destroyRoom(room);
        continue;
      }
      if (!anyLiveSocket && now - room.lastActivityTs > ROOM_IDLE_CLEANUP_MS) {
        destroyRoom(room);
      }
    }
    for (const [tok, rec] of penalties.entries()) {
      if (rec.banUntil <= now && ((rec.lastOffenseTs && now - rec.lastOffenseTs > DAY_MS) || rec.tier <= 0)) {
        penalties.delete(tok);
      }
    }
    for (const [ip, list] of ipFailedJoins.entries()) {
      const fresh = list.filter((ts) => now - ts < 60000);
      if (fresh.length === 0) ipFailedJoins.delete(ip);
      else ipFailedJoins.set(ip, fresh);
    }
  }

  function clearAllTimers() {
    for (const room of rooms.values()) clearRoomTimers(room);
  }

  return {
    handleMessage,
    handleDisconnect,
    tickTimedRooms,
    gcTick,
    clearAllTimers,
    isAllowedOrigin,
    getClientIp,
    sendError
  };
}

module.exports = {
  createRoomManager,
  sanitizeName,
  isProfaneName
};
