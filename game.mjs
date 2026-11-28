import { isDeepStrictEqual } from 'node:util';
import {
  actOneNight,
  normalizeOneNightConfig,
  startOneNight,
  tickOneNight,
  viewOneNight,
} from './one-night.mjs';
export { ONE_NIGHT_PRESETS, ONE_NIGHT_ROLE_LABELS } from './one-night.mjs';

export const ROLE_LABELS = Object.freeze({
  wolf: '狼人',
  seer: '预言家',
  witch: '女巫',
  hunter: '猎人',
  guard: '守卫',
  villager: '平民',
});
export const WOLF_SIGNALS = Object.freeze([
  '上警',
  '跳预',
  '倒钩',
  '对跳',
  '自刀',
  '建议刀',
  '同意',
  '改刀',
]);
const roleKeys = Object.keys(ROLE_LABELS);
const recommended = [
  [6, '六人预猎速玩', 2, 1, 0, 1, 0, 2],
  [7, '七人预女', 2, 1, 1, 0, 0, 3],
  [8, '八人预女猎', 2, 1, 1, 1, 0, 3],
  [9, '九人标准', 3, 1, 1, 1, 0, 3],
  [10, '十人预女猎', 3, 1, 1, 1, 0, 4],
  [11, '十一人守卫', 3, 1, 1, 1, 1, 4],
  [12, '十二人预女猎守', 4, 1, 1, 1, 1, 4],
];
// Larger tables use the same four distinct powers; add a wolf per three seats.
for (let size = 13; size <= 20; size++) {
  const wolves = Math.floor(size / 3);
  recommended.push([size, `${size} 人预女猎守`, wolves, 1, 1, 1, 1, size - wolves - 4]);
}
export const PRESETS = recommended.map(([size, label, ...counts]) => ({
  size,
  label,
  roles: Object.fromEntries(
    roleKeys.map((role, index) => [role, counts[index]]),
  ),
}));

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}
function integer(value, min, max, label) {
  ensure(
    Number.isInteger(value) && value >= min && value <= max,
    `${label}须为 ${min}–${max} 的整数`,
  );
  return value;
}
export function normalizeConfig(input = {}) {
  ensure(input && typeof input === 'object' && !Array.isArray(input), '房间设置无效');
  if (input.mode === 'oneNight') return normalizeOneNightConfig(input);
  ensure(input.mode === undefined || input.mode === 'classic', '游戏模式无效');
  const size = integer(input.size ?? 9, 6, 20, '人数');
  const counts =
    input.roles ?? PRESETS.find((preset) => preset.size === size).roles;
  ensure(
    counts &&
      typeof counts === 'object' &&
      Object.keys(counts).every((key) => roleKeys.includes(key)),
    '角色配置无效',
  );
  const roles = Object.fromEntries(
    roleKeys.map((key) => [
      key,
      integer(
        counts[key] ?? 0,
        0,
        ['wolf', 'villager'].includes(key) ? size : 1,
        ROLE_LABELS[key],
      ),
    ]),
  );
  ensure(
    Object.values(roles).reduce((sum, count) => sum + count, 0) === size,
    '角色数量之和必须等于人数',
  );
  ensure(
    roles.wolf > 0 &&
      roles.wolf * 2 < size &&
      roles.villager > 0 &&
      roles.wolf + roles.villager < size,
    '至少需要一名狼人、一名平民和一名神职，狼人须少于半数',
  );
  const sheriff = input.sheriff ?? true;
  ensure(typeof sheriff === 'boolean', '警长设置无效');
  return {
    mode: 'classic',
    size,
    roles,
    sheriff,
    speechSeconds: integer(input.speechSeconds ?? 45, 15, 180, '发言时间'),
    nightSeconds: integer(input.nightSeconds ?? 25, 10, 90, '夜间操作时间'),
    voteSeconds: integer(input.voteSeconds ?? 20, 10, 90, '投票时间'),
  };
}
function newPlayer(id, name, seat) {
  ensure(typeof id === 'string' && id.length > 0, '玩家凭证无效');
  ensure(
    typeof name === 'string' &&
      name.trim().length > 0 &&
      [...name.trim()].length <= 20,
    '昵称限 1–20 个字',
  );
  return {
    id,
    name: name.trim(),
    seat,
    role: null,
    alive: true,
    notes: [],
    antidote: false,
    poison: false,
    lastGuard: 0,
  };
}
export function createRoom({ code, config, hostId, name }, now = Date.now()) {
  return {
    code,
    config: normalizeConfig(config),
    hostId,
    players: [newPlayer(hostId, name, 1)],
    phase: 'lobby',
    phaseId: 0,
    day: 0,
    deadline: null,
    createdAt: now,
    history: [],
    sheriff: 0,
    winner: null,
    night: null,
    election: null,
    speech: null,
    ballot: null,
    aftermath: null,
    hunterRevealed: false,
  };
}
export function joinRoom(room, { id, name }) {
  const existing = room.players.find((player) => player.id === id);
  if (existing) return existing.seat;
  ensure(room.phase === 'lobby', '游戏已经开始');
  ensure(room.players.length < room.config.size, '房间已满');
  const player = newPlayer(id, name, room.players.length + 1);
  room.players.push(player);
  return player.seat;
}
function playerAt(room, seat) {
  return room.players[seat - 1];
}
function living(room) {
  return room.players.filter((player) => player.alive);
}
function seats(players) {
  return players.map((player) => player.seat);
}
function change(room, phase, now, seconds = null) {
  room.phase = phase;
  room.phaseId++;
  room.deadline = seconds === null ? null : now + seconds * 1000;
}
function record(room, kind, text, data = {}) {
  room.history.push({ day: room.day, kind, text, ...data });
}
function seatText(seat) {
  return `${seat} 号`;
}
function seatList(list) {
  return list.map(seatText).join('、');
}
function randomBelow(limit) {
  const word = new Uint32Array(1);
  const bound = 0x100000000 - (0x100000000 % limit);
  do {
    crypto.getRandomValues(word);
  } while (word[0] >= bound);
  return word[0] % limit;
}
function everyoneReady(room) {
  return room.players.length === room.config.size &&
    room.players.every(player => player.readyForPhase === room.phaseId);
}
function start(room, now) {
  ensure(room.players.length === room.config.size, '等所有玩家入座后再开局');
  ensure(everyoneReady(room), '等所有玩家确认准备后再开局');
  const deck = Object.entries(room.config.roles).flatMap(([role, count]) =>
    Array(count).fill(role),
  );
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  if (room.config.mode === 'oneNight') return startOneNight(room, now, deck);
  room.players.forEach((player, i) => {
    player.role = deck[i];
    player.antidote = player.poison = deck[i] === 'witch';
  });
  beginNight(room, now);
}
function beginNight(room, now) {
  room.day++;
  room.election = room.speech = room.ballot = room.aftermath = null;
  room.night = {
    decisions: {},
    signals: [],
    kill: 0,
    guard: 0,
    save: 0,
    poison: 0,
  };
  change(room, 'night', now, room.config.nightSeconds);
  record(room, 'night', `第 ${room.day} 夜，天黑请闭眼`);
}
function leaders(votes) {
  const totals = new Map();
  for (const { target, weight } of votes)
    if (target > 0) totals.set(target, (totals.get(target) ?? 0) + weight);
  const highest = Math.max(0, ...totals.values());
  return [...totals.entries()]
    .filter(([, count]) => count === highest)
    .map(([target]) => target)
    .sort((a, b) => a - b);
}
function nightActors(room) {
  return living(room).filter((p) => ['wolf', 'seer', 'guard'].includes(p.role));
}
function resolveNightChoices(room, now) {
  const night = room.night;
  const votes = [];
  for (const player of nightActors(room)) {
    const choice = night.decisions[player.seat] ?? 0;
    if (player.role === 'wolf') votes.push({ target: choice, weight: 1 });
    if (player.role === 'guard') player.lastGuard = night.guard = choice;
  }
  const top = leaders(votes);
  night.kill = top.length === 1 ? top[0] : 0;
  if (room.config.roles.witch)
    change(room, 'witch', now, room.config.nightSeconds);
  else finishNight(room, now);
}
function finishNight(room, now) {
  if (room.day === 1 && room.config.sheriff) {
    room.election = { original: [], active: [], responses: {}, round: 1 };
    change(room, 'candidacy', now, room.config.voteSeconds);
  } else dawn(room, now);
}
function dawn(room, now) {
  const { kill, guard, save, poison } = room.night;
  const protectedOnce = kill > 0 && (guard === kill) !== (save === kill);
  const casualties = [
    ...new Set([kill && !protectedOnce ? kill : 0, poison].filter(Boolean)),
  ].sort((a, b) => a - b);
  record(
    room,
    'dawn',
    casualties.length
      ? `天亮了，昨夜 ${seatList(casualties)} 出局`
      : '天亮了，昨夜平安',
    { deaths: casualties },
  );
  afterDeaths(room, casualties, 'day', now, poison);
}
function checkWin(room, now) {
  const alive = living(room);
  let winner;
  if (!alive.some((p) => p.role === 'wolf')) winner = 'village';
  else if (
    !alive.some((p) => p.role === 'villager') ||
    !alive.some((p) => !['wolf', 'villager'].includes(p.role))
  )
    winner = 'wolf';
  if (!winner) return false;
  room.winner = winner;
  change(room, 'finished', now);
  record(
    room,
    'finish',
    winner === 'wolf' ? '狼人阵营屠边获胜' : '所有狼人出局，好人阵营获胜',
  );
  return true;
}
function afterDeaths(room, deaths, next, now, poison = 0) {
  for (const seat of deaths) playerAt(room, seat).alive = false;
  room.aftermath = { deaths, confirmations: {}, poison, next };
  if (deaths.length && room.config.roles.hunter && !room.hunterRevealed) {
    change(room, 'hunter', now, Math.min(room.config.voteSeconds, 15));
  } else finishDeaths(room, now);
}
function finishDeaths(room, now) {
  if (checkWin(room, now)) return;
  if (room.sheriff && !playerAt(room, room.sheriff).alive)
    change(room, 'transfer', now, room.config.voteSeconds);
  else resumeAfterDeaths(room, now);
}
function resumeAfterDeaths(room, now) {
  if (room.aftermath.next === 'night') beginNight(room, now);
  else {
    const order = seats(living(room)).filter((seat) => seat !== room.sheriff);
    if (room.sheriff) order.push(room.sheriff);
    startSpeech(room, 'speech', order, now);
  }
}
function startSpeech(room, phase, queue, now) {
  room.speech = { queue: queue.slice(), index: 0 };
  change(room, phase, now, room.config.speechSeconds);
}
function nextSpeaker(room, now) {
  const speech = room.speech;
  do {
    speech.index++;
  } while (
    speech.index < speech.queue.length &&
    room.phase === 'campaign' &&
    !room.election.active.includes(speech.queue[speech.index])
  );
  if (speech.index < speech.queue.length)
    change(room, room.phase, now, room.config.speechSeconds);
  else if (room.phase === 'campaign') startElectionVote(room, now);
  else if (room.phase === 'pkSpeech')
    beginVote(room, 'exile', room.ballot.targets, 2, now);
  else beginVote(room, 'exile', seats(living(room)), 1, now);
}
function finishRegistration(room, now) {
  const { active } = room.election;
  active.sort((a, b) => a - b);
  room.election.original = active.slice();
  record(
    room,
    'candidacy',
    active.length ? `${seatList(active)} 上警` : '无人上警',
  );
  if (active.length <= 1) finishElection(room, active[0] ?? 0, now);
  else startSpeech(room, 'campaign', active, now);
}
function finishElection(room, seat, now) {
  room.sheriff = seat;
  record(room, 'sheriff', seat ? `${seatText(seat)} 当选警长` : '本局无警长');
  dawn(room, now);
}
function startElectionVote(room, now) {
  beginVote(room, 'election', room.election.active, room.election.round, now);
}
function beginVote(room, phase, targets, round, now) {
  const voters = seats(living(room)).filter((seat) =>
    phase === 'election'
      ? !room.election.original.includes(seat)
      : round === 1 || !targets.includes(seat),
  );
  room.ballot = { round, targets: targets.slice(), voters, cast: {} };
  change(room, phase, now, room.config.voteSeconds);
  if (voters.length === 0) resolveVote(room, now);
}
function resolveVote(room, now) {
  const ballot = room.ballot;
  const election = room.phase === 'election';
  const votes = ballot.voters.map((voter) => ({
    voter,
    target: ballot.cast[voter] ?? 0,
    weight: !election && voter === room.sheriff ? 1.5 : 1,
    timedOut: !Object.hasOwn(ballot.cast, voter),
  }));
  const top = leaders(votes);
  const name =
    (election ? '警长投票' : '放逐投票') +
    (ballot.round === 2 ? '（复投）' : '');
  const result =
    top.length > 1
      ? `${seatList(top)} 平票`
      : top.length
        ? `${seatText(top[0])} 得票最高`
        : '无人得票';
  record(room, 'vote', `${name} · ${result}`, { votes });
  if (top.length > 1 && ballot.round === 1) {
    if (election) {
      room.election.active = top;
      room.election.round = 2;
      startSpeech(room, 'campaign', top, now);
    } else {
      ballot.targets = top;
      ballot.round = 2;
      startSpeech(room, 'pkSpeech', top, now);
    }
    return;
  }
  const chosen = top.length === 1 ? top[0] : 0;
  if (election) finishElection(room, chosen, now);
  else {
    const deaths = chosen ? [chosen] : [];
    record(
      room,
      'exile',
      chosen ? `${seatText(chosen)} 被放逐` : '本轮无人被放逐',
      { deaths },
    );
    afterDeaths(room, deaths, 'night', now);
  }
}
function transfer(room, target, now) {
  room.sheriff = target;
  record(
    room,
    'sheriff',
    target ? `警徽移交给 ${seatText(target)}` : '警徽撕毁',
  );
  resumeAfterDeaths(room, now);
}
export function tick(room, now = Date.now()) {
  if (room.deadline === null || now < room.deadline) return false;
  if (room.config.mode === 'oneNight') return tickOneNight(room, now);
  switch (room.phase) {
    case 'night':
      resolveNightChoices(room, now);
      break;
    case 'witch':
      finishNight(room, now);
      break;
    case 'candidacy':
      finishRegistration(room, now);
      break;
    case 'campaign':
    case 'speech':
    case 'pkSpeech':
      nextSpeaker(room, now);
      break;
    case 'election':
    case 'exile':
      resolveVote(room, now);
      break;
    case 'hunter':
      finishDeaths(room, now);
      break;
    case 'transfer':
      transfer(room, 0, now);
      break;
    default:
      return false;
  }
  return true;
}
function speakerOf(room) {
  return ['campaign', 'speech', 'pkSpeech'].includes(room.phase)
    ? room.speech.queue[room.speech.index]
    : null;
}
function actionsFor(room, p) {
  const list = [];
  const add = (type, label, targets) =>
    list.push(targets ? { type, label, targets } : { type, label });
  const alive = seats(living(room));
  const seat = p.seat;
  const night = room.night;
  switch (room.phase) {
    case 'lobby':
      if (room.players.length === room.config.size && p.readyForPhase !== room.phaseId)
        add('ready', '阅读规则并准备');
      if (room.hostId === p.id) {
        if (everyoneReady(room)) add('start', '开始游戏');
        if (room.players.length > 1)
          add(
            'removeSeat',
            '移除座位',
            alive.filter((other) => other !== seat),
          );
      }
      break;
    case 'night':
      if (!p.alive) break;
      if (p.role === 'wolf') {
        list.push({
          type: 'signal',
          label: '狼队暗号',
          signals: WOLF_SIGNALS.slice(),
          targets: [0, ...alive],
        });
        add(
          'wolfVote',
          Object.hasOwn(night.decisions, seat) ? '修改刀票' : '投票决定刀口',
          [0, ...alive],
        );
      }
      if (Object.hasOwn(night.decisions, seat)) break;
      if (p.role === 'seer')
        add(
          'inspect',
          '查验阵营',
          alive.filter((s) => s !== seat),
        );
      if (p.role === 'guard')
        add(
          'guard',
          '守护玩家',
          alive.filter((s) => s !== p.lastGuard),
        );
      if (['seer', 'guard'].includes(p.role)) add('pass', '本夜跳过');
      break;
    case 'witch':
      if (p.alive && p.role === 'witch' && !night.witchChoice) {
        if (p.antidote && night.kill && night.kill !== seat)
          add('save', '使用解药', [night.kill]);
        if (p.poison)
          add(
            'poison',
            '使用毒药',
            alive.filter((s) => s !== seat),
          );
        add('pass', '不使用药剂');
      }
      break;
    case 'candidacy':
      if (!Object.hasOwn(room.election.responses, seat)) {
        add('run', '上警');
        add('pass', '不上警');
      }
      break;
    case 'campaign':
      if (room.election.active.includes(seat)) add('withdraw', '退水');
      if (speakerOf(room) === seat) add('endSpeech', '结束发言');
      break;
    case 'pkSpeech':
    case 'speech':
      if (speakerOf(room) === seat) add('endSpeech', '结束发言');
      break;
    case 'election':
    case 'exile':
      if (
        room.ballot.voters.includes(seat) &&
        !Object.hasOwn(room.ballot.cast, seat)
      )
        add('vote', '确认投票', [0, ...room.ballot.targets]);
      break;
    case 'hunter': {
      const aftermath = room.aftermath;
      if (
        !aftermath.deaths.includes(seat) ||
        Object.hasOwn(aftermath.confirmations, seat)
      )
        break;
      if (p.role === 'hunter' && seat !== aftermath.poison)
        add('shoot', '猎人开枪', alive);
      add('pass', '确认出局');
      break;
    }
    case 'transfer':
      if (seat === room.sheriff) {
        add('transfer', '移交警徽', alive);
        add('pass', '撕毁警徽');
      }
      break;
  }
  return list;
}
function registerChoice(room, p, type, now) {
  const election = room.election;
  election.responses[p.seat] = type;
  if (type === 'run') {
    election.active.push(p.seat);
  }
  if (type === 'withdraw') {
    election.active = election.active.filter((seat) => seat !== p.seat);
    record(room, 'candidacy', `${seatText(p.seat)} 退水`);
  }
  if (room.phase === 'campaign') {
    if (election.active.length <= 1)
      finishElection(room, election.active[0] ?? 0, now);
    else if (speakerOf(room) === p.seat) nextSpeaker(room, now);
  } else if (Object.keys(election.responses).length === room.players.length)
    finishRegistration(room, now);
}
export function act(room, id, action, now = Date.now()) {
  const p = room.players.find((player) => player.id === id);
  ensure(p && action && typeof action.type === 'string', '玩家或操作无效');
  ensure(
    room.deadline === null || now < room.deadline,
    '操作时间已结束，请刷新',
  );
  if (action.type === 'configure') {
    ensure(
      room.phase === 'lobby' && id === room.hostId,
      '仅房主可在开局前调整配置',
    );
    const input = action.config ?? {};
    ensure(typeof input === 'object' && !Array.isArray(input), '房间设置无效');
    const config = normalizeConfig({ mode: room.config.mode, ...input });
    ensure(config.size >= room.players.length, '人数不能小于已入座人数');
    if (isDeepStrictEqual(room.config, config)) return;
    room.config = config;
    change(room, 'lobby', now);
    return;
  }
  if (room.phase === 'lobby' && action.type === 'start' && p.id === room.hostId)
    return start(room, now);
  if (room.phase === 'lobby' && action.type === 'ready') {
    ensure(room.players.length === room.config.size, '等所有玩家入座后再准备');
    ensure(action.rulesRead === true, '请先阅读本局规则简介，再确认准备');
    // Reconfiguring or releasing a seat advances the lobby phase and expires old acknowledgments.
    p.readyForPhase = room.phaseId;
    return;
  }
  if (room.config.mode === 'oneNight' && room.phase !== 'lobby')
    return actOneNight(room, p, action, now);
  const { type } = action;
  const allowed = actionsFor(room, p).find((item) => item.type === type);
  ensure(allowed, '当前不能执行此操作');
  const target = type === 'signal' ? (action.target ?? 0) : action.target;
  if (allowed.targets)
    ensure(allowed.targets.includes(target), '请选择有效座位');
  const night = room.night;
  if (type === 'removeSeat') {
    room.players.splice(target - 1, 1);
    room.players.forEach((player, index) => {
      player.seat = index + 1;
    });
    change(room, 'lobby', now);
  } else if (type === 'signal') {
    ensure(WOLF_SIGNALS.includes(action.signal), '请选择预设暗号');
    night.signals.push({ seat: p.seat, signal: action.signal, target });
    if (night.signals.length > 24) night.signals.shift();
  } else if (room.phase === 'night') {
    // Night windows always run to their deadline. Ending one as soon as its last secret actor
    // chose would let the whole table read from the clock which roles are still alive.
    night.decisions[p.seat] = type === 'pass' ? 0 : target;
    if (type === 'inspect') {
      const camp = playerAt(room, target).role === 'wolf' ? '狼人' : '好人';
      p.notes.push(`第 ${room.day} 夜 · ${seatText(target)} 为${camp}阵营`);
    }
  } else if (room.phase === 'witch') {
    if (type === 'save') {
      night.save = target;
      p.antidote = false;
    }
    if (type === 'poison') {
      night.poison = target;
      p.poison = false;
    }
    if (type === 'save' || type === 'poison')
      p.notes.push(
        `第 ${room.day} 夜 · 对 ${seatText(target)} 使用${type === 'save' ? '解药' : '毒药'}`,
      );
    // One potion per night; the window still runs to its deadline, as it does for a dead witch.
    night.witchChoice = type === 'pass' ? { pass: true } : { [type]: target };
  } else if (['run', 'withdraw'].includes(type) || room.phase === 'candidacy')
    registerChoice(room, p, type, now);
  else if (type === 'endSpeech') nextSpeaker(room, now);
  else if (type === 'vote') {
    room.ballot.cast[p.seat] = target;
    if (
      room.ballot.voters.every((seat) => Object.hasOwn(room.ballot.cast, seat))
    )
      resolveVote(room, now);
  } else if (room.phase === 'hunter') {
    const aftermath = room.aftermath;
    aftermath.confirmations[p.seat] = true;
    if (type === 'shoot') {
      room.hunterRevealed = true;
      playerAt(room, target).alive = false;
      record(
        room,
        'shoot',
        `${seatText(p.seat)} 猎人开枪，${seatText(target)} 出局`,
        { deaths: [target] },
      );
    }
    if (
      type === 'shoot' ||
      aftermath.deaths.every((seat) => aftermath.confirmations[seat])
    )
      finishDeaths(room, now);
  } else if (room.phase === 'transfer')
    transfer(room, type === 'pass' ? 0 : target, now);
}
function currentSelection(room, p) {
  const seat = p.seat;
  if (room.phase === 'night' && Object.hasOwn(room.night.decisions, seat)) {
    const target = room.night.decisions[seat];
    const key = { wolf: 'wolfVote', seer: 'inspect', guard: 'guard' }[p.role];
    return target || p.role === 'wolf' ? { [key]: target } : { pass: true };
  }
  if (room.phase === 'witch' && p.role === 'witch' && room.night.witchChoice)
    return { ...room.night.witchChoice };
  if (
    room.phase === 'candidacy' &&
    Object.hasOwn(room.election.responses, seat)
  )
    return { [room.election.responses[seat]]: true };
  if (
    ['election', 'exile'].includes(room.phase) &&
    Object.hasOwn(room.ballot.cast, seat)
  )
    return { vote: room.ballot.cast[seat] };
  if (room.phase === 'hunter' && room.aftermath.confirmations[seat])
    return { pass: true };
  return {};
}
export function view(room, id, now = Date.now()) {
  const p = room.players.find((player) => player.id === id);
  ensure(p, '玩家凭证无效');
  if (room.config.mode === 'oneNight' && room.phase !== 'lobby')
    return viewOneNight(room, p, now);
  const wolf = p.role === 'wolf';
  const activeWolf = wolf && p.alive && room.phase === 'night';
  const witch =
    p.alive && p.role === 'witch' && p.antidote && room.phase === 'witch';
  return {
    code: room.code,
    config: { mode: 'classic', ...structuredClone(room.config) },
    phase: room.phase,
    phaseId: room.phaseId,
    day: room.day,
    deadline: room.deadline,
    serverNow: now,
    hostSeat: room.players.find((player) => player.id === room.hostId).seat,
    players: room.players.map(({ seat, name, alive, role, readyForPhase }) => ({
      seat,
      name,
      alive,
      sheriff: room.sheriff === seat,
      ...(room.phase === 'lobby' ? { ready: readyForPhase === room.phaseId } : {}),
      ...(room.phase === 'finished' ? { role } : {}),
    })),
    me: {
      seat: p.seat,
      isHost: p.id === room.hostId,
      ...(room.phase === 'lobby' ? { ready: p.readyForPhase === room.phaseId } : {}),
      alive: p.alive,
      role: p.role,
      notes: p.notes.slice(),
      wolves: wolf
        ? seats(room.players.filter((player) => player.role === 'wolf'))
        : [],
      signals: activeWolf ? structuredClone(room.night.signals) : [],
      wolfVotes: activeWolf
        ? room.players
            .filter(
              (player) =>
                player.role === 'wolf' &&
                Object.hasOwn(room.night.decisions, player.seat),
            )
            .map((player) => ({
              voter: player.seat,
              target: room.night.decisions[player.seat],
            }))
        : [],
      lastGuard: p.lastGuard || null,
      antidote: p.antidote,
      poison: p.poison,
      knifeTarget: witch ? room.night.kill : null,
    },
    speaker: speakerOf(room),
    candidates: ['campaign', 'election'].includes(room.phase)
      ? room.election.active.slice()
      : room.phase === 'pkSpeech' ||
          (room.phase === 'exile' && room.ballot.round === 2)
        ? room.ballot.targets.slice()
        : [],
    round: ['campaign', 'election'].includes(room.phase)
      ? room.election.round
      : ['exile', 'pkSpeech'].includes(room.phase)
        ? room.ballot.round
        : 1,
    history: structuredClone(room.history),
    winner: room.winner,
    actions: actionsFor(room, p),
    selection: currentSelection(room, p),
  };
}
