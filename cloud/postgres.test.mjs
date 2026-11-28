import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const connection = process.env.MOON_TEST_DATABASE_URL;

// The URL names a local maintenance database. Each run creates a dedicated test
// database, applies the shipped schema, and drops only the database it created.
test('two cloud instances handle concurrent twenty-player tables on PostgreSQL', {
  skip: connection ? false : 'Set MOON_TEST_DATABASE_URL to run against local PostgreSQL',
}, async t => {
  const source = new URL(connection);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(source.hostname),
    'Use a local PostgreSQL test server with permission to create a temporary database.');
  const { default: postgres } = await import('postgres');
  const { makeHandler } = await import('../api/table.js');
  const options = { max: 1, prepare: false, connect_timeout: 5 };
  const admin = postgres(source.href, options);
  const dbName = 'moon_table_test_' + randomUUID().replaceAll('-', '');
  source.pathname = '/' + dbName;
  const sessions = [postgres(source.href, options), postgres(source.href, options)];
  let created = false;
  t.after(async () => {
    try {
      await Promise.all(sessions.map(session => session.end()));
      if (created) await admin`DROP DATABASE ${admin(dbName)}`;
    } finally { await admin.end(); }
  });
  await admin`CREATE DATABASE ${admin(dbName)}`;
  created = true;
  const [db, peer] = sessions;
  await db.file(fileURLToPath(new URL('./schema.sql', import.meta.url)));
  const pids = await Promise.all(sessions.map(session => session`SELECT pg_backend_pid() AS pid`));
  assert.notEqual(pids[0][0].pid, pids[1][0].pid);

  const handlers = sessions.map(session => makeHandler(() => session));
  const origin = 'https://moon-table.test';
  async function request(instance, route, { body, token, status = 200 } = {}) {
    const url = instance === 0 ? origin + '/api/' + route : origin + '/api/table?route=' + encodeURIComponent(route);
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await handlers[instance](new Request(url, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    }));
    const packet = await response.json();
    assert.equal(response.status, status, route + ' ' + (packet.error || ''));
    return packet;
  }
  const submit = (instance, seat, phaseId, action, status = 200) => request(instance, 'rooms/' + seat.code + '/actions', {
    token: seat.token, body: { phaseId, requestId: randomUUID(), ...action }, status,
  });
  const read = (instance, seat, status = 200) => request(instance, 'rooms/' + seat.code, { token: seat.token, status });

  async function fill(mode) {
    const body = { name: '房主', entryKey: randomUUID(), config: { mode, size: 20, nightSeconds: 90, voteSeconds: 90 } };
    const [host, duplicateHost] = await Promise.all([0, 1].map(i => request(i, 'rooms', { body, status: 201 })));
    assert.equal(host.code, duplicateHost.code);
    assert.equal(host.token, duplicateHost.token);
    const join = (i, body, status = 200) => request(i, 'rooms/' + host.code + '/join', { body, status });
    const guests = Array.from({ length: 19 }, (_, i) => ({ name: '玩家' + (i + 2), entryKey: randomUUID() }));
    const arrivals = await Promise.all([...guests.map((guest, i) => join(i % 2, guest)), join(1, guests[0])]);
    assert.equal(arrivals.at(-1).token, arrivals[0].token);
    const seats = [host, ...arrivals.slice(0, 19)].sort((a, b) => a.view.me.seat - b.view.me.seat);
    assert.deepEqual(seats.map(s => s.view.me.seat), Array.from({ length: 20 }, (_, i) => i + 1));
    assert.equal(new Set(seats.map(s => s.token)).size, 20);
    await join(1, { name: '第二十一人' }, 400);
    const start = { type: 'start', requestId: randomUUID() };
    await submit(0, host, host.view.phaseId, start, 400);
    const confirm = { type: 'ready', rulesRead: true, requestId: randomUUID() };
    await Promise.all([
      ...seats.slice(1).map((seat, i) => submit(i % 2, seat, host.view.phaseId, confirm)),
      submit(1, seats[1], host.view.phaseId, confirm),
    ]);
    const waiting = (await read(1, host)).view;
    assert.equal(waiting.me.ready, false);
    assert.ok(waiting.players.slice(1).every(player => player.ready));
    await submit(1, host, host.view.phaseId, start, 400);
    await submit(0, host, host.view.phaseId, confirm);
    const [first, replay] = await Promise.all([0, 1].map(i => submit(i, host, host.view.phaseId, start)));
    assert.equal(first.view.phaseId, replay.view.phaseId);
    const snapshots = await Promise.all(seats.map((seat, i) => read(i % 2, seat)));
    assert.ok(snapshots.every(p => p.view.players.every(s => !('id' in s) && !('role' in s))));
    return { host, seats, snapshots };
  }

  const night = await fill('oneNight');
  let phaseId = night.snapshots[0].view.phaseId;
  await Promise.all(night.snapshots.map(({ view }, i) => {
    const ready = view.actions.find(a => a.type === 'onReady');
    const action = ready ? { type: 'onReady' } : { type: 'onDrink', target: -1 };
    return submit(i % 2, night.seats[i], phaseId, action);
  }));
  const discussion = (await read(1, night.host)).view;
  assert.equal(discussion.phase, 'onDiscussion');
  await db`UPDATE moon_table_private.rooms SET state = jsonb_set(state, '{deadline}', '1') WHERE code = ${night.host.code}`;
  await submit(0, night.host, discussion.phaseId, { type: 'onReady' }, 409);
  const voting = (await read(1, night.host)).view;
  assert.equal(voting.phase, 'onVote');
  assert.equal(voting.phaseId, discussion.phaseId + 1);
  phaseId = voting.phaseId;
  const firstVote = { type: 'vote', target: 2, requestId: randomUUID() };
  await Promise.all([0, 1].map(i => submit(i, night.host, phaseId, firstVote)));
  const bystander = (await read(1, night.seats[1])).view;
  assert.deepEqual(bystander.selection, {});
  assert.ok(bystander.history.every(e => !e.votes));
  await Promise.all(night.seats.slice(1).map((seat, i) => submit(i % 2, seat, phaseId, { type: 'vote', target: 1 })));
  const final = (await submit(1, night.host, phaseId, firstVote)).view;
  assert.equal(final.phase, 'finished');
  const ballots = final.history.filter(e => e.votes);
  assert.equal(ballots.length, 1);
  assert.deepEqual(ballots[0].votes.map(v => v.target), [2, ...Array(19).fill(1)]);
  assert.ok(ballots[0].votes.every(v => !v.timedOut));
  const [storedReceipt] = await peer`SELECT count(*)::int AS count FROM moon_table_private.actions
    WHERE room_code = ${night.host.code} AND request_id = ${firstVote.requestId}`;
  assert.equal(storedReceipt.count, 1);
  const reconnected = (await read(0, night.seats[19])).view;
  assert.deepEqual(reconnected.players, final.players);
  assert.deepEqual(reconnected.history, final.history);
  assert.equal(reconnected.me.seat, 20);

  await db`UPDATE moon_table_private.rooms SET expires_at = now() - interval '1 second' WHERE code = ${night.host.code}`;
  await read(1, night.host, 404);
  const classic = await fill('classic');
  const [expiredActions] = await peer`SELECT count(*)::int AS count FROM moon_table_private.actions WHERE room_code = ${night.host.code}`;
  assert.equal(expiredActions.count, 0);
  const wolves = classic.snapshots.flatMap((p, i) => p.view.me.role === 'wolf' ? [i] : []);
  assert.equal(wolves.length, 6);
  const citizen = classic.snapshots.findIndex(p => p.view.me.role === 'villager');
  const citizenUrl = origin + '/api/rooms/' + classic.host.code;
  const citizenHeaders = { Authorization: 'Bearer ' + classic.seats[citizen].token };
  const citizenBefore = await handlers[0](new Request(citizenUrl, { headers: citizenHeaders }));
  const unchangedTag = citizenBefore.headers.get('etag');
  assert.ok(unchangedTag);
  const signal = { type: 'signal', signal: '建议刀', target: citizen + 1, requestId: randomUUID() };
  await Promise.all([0, 1].map(i => submit(i, classic.seats[wolves[0]], classic.snapshots[0].view.phaseId, signal)));
  assert.equal((await read(1, classic.seats[wolves[1]])).view.me.signals.length, 1);
  assert.deepEqual((await read(0, classic.seats[citizen])).view.me.signals, []);
  const conditional = await handlers[1](new Request(citizenUrl, {
    headers: { ...citizenHeaders, 'If-None-Match': unchangedTag },
  }));
  assert.equal(conditional.status, 304);
  assert.equal(await conditional.text(), '');
  assert.ok(Number(conditional.headers.get('x-moon-time')) > 0);
});
