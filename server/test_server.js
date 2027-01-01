'use strict';

const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const TEST_PORT = 18765;
const SERVER_PATH = path.join(__dirname, 'server.js');
const WS_URL = `ws://127.0.0.1:${TEST_PORT}`;
const TOKEN_RE = /^[a-f0-9]{32}\.[a-f0-9]{16}$/;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function createClient(name, playerToken) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const inbox = [];
    const waiters = [];

    function dispatch(msg) {
      for (let i = 0; i < waiters.length; i++) {
        if (waiters[i].pred(msg)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(msg);
          return;
        }
      }
      inbox.push(msg);
    }

    ws.on('message', (data) => {
      dispatch(JSON.parse(data.toString('utf8')));
    });

    const client = {
      ws,
      token: null,
      waitFor(pred, timeoutMs = 4000, label = 'message') {
        const idx = inbox.findIndex(pred);
        if (idx !== -1) return Promise.resolve(inbox.splice(idx, 1)[0]);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            const wi = waiters.findIndex((w) => w.resolve === res);
            if (wi !== -1) waiters.splice(wi, 1);
            rej(new Error(`Timeout waiting for ${label}`));
          }, timeoutMs);
          waiters.push({ pred, resolve: res, timer });
        });
      },
      send(obj) {
        ws.send(JSON.stringify(obj));
      },
      close() {
        return new Promise((res) => {
          if (ws.readyState === WebSocket.CLOSED) return res();
          ws.once('close', res);
          ws.close();
        });
      }
    };

    ws.once('open', async () => {
      try {
        client.send({ type: 'auth', name, playerToken: playerToken || undefined });
        const ok = await client.waitFor((m) => m.type === 'auth_ok', 3000, 'auth_ok');
        client.token = ok.playerToken;
        resolve({ client, auth: ok });
      } catch (e) {
        reject(e);
      }
    });
    ws.once('error', reject);
  });
}

async function runTests() {
  const proc = spawn(process.execPath, [SERVER_PATH], {
    env: Object.assign({}, process.env, {
      PORT: String(TEST_PORT),
      HOST: '127.0.0.1',
      RECONNECT_GRACE_MS: '350',
      BOT_DELAY_MS: '180'
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server failed to start')), 5000);
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('listening')) {
        clearTimeout(t);
        resolve();
      }
    });
    proc.stderr.on('data', (chunk) => {
      process.stderr.write(chunk);
    });
    proc.once('exit', (code) => {
      clearTimeout(t);
      reject(new Error(`Server exited early with code ${code}`));
    });
  });

  try {
    console.log('1. Auth & persistent signed token...');
    const { client: a } = await createClient('Alice');
    const { client: b } = await createClient('Bob');
    assert.match(a.token, TOKEN_RE);
    assert.match(b.token, TOKEN_RE);

    console.log('2. Private room create, join & start...');
    a.send({ type: 'create_room', config: { size: 8, maxPlayers: 2, turnTimeLimit: 45, reconnectBotDifficulty: 'easy' } });
    const lobbyA = await a.waitFor((m) => m.type === 'lobby_update', 3000, 'lobbyA');
    const code = lobbyA.room.code;
    assert.match(code, /^[A-Z0-9]{6}$/);

    b.send({ type: 'join_room', code });
    await a.waitFor((m) => m.type === 'lobby_update' && m.room.seats.length === 2, 3000, 'lobbyA2');
    await b.waitFor((m) => m.type === 'lobby_update' && m.room.seats.length === 2, 3000, 'lobbyB2');

    a.send({ type: 'start_match' });
    const gsA = await a.waitFor((m) => m.type === 'game_state', 3000, 'gsA');
    const gsB = await b.waitFor((m) => m.type === 'game_state', 3000, 'gsB');

    console.log('3. Secret-state isolation...');
    assert.strictEqual(gsA.state.numDraw, undefined, 'numDraw must be stripped');
    assert.strictEqual(gsA.state.opDraw, undefined, 'opDraw must be stripped');
    assert.strictEqual(typeof gsA.state.numDrawCount, 'number');
    assert.strictEqual(Array.isArray(gsA.state.players[0].handNums), true);
    assert.strictEqual(gsA.state.players[1].handNums, undefined, 'opponent handNums must be hidden from P0');
    assert.strictEqual(gsB.state.players[0].handNums, undefined, 'opponent handNums must be hidden from P1');
    assert.strictEqual(Array.isArray(gsB.state.players[1].handNums), true);

    console.log('4. Anti-cheat rejection (forged claim, out-of-bounds, bad swap, out-of-turn)...');
    a.send({
      type: 'claim_move',
      r: 0,
      c: 0,
      tokens: [{ type: 'num', value: gsA.state.board[0][0].value, cardId: 'fake' }],
      evalResult: { valid: true, value: gsA.state.board[0][0].value, parenPairs: -99, opCount: 3 }
    });
    const err1 = await a.waitFor((m) => m.type === 'error', 3000, 'forged claim error');
    assert.strictEqual(err1.code, 'invalid_cards');

    a.send({ type: 'claim_move', r: 99, c: 0, tokens: [] });
    const err2 = await a.waitFor((m) => m.type === 'error', 3000, 'oob error');
    assert.strictEqual(err2.code, 'invalid_coord');

    a.send({ type: 'swap_move', cardIds: ['not-owned'] });
    const err3 = await a.waitFor((m) => m.type === 'error', 3000, 'bad swap error');
    assert.strictEqual(err3.code, 'invalid_swap_cards');

    b.send({ type: 'swap_move', cardIds: [gsB.state.players[1].handNums[0].id] });
    const err4 = await b.waitFor((m) => m.type === 'error', 3000, 'out-of-turn error');
    assert.strictEqual(err4.code, 'not_your_turn');

    console.log('5. Valid fast_swap + swap (move_delta < 2KB) + emote broadcast & cooldown...');
    const fastCardId = gsA.state.players[0].handNums[0].id;
    a.send({ type: 'fast_swap', cardIds: [fastCardId] });
    const fsA = await a.waitFor((m) => m.type === 'move_delta' && m.usedFastSwapThisTurn === true, 3000, 'fsA');
    const fsB = await b.waitFor((m) => m.type === 'move_delta' && m.usedFastSwapThisTurn === true, 3000, 'fsB');
    assert.strictEqual(fsA.turnNumber, 1, 'fast_swap must not advance turnNumber');
    assert.strictEqual(fsA.currentPlayerIndex, 0, 'fast_swap must keep active turn');
    assert.strictEqual(fsA.players[0].fastSwapsLeft, 1, 'fast_swap must decrement fastSwapsLeft');
    assert.strictEqual(fsB.myHand, null, 'opponent must not receive actor hand on fast_swap');
    assert.ok(fsA.myHand && Array.isArray(fsA.myHand.handNums), 'actor must receive updated myHand on fast_swap');

    a.send({ type: 'fast_swap', cardIds: [fsA.myHand.handNums[0].id] });
    const fsErr = await a.waitFor((m) => m.type === 'error' && m.code === 'already_used_this_turn', 3000, 'fsErr');
    assert.strictEqual(fsErr.code, 'already_used_this_turn');

    const cardId = fsA.myHand.handNums[0].id;
    a.send({ type: 'swap_move', cardIds: [cardId] });
    const dA2 = await a.waitFor((m) => m.type === 'move_delta' && m.turnNumber === 2, 3000, 'dA2');
    const dB2 = await b.waitFor((m) => m.type === 'move_delta' && m.turnNumber === 2, 3000, 'dB2');
    assert.strictEqual(dA2.currentPlayerIndex, 1);
    assert.strictEqual(dA2.usedFastSwapThisTurn, false, 'next turn must reset usedFastSwapThisTurn');
    assert.ok(dA2.myHand && Array.isArray(dA2.myHand.handNums), 'actor should receive updated myHand');
    assert.strictEqual(dB2.myHand, null, 'opponent must not receive actor hand in move_delta');
    const deltaBytes = Buffer.byteLength(JSON.stringify(dB2), 'utf8');
    assert.ok(deltaBytes < 2000, `expected compact move_delta < 2000 B, got ${deltaBytes}`);
    console.log(`   move_delta size (opponent view): ${deltaBytes} B`);

    b.send({ type: 'emote', emoteId: 'nice' });
    const emA = await a.waitFor((m) => m.type === 'emote', 3000, 'emoteA');
    assert.strictEqual(emA.emoteId, 'nice');

    b.send({ type: 'emote', emoteId: 'wow' });
    const emErr = await b.waitFor((m) => m.type === 'error' && m.code === 'emote_cooldown', 3000, 'emoteCooldown');
    assert.strictEqual(emErr.code, 'emote_cooldown');

    await a.close();
    await b.close();

    console.log('6. Quick Match pairing, disconnect -> bot takeover -> reclaim, and public leaver penalty...');
    const { client: p1 } = await createClient('QM1');
    const { client: p2 } = await createClient('QM2');
    const p1Token = p1.token;

    p1.send({ type: 'join_quick_match', presetId: '1v1_8x8' });
    await p1.waitFor((m) => m.type === 'lobby_update' && m.room.isPublic, 3000, 'qmLobby1');

    p2.send({ type: 'join_quick_match', presetId: '1v1_8x8' });
    await p1.waitFor((m) => m.type === 'game_state', 3000, 'qmStart1');
    await p2.waitFor((m) => m.type === 'game_state', 3000, 'qmStart2');

    // Disconnect p1 and wait past RECONNECT_GRACE_MS (350ms) so takeover bot kicks in (1st abandon = warning)
    await p1.close();
    await p2.waitFor((m) => m.type === 'presence_update' && m.seatIndex === 0 && m.connected === false, 3000, 'dcPresence');
    await p2.waitFor((m) => m.type === 'presence_update' && m.seatIndex === 0 && m.botTakenOver === true, 3000, 'botTakeover1');
    // Reconnect p1 and reclaim seat
    const { client: p1Back } = await createClient('QM1', p1Token);
    const reclaimGs = await p1Back.waitFor((m) => m.type === 'game_state', 3000, 'reclaimGs');
    await p2.waitFor((m) => m.type === 'presence_update' && m.seatIndex === 0 && m.connected === true && m.botTakenOver === false, 3000, 'reclaimPresence');
    assert.strictEqual(reclaimGs.room.seats[0].botTakenOver, false, 'seat should be reclaimed');
    assert.strictEqual(reclaimGs.state.players[0].isBot, false);

    // Leave public match a 2nd time -> triggers 5-min leaver penalty!
    p1Back.send({ type: 'leave_room' });
    await p1Back.waitFor((m) => m.type === 'left_room', 3000, 'leftRoom');
    const pen = await p1Back.waitFor((m) => m.type === 'penalty_update' && m.penalty.banned === true, 3000, 'penalty2');
    assert.ok(pen.penalty.remainingSec > 200, 'expected ~300s ban on 2nd abandon');

    p1Back.send({ type: 'join_quick_match', presetId: '1v1_8x8' });
    const banErr = await p1Back.waitFor((m) => m.type === 'error' && m.code === 'leaver_penalty', 3000, 'banErr');
    assert.strictEqual(banErr.code, 'leaver_penalty');

    await p1Back.close();
    await p2.close();

    console.log('7. Quick Match fill_bots_and_start...');
    const { client: qSolo } = await createClient('SoloQM');
    qSolo.send({ type: 'join_quick_match', presetId: '4p_10x10' });
    await qSolo.waitFor((m) => m.type === 'lobby_update', 3000, 'soloLobby');
    qSolo.send({ type: 'fill_bots_and_start' });
    const soloGs = await qSolo.waitFor((m) => m.type === 'game_state', 3000, 'soloGs');
    assert.strictEqual(soloGs.state.players.length, 4);
    assert.strictEqual(soloGs.state.players[1].isBot, true);
    await qSolo.close();

    console.log('8. Signed token forgery rejection, double-auth block & ping/pong...');
    const forgedTok = '0'.repeat(32) + '.' + 'a'.repeat(16);
    const { client: f1, auth: fAuth } = await createClient('Forged', forgedTok);
    assert.match(fAuth.playerToken, TOKEN_RE);
    assert.notStrictEqual(fAuth.playerToken, forgedTok, 'forged token must be rejected and replaced');
    f1.send({ type: 'auth', name: 'Again' });
    const dupAuthErr = await f1.waitFor((m) => m.type === 'error' && m.code === 'already_authed', 3000, 'dupAuthErr');
    assert.strictEqual(dupAuthErr.code, 'already_authed');
    f1.send({ type: 'ping' });
    const pong = await f1.waitFor((m) => m.type === 'pong', 3000, 'pong');
    assert.strictEqual(typeof pong.ts, 'number');
    await f1.close();

    console.log('9. join_room public block, invalid_code, presetId prototype & null timer...');
    const { client: s1 } = await createClient('Sec1');
    const { client: s2 } = await createClient('Sec2');
    s1.send({ type: 'join_quick_match', presetId: 'constructor' });
    const badPreset = await s1.waitFor((m) => m.type === 'error' && m.code === 'invalid_preset', 3000, 'badPreset');
    assert.strictEqual(badPreset.code, 'invalid_preset');

    s1.send({ type: 'join_quick_match', presetId: '4p_10x10' });
    const pubLobby = await s1.waitFor((m) => m.type === 'lobby_update' && m.room.isPublic, 3000, 'pubLobby');
    const pubCode = pubLobby.room.code;

    s2.send({ type: 'join_room', code: pubCode });
    const pubJoinErr = await s2.waitFor((m) => m.type === 'error' && m.code === 'room_not_found', 3000, 'pubJoinErr');
    assert.strictEqual(pubJoinErr.code, 'room_not_found');

    s2.send({ type: 'join_room', code: 'NOT-VALID-CODE-XSS' });
    const badCodeErr = await s2.waitFor((m) => m.type === 'error' && m.code === 'invalid_code', 3000, 'badCodeErr');
    assert.strictEqual(badCodeErr.message.includes('NOT-VALID'), false, 'raw input must not reflect');

    s2.send({ type: 'create_room', config: { size: 8, maxPlayers: 2, turnTimeLimit: null } });
    const nullTimerLobby = await s2.waitFor((m) => m.type === 'lobby_update', 3000, 'nullTimerLobby');
    assert.strictEqual(nullTimerLobby.room.turnTimeLimit, 45, 'null turnTimeLimit must default to 45, not 0');

    console.log('10. Non-host public fill_bots_and_start blocked & wait guard...');
    s2.send({ type: 'join_quick_match', presetId: '4p_10x10' });
    await s1.waitFor((m) => m.type === 'lobby_update' && m.room.seats.length === 2, 3000, 'pub2A');
    await s2.waitFor((m) => m.type === 'lobby_update' && m.room.seats.length === 2, 3000, 'pub2B');

    s2.send({ type: 'fill_bots_and_start' });
    const notHostErr = await s2.waitFor((m) => m.type === 'error' && m.code === 'not_host', 3000, 'notHostErr');
    assert.strictEqual(notHostErr.code, 'not_host');

    s1.send({ type: 'fill_bots_and_start' });
    const waitErr = await s1.waitFor((m) => m.type === 'error' && m.code === 'wait_for_players', 3000, 'waitErr');
    assert.strictEqual(waitErr.code, 'wait_for_players');
    await s1.close();
    await s2.close();

    console.log('11. Ghost lobby seat pruned & HTTP security headers...');
    const { client: gHost } = await createClient('GHost');
    const { client: gGuest } = await createClient('GGuest');
    gHost.send({ type: 'create_room', config: { size: 8, maxPlayers: 2, turnTimeLimit: 0 } });
    const gLobby = await gHost.waitFor((m) => m.type === 'lobby_update', 3000, 'gLobby');
    gGuest.send({ type: 'join_room', code: gLobby.room.code });
    await gHost.waitFor((m) => m.type === 'lobby_update' && m.room.seats.length === 2, 3000, 'gLobby2');
    await gGuest.close();
    await gHost.waitFor((m) => m.type === 'lobby_update' && m.room.seats[1] && !m.room.seats[1].connected, 3000, 'gDc');
    gHost.send({ type: 'start_match' });
    const needErr = await gHost.waitFor((m) => m.type === 'error' && m.code === 'need_players', 3000, 'needErr');
    assert.strictEqual(needErr.code, 'need_players');
    await gHost.close();

    // Check HTTP security headers
    const headers = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${TEST_PORT}/`, (res) => {
        res.resume();
        resolve(res.headers);
      }).on('error', reject);
    });
    assert.strictEqual(headers['x-frame-options'], 'DENY');
    assert.strictEqual(headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(headers['referrer-policy'], 'no-referrer');
    assert.ok(String(headers['content-security-policy'] || '').includes("frame-ancestors 'none'"));

    console.log('12. HTTP gzip/brotli compression + ETag 304 Not Modified...');
    const gzRes = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port: TEST_PORT, path: '/app.js', headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, size: Buffer.concat(chunks).length }));
      }).on('error', reject);
    });
    assert.strictEqual(gzRes.status, 200);
    assert.strictEqual(gzRes.headers['content-encoding'], 'gzip');
    assert.ok(gzRes.headers.etag, 'expected ETag header');
    assert.ok(gzRes.size < 40000, `expected gzipped app.js < 40KB, got ${gzRes.size}`);

    const brRes = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port: TEST_PORT, path: '/app.js', headers: { 'Accept-Encoding': 'br, gzip' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, size: Buffer.concat(chunks).length }));
      }).on('error', reject);
    });
    assert.strictEqual(brRes.status, 200);
    assert.strictEqual(brRes.headers['content-encoding'], 'br');
    assert.ok(brRes.size < gzRes.size, `expected brotli (${brRes.size}) < gzip (${gzRes.size})`);
    console.log(`   app.js transfer: gzip=${gzRes.size} B, br=${brRes.size} B`);

    const notMod = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port: TEST_PORT, path: '/app.js', headers: { 'If-None-Match': gzRes.headers.etag } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      }).on('error', reject);
    });
    assert.strictEqual(notMod, 304, 'expected 304 Not Modified on matching ETag');

    console.log('13. Nickname profanity filter & /privacy.html serving...');
    const { client: pClient, auth: pAuth } = await createClient('s1kt1r_test');
    assert.strictEqual(pAuth.name, 'Misafir', 'profane auth name must fall back to Misafir');
    pClient.send({ type: 'set_name', name: 'TemizAd' });
    const nOk1 = await pClient.waitFor((m) => m.type === 'name_ok', 3000, 'nOk1');
    assert.strictEqual(nOk1.name, 'TemizAd');
    pClient.send({ type: 'set_name', name: 'o.r.o.s.p.u' });
    const nOk2 = await pClient.waitFor((m) => m.type === 'name_ok', 3000, 'nOk2');
    assert.strictEqual(nOk2.name, 'TemizAd', 'profane set_name must keep previous safe name');
    await pClient.close();

    const privRes = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${TEST_PORT}/privacy.html`, (res) => {
        res.resume();
        resolve({ status: res.statusCode, headers: res.headers });
      }).on('error', reject);
    });
    assert.strictEqual(privRes.status, 200);
    assert.ok(String(privRes.headers['content-type'] || '').includes('text/html'));
    assert.strictEqual(privRes.headers['x-frame-options'], 'DENY');

    console.log('14. /health endpoint...');
    const healthRes = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${TEST_PORT}/health`, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({
          status: res.statusCode,
          headers: res.headers,
          body: JSON.parse(Buffer.concat(chunks).toString('utf8'))
        }));
      }).on('error', reject);
    });
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.headers['cache-control'], 'no-store');
    assert.strictEqual(healthRes.body.ok, true);
    assert.strictEqual(typeof healthRes.body.uptimeSec, 'number');

    console.log('ALL SERVER TESTS PASSED!');
  } finally {
    proc.kill('SIGTERM');
    await sleep(150);
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
