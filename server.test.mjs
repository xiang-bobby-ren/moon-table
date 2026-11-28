import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from './server.mjs';
import { RETENTION_MS } from './storage.mjs';

const initialTime = Date.UTC(2026, 0, 1, 20);

async function serverFixture(t, { persist = false } = {}) {
  let app;
  const dir = persist ? await mkdtemp(join(tmpdir(), 'moon-table-test-')) : null;
  const filename = dir ? join(dir, 'rooms.sqlite') : ':memory:';
  const clock = { time: initialTime };
  const fixture = {
    clock,
    get server() { return app.server; },
    async restart() {
      if (app) await app.close();
      app = createApp({ filename, now: () => clock.time, addresses: [] });
      app.server.listen(0, '127.0.0.1');
      await once(app.server, 'listening');
      fixture.url = 'http://127.0.0.1:' + app.server.address().port;
    },
    async request(path, token, body, status = 200) {
      const headers = {};
      if (token) headers.Authorization = 'Bearer ' + token;
      if (body) headers['Content-Type'] = 'application/json';
      const res = await fetch(fixture.url + path, {
        method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      assert.equal(res.status, status, JSON.stringify(data.error || path));
      return data;
    },
  };
  await fixture.restart();
  t.after(async () => {
    try { await app.close(); }
    finally { if (dir) await rm(dir, { recursive: true, force: true }); }
  });
  return fixture;
}

async function seatTable(api, size, sheriff = true, overrides = {}) {
  const config = { size, sheriff, speechSeconds: 15, nightSeconds: 10, voteSeconds: 10, ...overrides };
  const host = await api.request('/api/rooms', null, { name: '房主', config }, 201);
  const path = '/api/rooms/' + host.code;
  const joins = await Promise.all(Array.from({ length: size - 1 }, (_, i) =>
    api.request(path + '/join', null, { name: '玩家' + (i + 2) })));
  const seats = [host, ...joins].sort((a, b) => a.view.me.seat - b.view.me.seat);
  const move = (seat, phaseId, action, status = 200) => api.request(path + '/actions', seat.token,
    { requestId: randomUUID(), phaseId, ...action }, status);
  const read = seat => api.request(path, seat.token);
  const readyAll = (players = seats, phaseId = host.view.phaseId) =>
    Promise.all(players.map(seat => move(seat, phaseId, { type: 'ready', rulesRead: true })));
  const start = async () => {
    await readyAll();
    return move(host, host.view.phaseId, { type: 'start' });
  };
  return { path, host, seats, read, move, readyAll, start };
}

async function* packets(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (frame.startsWith('data: ')) yield JSON.parse(frame.slice(6));
    }
  }
}

test('releasing a lobby seat closes its stream and revokes only that credential', async t => {
  const api = await serverFixture(t);
  const { host, seats, path, move, read, readyAll } = await seatTable(api, 6);
  const removed = seats[1];
  const stream = packets(await fetch(api.url + path + '/events', {
    headers: { Authorization: 'Bearer ' + removed.token }, signal: AbortSignal.timeout(3000)
  }));
  assert.equal((await stream.next()).value.view.me.seat, 2);
  const room = await move(host, host.view.phaseId, { type: 'removeSeat', target: 2 });
  assert.equal(room.view.players.length, 5);
  assert.equal((await stream.next()).done, true);
  await api.request(path, removed.token, null, 401);
  assert.equal((await read(seats[2])).view.me.seat, 2);
  const replacement = await api.request(path + '/join', null, { name: '补位' });
  assert.equal(replacement.view.me.seat, 6);
  await move(host, host.view.phaseId, { type: 'ready', rulesRead: true }, 409);
  await readyAll([host, ...seats.slice(2), replacement], room.view.phaseId);
  assert.equal((await move(host, room.view.phaseId, { type: 'start' })).view.phase, 'night');
});

test('a phone that stops reading its live stream is dropped while the rest of the table plays on', async t => {
  const api = await serverFixture(t);
  const { host, seats, path, move } = await seatTable(api, 20);
  const accepted = new Map();
  api.server.on('connection', socket => accepted.set(socket.remotePort, socket));
  // A frozen tab opens its stream and then never reads it again.
  const frozen = await new Promise((resolve, reject) => {
    const req = httpRequest(api.url + path + '/events',
      { headers: { Authorization: 'Bearer ' + seats[1].token } }, resolve);
    req.on('error', reject);
    req.end();
  });
  frozen.pause();
  t.after(() => frozen.destroy());
  const frozenOnServer = accepted.get(frozen.socket.localPort);
  assert.ok(frozenOnServer);

  const controller = new AbortController();
  t.after(() => controller.abort());
  const hostFeed = packets(await fetch(api.url + path + '/events', {
    headers: { Authorization: 'Bearer ' + host.token }, signal: controller.signal,
  }));
  let hostSees = (await hostFeed.next()).value.view.phaseId;
  (async () => { for await (const update of hostFeed) hostSees = update.view.phaseId; })().catch(() => {});

  let phaseId = host.view.phaseId;
  for (let i = 0; !frozenOnServer.destroyed; i++) {
    assert.ok(i < 5000, 'the frozen stream was never dropped');
    const room = await move(host, phaseId, { type: 'configure', config: { size: 20, speechSeconds: 15 + (i % 2) } });
    phaseId = room.view.phaseId;
  }
  const room = await move(host, phaseId, { type: 'configure', config: { size: 20, speechSeconds: 30 } });
  for (const stop = Date.now() + 3000; hostSees !== room.view.phaseId;) {
    assert.ok(Date.now() < stop, 'the host stream stopped receiving updates');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const again = packets(await fetch(api.url + path + '/events', {
    headers: { Authorization: 'Bearer ' + seats[1].token }, signal: AbortSignal.timeout(3000),
  }));
  assert.equal((await again.next()).value.view.phaseId, room.view.phaseId);
});

test('a twenty-seat classic table supports simultaneous joins, private SSE and action retries', async t => {
  const api = await serverFixture(t);
  const table = await seatTable(api, 20);
  const { path, seats, host, move, read } = table;
  assert.deepEqual(seats.map(p => p.view.me.seat), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(new Set(seats.map(p => p.token)).size, 20);
  await api.request(path + '/join', null, { name: '第二十一人' }, 400);
  await api.request(path, null, null, 401);
  await api.request(path + '/events', null, null, 401);
  await move(seats[1], host.view.phaseId, { type: 'start' }, 400);
  const started = await table.start();
  assert.equal(started.view.phase, 'night');
  const all = await Promise.all(seats.map(async p => ({ ...await read(p), token: p.token })));
  const wolves = all.filter(p => p.view.me.role === 'wolf');
  const villager = all.find(p => p.view.me.role === 'villager');
  assert.equal(wolves.length, 6);
  for (const p of all) {
    assert.ok(p.view.players.every(player => !('role' in player) && !('id' in player)));
    assert.deepEqual(p.view.me.wolves, p.view.me.role === 'wolf' ? wolves.map(w => w.view.me.seat) : []);
    assert.equal(p.view.deadline, initialTime + 10_000);
  }
  const stream = async seat => {
    const controller = new AbortController();
    t.after(() => controller.abort());
    const response = await fetch(api.url + path + '/events', {
      headers: { Authorization: 'Bearer ' + seat.token },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
    });
    return packets(response);
  };
  const [wolfFeed, citizenFeed] = await Promise.all([stream(wolves[1]), stream(villager)]);
  for (const [feed, player] of [[wolfFeed, wolves[1]], [citizenFeed, villager]]) {
    assert.deepEqual((await feed.next()).value.view, player.view);
  }
  const action = { type: 'signal', signal: '建议刀', target: villager.view.me.seat, requestId: randomUUID() };
  const phaseId = started.view.phaseId;
  await move(wolves[0], phaseId, action);
  await move(wolves[0], phaseId, action);
  const privateUpdate = (await wolfFeed.next()).value;
  assert.deepEqual(privateUpdate.view.me.signals, [{
    seat: wolves[0].view.me.seat, signal: '建议刀', target: villager.view.me.seat,
  }]);
  await move(villager, phaseId, { type: 'signal', signal: '建议刀' }, 400);
  assert.deepEqual((await read(villager)).view, villager.view);
  api.clock.time = started.view.deadline;
  const next = await read(host);
  assert.equal(next.view.phase, 'witch');
  // If a private operation woke a citizen connection, its next queued packet would still be from night.
  const publicUpdate = (await citizenFeed.next()).value;
  assert.equal(publicUpdate.view.phaseId, next.view.phaseId);
  assert.deepEqual(publicUpdate.view.me.signals, []);
  assert.equal(publicUpdate.serverTime, api.clock.time);
  await move(wolves[0], phaseId, { type: 'signal', signal: '上警' }, 409);
  assert.equal((await move(wolves[0], phaseId, action)).view.phaseId, next.view.phaseId);
});

test('a persisted seat and deadline survive a server restart, then expire together', async t => {
  const api = await serverFixture(t, { persist: true });
  const table = await seatTable(api, 6, false);
  const action = { type: 'start', requestId: randomUUID() };
  await table.readyAll();
  const original = await table.move(table.host, 0, action);
  const guest = await table.read(table.seats[1]);
  await api.restart();
  assert.deepEqual(await table.read(table.host), original);
  assert.deepEqual(await table.read(table.seats[1]), guest);
  assert.deepEqual(await table.move(table.host, 0, action), original);
  api.clock.time = original.view.deadline + 200;
  await api.restart();
  const resumed = await table.read(table.host);
  assert.equal(resumed.view.phase, 'speech');
  assert.equal(resumed.view.speaker, 1);
  assert.equal(resumed.view.deadline, api.clock.time + 15_000);
  api.clock.time += RETENTION_MS + 1;
  await api.restart();
  await api.request(table.path, table.host.token, null, 401);
  await api.request(table.path + '/join', null, { name: '后来者' }, 404);
});

test('twenty HTTP clients can join a one-night table, reconnect privately and finish a single round', async t => {
  const api = await serverFixture(t, { persist: true });
  const { host, path, seats, read, start } = await seatTable(api, 20, false, {
    mode: 'oneNight', speechSeconds: 180,
  });
  await api.request(path + '/join', null, { name: '满座' }, 400);
  let stage = (await start()).view;
  assert.equal(stage.config.mode, 'oneNight');
  assert.equal(stage.config.sheriff, false);
  assert.equal(Object.values(stage.config.roles).reduce((sum, count) => sum + count, 0), 23);
  const before = await Promise.all(seats.map(read));
  assert.equal(new Set(before.map(p => p.view.me.seat)).size, 20);
  for (const packet of before) {
    assert.equal(typeof packet.view.me.role, 'string');
    assert.ok(packet.view.players.every(p => !Object.hasOwn(p, 'role') && !Object.hasOwn(p, 'id')));
  }
  await api.restart();
  assert.deepEqual(await Promise.all(seats.map(read)), before);
  for (let window = 0; window < 30 && stage.phase !== 'finished'; window++) {
    assert.ok(Number.isFinite(stage.deadline));
    api.clock.time = stage.deadline;
    stage = (await read(host)).view;
  }
  assert.equal(stage.phase, 'finished');
  assert.equal(stage.history.filter(event => event.votes).length, 1);
  assert.ok(stage.players.every(p => typeof p.role === 'string'));
});

test('lost create/join responses can be retried without duplicating rooms or seats', async t => {
  const api = await serverFixture(t);
  const create = { name: '房主', config: { size: 6 }, entryKey: randomUUID() };
  const [first, repeat] = await Promise.all([0, 1].map(() => api.request('/api/rooms', null, create, 201)));
  assert.equal(first.code, repeat.code);
  assert.equal(first.token, repeat.token);
  const path = '/api/rooms/' + first.code;
  const joinSeat = { name: '访客', entryKey: randomUUID() };
  const [guest, again] = await Promise.all([0, 1].map(() => api.request(path + '/join', null, joinSeat)));
  assert.equal(guest.token, again.token);
  assert.equal((await api.request(path, first.token)).view.players.length, 2);
});

test('reusing a creation key after expiry opens a fresh table before periodic cleanup', async t => {
  const api = await serverFixture(t);
  const create = { name: 'Host', entryKey: randomUUID(), config: { size: 6 } };
  const first = await api.request('/api/rooms', null, create, 201);
  const guest = await api.request('/api/rooms/' + first.code + '/join', null, { name: 'Guest' });
  api.clock.time += RETENTION_MS;
  const fresh = await api.request('/api/rooms', null, create, 201);
  assert.equal(fresh.view.players.length, 1);
  assert.equal(fresh.view.me.isHost, true);
  assert.deepEqual(await api.request('/api/rooms', null, create, 201), fresh);
  await api.request('/api/rooms/' + first.code, guest.token, null, 401);
});

test('six clients play two full days, including a decisive sheriff half-vote', async t => {
  const api = await serverFixture(t);
  const table = await seatTable(api, 6);
  const { host, read, move } = table;
  let stage = (await table.start()).view;
  const players = await Promise.all(table.seats.map(async p => ({ ...p, view: (await read(p)).view })));
  const bySeat = seat => players[seat - 1];
  const [wolfA, wolfB] = players.filter(p => p.view.me.role === 'wolf');
  const sheriff = players.find(p => p.view.me.role === 'seer');
  const [citizen] = players.filter(p => p.view.me.role === 'villager');
  const seat = p => p.view.me.seat;
  async function nextDeadline() {
    api.clock.time = stage.deadline;
    stage = (await read(host)).view;
  }
  async function endSpeeches() {
    while (stage.phase === 'speech' || stage.phase === 'campaign') {
      stage = (await move(bySeat(stage.speaker), stage.phaseId, { type: 'endSpeech' })).view;
    }
  }
  async function confirmDeath(p) {
    assert.equal(stage.phase, 'hunter');
    stage = (await move(p, stage.phaseId, { type: 'pass' })).view;
  }
  await nextDeadline();
  assert.equal(stage.phase, 'candidacy');
  await Promise.all(players.map(p => move(p, stage.phaseId,
    { type: [sheriff, wolfB].includes(p) ? 'run' : 'pass' })));
  stage = (await read(host)).view;
  assert.equal(stage.phase, 'campaign');
  await endSpeeches();
  assert.equal(stage.phase, 'election');
  await Promise.all(players.filter(p => ![sheriff, wolfB].includes(p))
    .map(p => move(p, stage.phaseId, { type: 'vote', target: seat(sheriff) })));
  stage = (await read(host)).view;
  assert.equal(stage.phase, 'speech');
  assert.equal(stage.players.find(p => p.sheriff).seat, seat(sheriff));
  await endSpeeches();
  assert.equal(stage.phase, 'exile');
  const votersForWolf = [sheriff, ...players.filter(p => p !== sheriff).slice(0, 2)];
  const pendingView = (await read(wolfB)).view;
  await move(sheriff, stage.phaseId, { type: 'vote', target: seat(wolfA) });
  assert.deepEqual((await read(wolfB)).view, pendingView);
  await Promise.all(players.filter(p => p !== sheriff).map(p => move(p, stage.phaseId,
    { type: 'vote', target: seat(votersForWolf.includes(p) ? wolfA : citizen) })));
  stage = (await read(host)).view;
  const votes = stage.history.filter(e => e.kind === 'vote').at(-1).votes;
  const total = p => votes.filter(v => v.target === seat(p)).reduce((sum, v) => sum + v.weight, 0);
  assert.deepEqual([total(wolfA), total(citizen)], [3.5, 3]);
  assert.equal(stage.players[seat(wolfA) - 1].alive, false);
  await confirmDeath(wolfA);
  assert.equal(stage.phase, 'night');
  await move(wolfB, stage.phaseId, { type: 'wolfVote', target: seat(citizen) });
  await move(sheriff, stage.phaseId, { type: 'inspect', target: seat(wolfB) });
  assert.equal((await read(host)).view.phase, 'night');
  await nextDeadline();
  assert.deepEqual(stage.history.filter(e => e.kind === 'dawn').at(-1).deaths, [seat(citizen)]);
  await confirmDeath(citizen);
  assert.equal(stage.phase, 'speech');
  await endSpeeches();
  await Promise.all(stage.players.filter(p => p.alive)
    .map(p => move(bySeat(p.seat), stage.phaseId, { type: 'vote', target: seat(wolfB) })));
  stage = (await read(host)).view;
  await confirmDeath(wolfB);
  assert.equal(stage.phase, 'finished');
  assert.equal(stage.winner, 'village');
  assert.deepEqual(stage.players.map(p => p.role), players.map(p => p.view.me.role));
  assert.deepEqual((await read(citizen)).view.history, stage.history);
});
