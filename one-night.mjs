// One Night uses original identities for waking and final cards for victory.
// All night orders are sealed together. Only the server resolves their wake order.
export const ONE_NIGHT_ROLE_LABELS = Object.freeze({
  wolf: '狼人',
  seer: '预言家',
  robber: '强盗',
  troublemaker: '捣蛋鬼',
  drunk: '酒鬼',
  insomniac: '失眠者',
  minion: '爪牙',
  mason: '共济会成员',
  villager: '平民',
});
const label = (role) => ONE_NIGHT_ROLE_LABELS[role];
const centers = [-1, -2, -3];
const roleKeys = Object.keys(ONE_NIGHT_ROLE_LABELS);

function preset(size) {
  const roles = {
    wolf: size <= 10 ? 2 : Math.round(size / 4),
    seer: 1,
    robber: 1,
    troublemaker: 1,
    drunk: Number(size >= 6),
    insomniac: Number(size >= 7),
    minion: Number(size >= 8),
    mason: size >= 9 ? 2 : 0,
  };
  roles.villager =
    size + 3 - Object.values(roles).reduce((total, count) => total + count, 0);
  return {
    size,
    label: size + (size > 10 ? ' 人一夜狼 · 大桌扩展' : ' 人一夜狼'),
    roles,
    house: size > 10,
  };
}
export const ONE_NIGHT_PRESETS = Array.from({ length: 18 }, (_, index) =>
  preset(index + 3),
);

function ensure(ok, error) {
  if (!ok) throw new Error(error);
}
function integer(value, lo, hi, name) {
  ensure(
    Number.isInteger(value) && value >= lo && value <= hi,
    name + '须为 ' + lo + '–' + hi + ' 的整数',
  );
  return value;
}
export function normalizeOneNightConfig(input = {}) {
  ensure(
    input && typeof input === 'object' && !Array.isArray(input),
    '房间设置无效',
  );
  const size = integer(input.size ?? 5, 3, 20, '一夜狼人数');
  const cards = input.roles ?? ONE_NIGHT_PRESETS[size - 3].roles;
  ensure(
    cards &&
      typeof cards === 'object' &&
      !Array.isArray(cards) &&
      Object.keys(cards).every((key) => roleKeys.includes(key)),
    '一夜狼角色配置无效',
  );
  const maxWolf = size <= 10 ? 2 : Math.floor(size / 3);
  const maxVillager = size <= 10 ? 3 : size + 2;
  const max = { wolf: maxWolf, villager: maxVillager, mason: 2 };
  const roles = Object.fromEntries(
    roleKeys.map((role) => [
      role,
      integer(
        cards[role] ?? 0,
        role === 'wolf' ? 1 : 0,
        max[role] ?? 1,
        label(role),
      ),
    ]),
  );
  ensure(roles.mason !== 1, '共济会成员须成对加入');
  ensure(
    !roles.insomniac || roles.robber || roles.troublemaker,
    '加入失眠者时，请同时加入强盗或捣蛋鬼',
  );
  ensure(
    Object.values(roles).reduce((sum, count) => sum + count, 0) === size + 3,
    '一夜狼须配置玩家人数加三张牌，三张牌留在中央',
  );
  return {
    mode: 'oneNight',
    size,
    roles,
    sheriff: false,
    nightSeconds: integer(input.nightSeconds ?? 45, 10, 90, '夜间行动时间'),
    speechSeconds: integer(input.speechSeconds ?? 180, 15, 600, '全桌讨论时间'),
    voteSeconds: integer(input.voteSeconds ?? 20, 10, 90, '投票时间'),
  };
}

function change(room, phase, now, seconds) {
  room.phase = phase;
  room.phaseId++;
  room.deadline = seconds === undefined ? null : now + seconds * 1000;
}
function record(room, kind, text, details = {}) {
  room.history.push({ day: 1, kind, text, ...details });
}
function seatList(seats) {
  return seats.map((seat) => seat + ' 号').join('、');
}
function originalSeats(room, role) {
  return room.players
    .filter((player) => player.originalRole === role)
    .map((player) => player.seat);
}
function wolfTeam(role) {
  return role === 'wolf' || role === 'minion';
}

export function startOneNight(room, now, deck) {
  ensure(
    room.phase === 'lobby' && room.players.length === room.config.size,
    '等所有玩家入座后再开局',
  );
  ensure(deck.length === room.config.size + 3, '一夜狼牌组数量错误');
  const cards = deck.slice(0, room.players.length);
  room.oneNight = {
    cards,
    center: deck.slice(-3),
    orders: {},
    ready: {},
    votes: {},
    winnerText: null,
  };
  room.players.forEach((player, index) => {
    player.originalRole = player.role = cards[index];
  });
  const wolves = originalSeats(room, 'wolf');
  const masons = originalSeats(room, 'mason');
  for (const p of room.players) {
    if (p.originalRole === 'wolf') {
      const others = wolves.filter((seat) => seat !== p.seat);
      p.notes.push(
        others.length
          ? '睁眼时的狼队友为 ' + seatList(others)
          : '你是唯一睁眼的狼人，可以查看一张中央牌。',
      );
    }
    if (p.originalRole === 'minion')
      p.notes.push(
        wolves.length
          ? '睁眼时的狼人为 ' + seatList(wolves)
          : '本局没有狼人睁眼。',
      );
    if (p.originalRole === 'mason') {
      const other = masons.find((seat) => seat !== p.seat);
      p.notes.push(
        other
          ? '另一名睁眼的共济会成员为 ' + seatList([other])
          : '另一张共济会成员牌在中央。',
      );
    }
  }
  room.day = 1;
  change(room, 'onNight', now, room.config.nightSeconds);
  record(room, 'night', '天黑，三张牌留在中央。请各自查看起始身份并确认行动。');
}

function nightActions(room, p) {
  if (Object.hasOwn(room.oneNight.orders, p.seat)) return [];
  const others = room.players
    .filter((other) => other.seat !== p.seat)
    .map((other) => other.seat);
  const list = [];
  switch (p.originalRole) {
    case 'wolf':
      if (originalSeats(room, 'wolf').length === 1)
        list.push({
          type: 'onWolfCenter',
          label: '独狼查看一张中央牌',
          targets: centers.slice(),
        });
      break;
    case 'seer':
      list.push(
        { type: 'onSeeSeat', label: '查看另一人的牌', targets: others },
        {
          type: 'onSeeCenter',
          label: '查看两张中央牌',
          targets: centers.slice(),
          secondTargets: centers.slice(),
        },
      );
      break;
    case 'robber':
      list.push({
        type: 'onRob',
        label: '与另一人换牌并查看新牌',
        targets: others,
      });
      break;
    case 'troublemaker':
      list.push({
        type: 'onSwap',
        label: '互换另外两人的牌',
        targets: others,
        secondTargets: others.slice(),
      });
      break;
    case 'drunk':
      return [
        {
          type: 'onDrink',
          label: '与一张中央牌盲换',
          targets: centers.slice(),
        },
      ];
  }
  list.push({
    type: 'onReady',
    label: list.length ? '跳过本次技能' : '已看牌，准备好了',
  });
  return list;
}
function actionsFor(room, p) {
  const night = room.oneNight;
  if (room.phase === 'onNight') return nightActions(room, p);
  if (room.phase === 'onDiscussion' && !Object.hasOwn(night.ready, p.seat))
    return [{ type: 'onReady', label: '准备投票' }];
  if (room.phase === 'onVote' && !Object.hasOwn(night.votes, p.seat)) {
    const others = room.players
      .filter((other) => other.seat !== p.seat)
      .map((other) => other.seat);
    return [{ type: 'vote', label: '选择一名其他玩家', targets: others }];
  }
  return [];
}
function resolveNight(room, now) {
  const { cards, center, orders } = room.oneNight;
  const centerNote = (target) =>
    '中央 ' + -target + ' 号牌是' + label(center[-target - 1]);
  const wakeOrder = [
    'wolf',
    'seer',
    'robber',
    'troublemaker',
    'drunk',
    'insomniac',
  ];
  for (const role of wakeOrder) {
    for (const player of room.players.filter((p) => p.originalRole === role)) {
      const { type, target, target2 } = orders[player.seat] ?? {};
      const index = player.seat - 1;
      if (type === 'onSeeSeat')
        player.notes.push(
          target + ' 号当时的牌是' + label(cards[target - 1]) + '。',
        );
      if (type === 'onWolfCenter') player.notes.push(centerNote(target) + '。');
      if (type === 'onSeeCenter')
        player.notes.push(
          centerNote(target) + '，' + centerNote(target2) + '。',
        );
      if (type === 'onRob') {
        [cards[index], cards[target - 1]] = [cards[target - 1], cards[index]];
        player.notes.push(
          '你与 ' +
            target +
            ' 号换牌，当时看到手中的牌是' +
            label(cards[index]) +
            '。',
        );
      }
      if (type === 'onSwap') {
        [cards[target - 1], cards[target2 - 1]] = [
          cards[target2 - 1],
          cards[target - 1],
        ];
        player.notes.push(
          '你互换了 ' + seatList([target, target2]) + ' 的牌。',
        );
      }
      if (role === 'drunk') {
        // The Drunk must swap, even when their device disconnects before confirming.
        const position = type === 'onDrink' ? -target - 1 : 0;
        [cards[index], center[position]] = [center[position], cards[index]];
        player.notes.push(
          (type === 'onDrink' ? '你' : '超时后按本桌约定，你') +
            '与中央 ' +
            (position + 1) +
            ' 号牌盲换。',
        );
      }
      if (role === 'insomniac')
        player.notes.push(
          '夜末你看到自己座位上的牌是' + label(cards[index]) + '。',
        );
    }
  }
  change(room, 'onDiscussion', now, room.config.speechSeconds);
  record(room, 'dawn', '天亮，开始全桌讨论。');
}
function beginVote(room, now) {
  change(room, 'onVote', now, room.config.voteSeconds);
  record(room, 'voting', '讨论结束，每人投给一名其他玩家。');
}
function finish(room, now) {
  const night = room.oneNight;
  const votes = room.players.map(({ seat }) => ({
    voter: seat,
    target: night.votes[seat] ?? 0,
    weight: 1,
    timedOut: !Object.hasOwn(night.votes, seat),
  }));
  const totals = Array(room.players.length).fill(0);
  for (const { target } of votes) if (target) totals[target - 1]++;
  const maximum = Math.max(...totals);
  const deaths = room.players
    .filter(({ seat }) => maximum > 1 && totals[seat - 1] === maximum)
    .map((p) => p.seat);
  for (const p of room.players) {
    p.role = night.cards[p.seat - 1];
    p.alive = !deaths.includes(p.seat);
  }
  const wolves = room.players.filter((p) => p.role === 'wolf');
  const minion = room.players.find((p) => p.role === 'minion');
  if (wolves.some((p) => !p.alive) || (!wolves.length && !deaths.length)) {
    room.winner = 'village';
    night.winnerText = wolves.length
      ? '村庄阵营获胜，有狼人出局。'
      : '座位中没有狼人且无人出局，村庄阵营获胜。';
  } else if (wolves.length) {
    room.winner = 'wolf';
    night.winnerText = '狼人阵营获胜，座位中的狼人全部存活。';
  } else if (minion && deaths.some((seat) => seat !== minion.seat)) {
    room.winner = 'wolf';
    night.winnerText = '座位中没有狼人，有其他玩家出局，爪牙独自获胜。';
  } else {
    room.winner = 'none';
    night.winnerText = '座位中没有狼人，本局无人获胜。';
  }
  record(room, 'vote', '最终投票，最高得票为 ' + maximum + ' 票。', { votes });
  record(
    room,
    'exile',
    deaths.length
      ? seatList(deaths) + ' 出局。'
      : '无人获得两票，本局无人出局。',
    { deaths },
  );
  record(room, 'finish', night.winnerText);
  const reveal = room.players.map(
    (p) => p.seat + ' 号 ' + label(p.originalRole) + ' → ' + label(p.role),
  );
  record(
    room,
    'reveal',
    '起始 → 最终身份：' +
      reveal.join('；') +
      '。最终中央牌（1–3）：' +
      night.center.map(label).join('、') +
      '。',
  );
  change(room, 'finished', now);
}

export function tickOneNight(room, now = Date.now()) {
  if (room.deadline === null || room.deadline > now) return false;
  switch (room.phase) {
    case 'onNight':
      resolveNight(room, now);
      return true;
    case 'onDiscussion':
      beginVote(room, now);
      return true;
    case 'onVote':
      finish(room, now);
      return true;
    default:
      return false;
  }
}
export function actOneNight(room, player, action, now = Date.now()) {
  ensure(
    room.deadline === null || now < room.deadline,
    '操作时间已结束，请刷新',
  );
  const allowed = actionsFor(room, player).find(
    (candidate) => candidate.type === action.type,
  );
  ensure(allowed, '当前不能执行此操作');
  if (allowed.targets)
    ensure(allowed.targets.includes(action.target), '请选择有效的玩家或中央牌');
  if (allowed.secondTargets)
    ensure(
      allowed.secondTargets.includes(action.target2) &&
        action.target !== action.target2,
      '请选择两个不同的目标',
    );
  const state = room.oneNight;
  if (room.phase === 'onNight') {
    const order = { type: action.type };
    if (allowed.targets) order.target = action.target;
    if (allowed.secondTargets) order.target2 = action.target2;
    state.orders[player.seat] = order;
    if (Object.keys(state.orders).length === room.players.length)
      resolveNight(room, now);
  } else if (room.phase === 'onDiscussion') {
    state.ready[player.seat] = true;
    if (Object.keys(state.ready).length === room.players.length)
      beginVote(room, now);
  } else {
    state.votes[player.seat] = action.target;
    if (Object.keys(state.votes).length === room.players.length)
      finish(room, now);
  }
}
export function viewOneNight(room, player, now = Date.now()) {
  const night = room.oneNight;
  const done = room.phase === 'finished';
  const order = room.phase === 'onNight' && night.orders[player.seat];
  let selection = {};
  if (order)
    selection = {
      [order.type]: order.target ?? true,
      ...(order.target2 ? { target2: order.target2 } : {}),
    };
  if (room.phase === 'onDiscussion' && night.ready[player.seat])
    selection = { onReady: true };
  if (room.phase === 'onVote' && night.votes[player.seat])
    selection = { vote: night.votes[player.seat] };
  return {
    code: room.code,
    config: structuredClone(room.config),
    phase: room.phase,
    phaseId: room.phaseId,
    day: 1,
    deadline: room.deadline,
    serverNow: now,
    hostSeat: room.players.find((p) => p.id === room.hostId).seat,
    players: room.players.map((p) => ({
      seat: p.seat,
      name: p.name,
      alive: p.alive,
      sheriff: false,
      ...(done ? { originalRole: p.originalRole, role: p.role } : {}),
    })),
    me: {
      seat: player.seat,
      isHost: player.id === room.hostId,
      alive: player.alive,
      role: player.role,
      originalRole: player.originalRole,
      notes: player.notes.slice(),
      wolves: [],
      wolfVotes: [],
      signals: [],
      ...(done
        ? {
            won:
              room.winner !== 'none' &&
              wolfTeam(player.role) === (room.winner === 'wolf'),
          }
        : {}),
    },
    round: 1,
    speaker: null,
    candidates: [],
    history: structuredClone(room.history),
    winner: room.winner,
    ...(done
      ? { winnerText: night.winnerText, centerCards: night.center.slice() }
      : {}),
    actions: actionsFor(room, player),
    selection,
  };
}
