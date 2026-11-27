import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ONE_NIGHT_PRESETS,
  ONE_NIGHT_ROLE_LABELS,
  actOneNight,
  normalizeOneNightConfig,
  startOneNight,
  tickOneNight,
  viewOneNight,
} from './one-night.mjs';

const now = 1000;
function deal(deck) {
  const size = deck.length - 3;
  const roles = {};
  for (const role of deck) roles[role] = (roles[role] ?? 0) + 1;
  const room = {
    config: normalizeOneNightConfig({ size, roles }),
    players: [],
    phase: 'lobby',
    phaseId: 0,
    day: 0,
    deadline: null,
    code: '135790',
    hostId: 'private-1',
    history: [],
    winner: null,
  };
  for (let seat = 1; seat <= size; seat++)
    room.players.push({
      id: 'private-' + seat,
      seat,
      name: seat + '号玩家',
      notes: [],
      role: null,
      alive: true,
    });
  startOneNight(room, now, deck);
  return room;
}
const perspective = (room, seat) =>
  viewOneNight(room, room.players[seat - 1], now);
const move = (room, seat, type, target, target2) =>
  actOneNight(room, room.players[seat - 1], { type, target, target2 }, now);
const fastForward = (room) =>
  assert.equal(tickOneNight(room, room.deadline), true);
const deaths = (room) =>
  room.history.find((entry) => entry.kind === 'exile').deaths;

function finishWith(room, ballots) {
  while (room.phase !== 'onVote') fastForward(room);
  ballots.forEach((target, i) => move(room, i + 1, 'vote', target));
  if (room.phase !== 'finished') fastForward(room);
  assert.equal(room.phase, 'finished');
  return room;
}

test('all 3–20 one-night presets use three center cards and complete after one night, discussion, vote', () => {
  assert.equal(ONE_NIGHT_PRESETS.length, 18);
  for (const { size, roles, house } of ONE_NIGHT_PRESETS) {
    assert.equal(house, size > 10);
    assert.equal(normalizeOneNightConfig({ size }).sheriff, false);
    const deck = Object.entries(roles).flatMap(([role, count]) =>
      Array(count).fill(role),
    );
    assert.equal(deck.length, size + 3);
    const room = deal(deck);
    assert.equal(perspective(room, 1).centerCards, undefined);
    assert.equal(
      perspective(room, 1).actions.some((a) => a.type === 'wolfVote'),
      false,
    );
    const publicProjection = perspective(room, size);
    assert.ok(
      publicProjection.players.every(
        (p) => !('id' in p) && !('role' in p) && !('originalRole' in p),
      ),
    );
    assert.doesNotMatch(JSON.stringify(publicProjection), /private-\d+/);
    fastForward(room);
    assert.equal(room.phase, 'onDiscussion');
    fastForward(room);
    assert.equal(room.phase, 'onVote');
    fastForward(room);
    assert.equal(room.phase, 'finished');
    assert.equal(room.day, 1);
    assert.equal(room.deadline, null);
    assert.equal(perspective(room, 1).centerCards.length, 3);
    const ballot = room.history.find((entry) => entry.kind === 'vote').votes;
    assert.equal(ballot.length, size);
    assert.ok(
      ballot.every((v) => v.target === 0 && v.timedOut && v.weight === 1),
    );
    assert.equal(tickOneNight(room, 999999999), false);
  }
});

test('custom configs enforce physical base quantities, expanded quantities and role pairs', () => {
  for (const size of [2, 21, '10'])
    assert.throws(() => normalizeOneNightConfig({ size }));
  for (const roles of [
    { wolf: 2, villager: 4 },
    { wolf: 3, villager: 3 },
    { wolf: 1, mason: 1, villager: 2, robber: 1, seer: 1 },
    { wolf: 2, seer: 2, mason: 2 },
    { wolf: 2, seer: 1 },
    { wolf: 2, villager: 3, witch: 1 },
    { wolf: 2, insomniac: 1, villager: 3 },
  ])
    assert.throws(() => normalizeOneNightConfig({ size: 3, roles }));
  assert.throws(() =>
    normalizeOneNightConfig({ size: 11, roles: { wolf: 4, villager: 10 } }),
  );
  const twenty = normalizeOneNightConfig({
    size: 20,
    roles: { wolf: 5, villager: 16, robber: 1, insomniac: 1 },
  });
  assert.equal(twenty.roles.villager, 16);
  assert.equal(
    Object.keys(twenty.roles).length,
    Object.keys(ONE_NIGHT_ROLE_LABELS).length,
  );
});

const fullDeck = [
  'wolf',
  'seer',
  'robber',
  'troublemaker',
  'drunk',
  'insomniac',
  'minion',
  'mason',
  'mason',
  'villager',
  'villager',
  'wolf',
  'villager',
];
test('sealed simultaneous orders resolve in edition order; final cards decide teams', () => {
  const room = deal(fullDeck);
  assert.match(perspective(room, 7).me.notes.join(' '), /狼人为 1 号/);
  assert.match(perspective(room, 8).me.notes.join(' '), /9 号/);
  assert.match(perspective(room, 1).me.notes.join(' '), /唯一/);
  assert.doesNotMatch(perspective(room, 1).me.notes.join(' '), /爪牙/);
  const passive = perspective(room, 10);
  move(room, 5, 'onDrink', -2);
  move(room, 4, 'onSwap', 3, 6);
  move(room, 3, 'onRob', 1);
  move(room, 2, 'onSeeSeat', 3);
  move(room, 1, 'onWolfCenter', -2);
  assert.deepEqual(perspective(room, 10), passive);
  for (const seat of [6, 7, 8, 9, 10]) move(room, seat, 'onReady');
  assert.equal(room.phase, 'onDiscussion');
  assert.match(perspective(room, 1).me.notes.join(' '), /中央 2 号牌是狼人/);
  assert.match(perspective(room, 2).me.notes.join(' '), /3 号当时的牌是强盗/);
  assert.match(
    perspective(room, 3).me.notes.join(' '),
    /当时看到手中的牌是狼人/,
  );
  assert.equal(perspective(room, 5).me.role, 'drunk');
  assert.doesNotMatch(perspective(room, 5).me.notes.join(' '), /狼人/);
  assert.match(perspective(room, 6).me.notes.join(' '), /自己座位上的牌是狼人/);
  assert.equal(perspective(room, 6).me.role, 'insomniac');
  assert.equal(
    perspective(room, 4).me.notes.some((note) => note.includes('狼人')),
    false,
  );
  const restored = JSON.parse(JSON.stringify(room));
  for (let seat = 1; seat <= 10; seat++)
    assert.deepEqual(perspective(restored, seat), perspective(room, seat));
  for (let seat = 1; seat <= 10; seat++) move(restored, seat, 'onReady');
  assert.equal(restored.phase, 'onVote');
  for (let seat = 1; seat <= 10; seat++)
    move(restored, seat, 'vote', seat === 6 ? 5 : 6);
  const final = perspective(restored, 1);
  assert.equal(final.winner, 'village');
  assert.deepEqual(deaths(restored), [6]);
  assert.deepEqual(final.centerCards, ['villager', 'drunk', 'villager']);
  assert.deepEqual(
    final.players.map((p) => p.role),
    [
      'robber',
      'seer',
      'insomniac',
      'troublemaker',
      'wolf',
      'wolf',
      'minion',
      'mason',
      'mason',
      'villager',
    ],
  );
  assert.equal(final.players[0].originalRole, 'wolf');
  assert.equal(final.me.won, true);
  assert.equal(perspective(restored, 5).me.won, false);
  assert.equal(perspective(restored, 7).me.won, false);
  assert.equal(restored.history.filter((e) => e.kind === 'vote').length, 1);
});

test('ability validation, private center peeks, mandatory blind swaps and vote secrecy survive timeouts', () => {
  const room = deal(fullDeck);
  const initial = JSON.stringify(room);
  for (const [seat, type, first, second] of [
    [4, 'onSwap', 4, 6],
    [4, 'onSwap', 1, 1],
    [2, 'onSeeSeat', 2],
    [2, 'onSeeCenter', -1, -1],
    [1, 'onWolfCenter', 2],
    [4, 'onSeeSeat', 2],
    [5, 'onReady'],
    [10, 'onRob', 1],
  ])
    assert.throws(() => move(room, seat, type, first, second));
  assert.equal(JSON.stringify(room), initial);
  move(room, 2, 'onSeeCenter', -1, -2);
  assert.throws(() => move(room, 2, 'onSeeSeat', 3));
  assert.throws(() =>
    actOneNight(room, room.players[0], { type: 'onReady' }, room.deadline),
  );
  const before = room.deadline;
  assert.equal(tickOneNight(room, before - 1), false);
  fastForward(room);
  assert.match(
    perspective(room, 2).me.notes.join(' '),
    /中央 1 号牌是平民，中央 2 号牌是狼人/,
  );
  assert.match(
    perspective(room, 5).me.notes.join(' '),
    /超时.*中央 1 号牌盲换/,
  );
  assert.deepEqual(perspective(room, 10).me.notes, []);
  fastForward(room);
  const guest = perspective(room, 10);
  assert.throws(() => move(room, 1, 'vote', 1));
  assert.throws(() => move(room, 1, 'vote', 0));
  move(room, 1, 'vote', 3);
  assert.deepEqual(perspective(room, 10), guest);
  assert.throws(() => move(room, 1, 'vote', 4));
  fastForward(room);
  assert.deepEqual(deaths(room), []);
  assert.equal(room.winner, 'wolf');
  const ballot = room.history.find((e) => e.kind === 'vote').votes;
  assert.deepEqual(ballot[0], {
    voter: 1,
    target: 3,
    weight: 1,
    timedOut: false,
  });
  assert.ok(ballot.slice(1).every((b) => b.timedOut && b.target === 0));
});

test('highest multi-vote ties eliminate all tied players with no runoff', () => {
  const room = deal([
    'wolf',
    'villager',
    'seer',
    'troublemaker',
    'wolf',
    'robber',
    'villager',
  ]);
  finishWith(room, [2, 1, 1, 2]);
  assert.deepEqual(deaths(room), [1, 2]);
  assert.equal(room.winner, 'village');
});

test('one vote each causes no deaths; the seated Minion has its own no-wolf condition', () => {
  const deck = [
    'minion',
    'robber',
    'troublemaker',
    'villager',
    'wolf',
    'wolf',
    'seer',
  ];
  for (const [ballots, expectedDeaths, winner, minionWon] of [
    [[2, 3, 4, 1], [], 'village', false],
    [[2, 1, 1, 1], [1], 'none', false],
    [[2, 3, 2, 2], [2], 'wolf', true],
    [[2, 1, 1, 2], [1, 2], 'wolf', true],
  ]) {
    const room = finishWith(deal(deck), ballots);
    assert.deepEqual(deaths(room), expectedDeaths);
    assert.equal(room.winner, winner);
    assert.equal(perspective(room, 1).me.won, minionWon);
  }
  const nobody = finishWith(
    deal(['villager', 'robber', 'troublemaker', 'wolf', 'wolf', 'seer']),
    [2, 1, 1],
  );
  assert.equal(nobody.winner, 'none');
  assert.ok(nobody.players.every((p) => !perspective(nobody, p.seat).me.won));
});

test('multiple waking wolves know partners and cannot peek at a center card', () => {
  const room = deal([
    'wolf',
    'wolf',
    'seer',
    'troublemaker',
    'robber',
    'villager',
  ]);
  const wolf = perspective(room, 1);
  assert.match(wolf.me.notes.join(' '), /2 号/);
  assert.ok(!wolf.actions.some((a) => a.type === 'onWolfCenter'));
  assert.throws(() => move(room, 1, 'onWolfCenter', -1));
  assert.deepEqual(perspective(room, 3).me.notes, []);
});
