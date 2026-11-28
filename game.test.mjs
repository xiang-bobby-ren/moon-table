import assert from 'node:assert/strict';
import test from 'node:test';
import {act, createRoom, joinRoom, normalizeConfig, PRESETS, tick, view} from './game.mjs';

const now = 1000;
const id = seat => `private-credential-${seat}`;
const send = (room, seat, type, target, extra = {}) => act(room, id(seat), {type, target, ...extra}, now);
const see = (room, seat) => view(room, id(seat), now);
const actions = (room, seat) => see(room, seat).actions.map(item => item.type);
function lobby(size, config = {}) {
  const room = createRoom({code:'123456', config:{size, ...config}, hostId:id(1), name:'甲'}, now);
  for (let s = 2; s <= size; s++) joinRoom(room, {id:id(s), name:`玩家${s}`}, now);
  return room;
}
function readyEveryone(room) {
  for (const player of room.players)
    act(room, player.id, { type: 'ready', rulesRead: true }, now);
}
// Keep seats stable in rule examples while testing the production shuffle separately.
function table(roles, config = {}) {
  const counts = {};
  for (const role of roles) counts[role] = (counts[role] ?? 0) + 1;
  const room = lobby(roles.length, {roles:counts, sheriff:false, ...config});
  readyEveryone(room);
  send(room,1,'start');
  for (const p of room.players) {
    p.role = roles[p.seat - 1];
    p.antidote = p.poison = p.role === 'witch';
  }
  return room;
}
const six = ['wolf','wolf','seer','hunter','villager','villager'];
const nine = ['wolf','wolf','wolf','seer','witch','hunter','villager','villager','villager'];
const twelve = ['wolf','wolf','wolf','wolf','seer','witch','hunter','guard','villager','villager','villager','villager'];
function untilEndOfSpeeches(room) {
  while (['speech','campaign','pkSpeech'].includes(room.phase)) send(room,see(room,1).speaker,'endSpeech');
}
function cast(room, targets) {
  for (const [i, target] of targets.entries()) {
    if (target != null) send(room,i + 1,'vote',target);
  }
}
function emptyNight(room) {
  tick(room,room.deadline);
  if (room.phase === 'witch') tick(room,room.deadline);
}
// Night windows run to their deadline even after every secret actor has chosen.
function endNightWindow(room) {
  assert.ok(['night','witch'].includes(room.phase));
  assert.equal(tick(room,room.deadline),true);
}

test('every preset deals the configured number of secret roles and restores from JSON', () => {
  assert.deepEqual(PRESETS.map(p => p.size), Array.from({length: 15}, (_, i) => i + 6));
  for (const preset of PRESETS) {
    let room = lobby(preset.size);
    assert.equal(room.config.size,preset.size);
    assert.throws(() => send(room,2,'start'));
    assert.throws(() => joinRoom(room,{id:'another',name:'多一人'}));
    readyEveryone(room);
    send(room,1,'start');
    room = JSON.parse(JSON.stringify(room));
    const seen = room.players.map(p => see(room,p.seat));
    const roles = seen.map(v => v.me.role);
    for (const [role,count] of Object.entries(preset.roles)) assert.equal(roles.filter(r => r === role).length,count);
    for (const v of seen) {
      assert.ok(v.players.every(p => !Object.hasOwn(p,'id') && !Object.hasOwn(p,'role')));
      assert.ok(!JSON.stringify(v).includes('private-credential'));
      assert.equal(v.winner,null);
    }
  }
});
test('validates counts, timing, credentials, full rooms and lobby configuration', () => {
  assert.throws(() => normalizeConfig({size:21}));
  assert.throws(() => normalizeConfig({size:5}));
  assert.throws(() => normalizeConfig({mode:'unknown',size:9}));
  const large = normalizeConfig({mode:'classic',size:20,roles:{wolf:7,villager:11,hunter:1,seer:1}});
  assert.equal(large.roles.wolf,7);
  assert.equal(large.roles.villager,11);
  assert.throws(() => normalizeConfig({size:6,roles:{wolf:3,seer:1,villager:2}}));
  assert.throws(() => normalizeConfig({size:6,roles:{wolf:2,seer:2,villager:2}}));
  assert.throws(() => normalizeConfig({size:6,roles:{wolf:2,hunter:1,alien:1,villager:2}}));
  assert.throws(() => normalizeConfig({size:6,speechSeconds:0}));
  const room = createRoom({code:'A',config:{size:7},hostId:id(1),name:'甲'});
  assert.throws(() => send(room,1,'start'));
  assert.throws(() => view(room,'wrong'));
  joinRoom(room,{id:id(2),name:'乙'});
  assert.equal(joinRoom(room,{id:id(2),name:'乙'}),2);
  assert.throws(() => act(room,id(2),{type:'configure',config:{size:6}}));
  act(room,id(1),{type:'configure',config:{size:6}});
  assert.equal(room.config.size,6);
});
test('a saved v0.1 table with no mode continues as classic with its original private state', () => {
  const room = table(six);
  delete room.config.mode;
  const restored = JSON.parse(JSON.stringify(room));
  assert.equal(see(restored,1).config.mode,'classic');
  assert.deepEqual(see(restored,1).me.wolves,[1,2]);
  send(restored,1,'wolfVote',5);
  assert.equal(see(restored,2).me.wolfVotes[0].target,5);
  assert.equal(tick(restored,restored.deadline),true);
  assert.equal(restored.phase,'hunter');
});
test('each rules briefing is confirmed by its own seat, including the host, in both modes', () => {
  for (const [mode, size] of [['classic', 6], ['oneNight', 3]]) {
    const original = createRoom({code:'123456',config:{mode,size},hostId:id(1),name:'Host'}, now);
    // A saved lobby from before the ready feature has no acknowledgment fields.
    const room = JSON.parse(JSON.stringify(original));
    const ready = seat => send(room,seat,'ready',undefined,{rulesRead:true});
    assert.equal(see(room,1).me.ready,false);
    assert.throws(() => ready(1), /入座/);
    for (let s=2;s<=size;s++) joinRoom(room,{id:id(s),name:'Player '+s});
    assert.ok(actions(room,1).includes('ready'));
    assert.ok(!actions(room,1).includes('start'));
    assert.throws(() => send(room,2,'ready'), /阅读/);
    assert.throws(() => send(room,2,'ready',undefined,{rulesRead:'true'}), /阅读/);
    for (let s=2;s<=size;s++) ready(s);
    assert.throws(() => send(room,1,'start'), /准备/);
    assert.ok(see(room,2).players.slice(1).every(p => p.ready));
    assert.equal(see(room,2).players[0].ready,false);
    ready(1);
    ready(1);
    assert.ok(actions(room,1).includes('start'));
    assert.ok(!actions(room,1).includes('ready'));
    assert.ok(!actions(room,2).includes('start'));
    assert.throws(() => send(room,2,'start'));
    const phase = room.phaseId;
    act(room,id(1),{type:'configure',config:room.config}, now);
    assert.equal(room.phaseId,phase);
    act(room,id(1),{type:'configure',config:{...room.config,voteSeconds:30}}, now);
    assert.equal(room.phaseId,phase+1);
    assert.ok(see(room,2).players.every(p => !p.ready));
    assert.throws(() => send(room,1,'start'), /准备/);
    readyEveryone(room);
    const restored = JSON.parse(JSON.stringify(room));
    assert.ok(see(restored,1).players.every(p => p.ready));
    send(restored,1,'start');
    assert.equal(restored.phase,mode === 'classic' ? 'night' : 'onNight');
  }
});
test('host can release a lobby seat, later seats shift, the old window expires and the table can refill', () => {
  const room = lobby(6);
  readyEveryone(room);
  const phaseBefore = room.phaseId;
  const hostTargets = see(room,1).actions.find(a => a.type === 'removeSeat').targets;
  assert.deepEqual(hostTargets,[2,3,4,5,6]);
  assert.throws(() => send(room,1,'removeSeat',1));
  assert.throws(() => send(room,2,'removeSeat',3));
  assert.equal(room.phaseId,phaseBefore);
  send(room,1,'removeSeat',3);
  assert.equal(room.phaseId,phaseBefore + 1);
  assert.equal(room.phase,'lobby');
  assert.equal(room.deadline,null);
  assert.throws(() => see(room,3));
  assert.deepEqual(room.players.map(p => p.seat),[1,2,3,4,5]);
  assert.equal(see(room,4).me.seat,3);
  assert.ok(!actions(room,1).includes('start'));
  assert.equal(joinRoom(room,{id:'replacement',name:'新玩家'}),6);
  assert.ok(see(room,1).players.every(p => !p.ready));
  readyEveryone(room);
  send(room,1,'start');
  assert.throws(() => send(room,1,'removeSeat',2));
  assert.equal(view(room,'replacement').me.seat,6);
});
test('wolf signals and knife votes are private, revisable, and limited to preset options', () => {
  const room = table(six);
  send(room,1,'signal',1,{signal:'自刀'});
  assert.deepEqual(see(room,2).me.signals,[{seat:1,signal:'自刀',target:1}]);
  assert.deepEqual(see(room,3).me.signals,[]);
  assert.throws(() => send(room,1,'signal',2,{signal:'自由文字'}));
  assert.throws(() => send(room,3,'signal',2,{signal:'跳预'}));
  send(room,1,'wolfVote',5);
  send(room,1,'wolfVote',1);
  assert.deepEqual(see(room,2).me.wolfVotes,[{voter:1,target:1}]);
  assert.deepEqual(see(room,4).me.wolfVotes,[]);
  send(room,2,'wolfVote',5);
  assert.throws(() => send(room,3,'inspect',3));
  send(room,3,'inspect',1);
  assert.equal(room.phase,'night');
  endNightWindow(room);
  assert.equal(room.phase,'speech');
  assert.ok(room.players.every(p => p.alive));
  assert.match(see(room,3).me.notes[0], /1 号 为狼人阵营/);
  assert.deepEqual(see(room,2).me.notes,[]);
  assert.ok(room.history.every(h => !h.text.includes('自刀') && !h.text.includes('查验')));
});
test('witch can only treat one player per night; guard plus antidote fails; prior guard target cannot repeat', () => {
  const room = table(twelve);
  for (const s of [1,2,3,4]) send(room,s,'wolfVote',9);
  send(room,5,'pass');
  send(room,8,'guard',9);
  endNightWindow(room);
  assert.equal(room.phase,'witch');
  assert.equal(see(room,6).me.knifeTarget,9);
  assert.equal(see(room,5).me.knifeTarget,null);
  assert.throws(() => send(room,6,'save',8));
  send(room,6,'save',9);
  assert.deepEqual(see(room,6).selection,{save:9});
  assert.throws(() => send(room,6,'poison',2));
  endNightWindow(room);
  assert.equal(room.phase,'hunter');
  assert.equal(see(room,6).me.antidote,false);
  assert.deepEqual(room.history.at(-1).deaths,[9]);
  assert.throws(() => send(room,6,'poison',2));
  send(room,9,'pass');
  untilEndOfSpeeches(room);
  tick(room,room.deadline);
  assert.equal(room.phase,'night');
  assert.throws(() => send(room,8,'guard',9));
  assert.ok(see(room,8).actions.find(a => a.type === 'guard').targets.includes(8));
  tick(room,room.deadline);
  assert.equal(see(room,6).me.knifeTarget,null);
});
test('knife on witch cannot be self-saved, simultaneous poison suppresses a hunter shot, and causes stay private', () => {
  const room = table(nine);
  for (const s of [1,2,3]) send(room,s,'wolfVote',5);
  send(room,4,'pass');
  endNightWindow(room);
  assert.equal(see(room,5).me.knifeTarget,5);
  assert.ok(!actions(room,5).includes('save'));
  send(room,5,'poison',6);
  endNightWindow(room);
  assert.deepEqual(room.history.at(-1).deaths,[5,6]);
  assert.ok(!room.history.at(-1).text.includes('毒'));
  assert.deepEqual(actions(room,6),['pass']);
  send(room,6,'pass');
  send(room,5,'pass');
  assert.equal(room.phase,'speech');
});
test('sheriff registration is sealed, withdrawn public candidates are excluded, N1 deaths wait for the election', () => {
  const room = table(nine,{sheriff:true});
  for (const s of [1,2,3]) send(room,s,'wolfVote',7);
  send(room,4,'pass');
  endNightWindow(room);
  send(room,5,'pass');
  endNightWindow(room);
  assert.equal(room.phase,'candidacy');
  send(room,7,'run');
  assert.deepEqual(see(room,1).candidates,[]);
  assert.deepEqual(see(room,1).history.map(h => h.kind),['night']);
  for (const s of [1,2]) send(room,s,'run');
  assert.ok(!actions(room,1).includes('withdraw'));
  assert.throws(() => send(room,1,'withdraw'), /当前不能/);
  for (const s of [3,4,5,6,8,9]) send(room,s,'pass');
  assert.deepEqual(see(room,8).candidates,[1,2,7]);
  assert.ok(see(room,8).players.every(p => p.alive));
  send(room,1,'withdraw');
  untilEndOfSpeeches(room);
  assert.equal(room.phase,'election');
  for (const s of [1,2,7]) assert.ok(!actions(room,s).includes('vote'));
  send(room,3,'vote',7);
  assert.ok(!see(room,4).history.some(h => h.votes));
  cast(room,[null,null,null,7,7,7,null,7,7]);
  assert.equal(room.sheriff,7);
  assert.equal(room.phase,'hunter');
  assert.deepEqual(room.history.at(-1).deaths,[7]);
  send(room,7,'pass');
  assert.equal(room.phase,'transfer');
  send(room,7,'transfer',8);
  assert.equal(room.sheriff,8);
  const order = [];
  while (room.phase === 'speech') {
    const current = see(room,1).speaker;
    order.push(current);
    send(room,current,'endSpeech');
  }
  assert.equal(order.at(-1),8);
  assert.ok(!order.includes(7));
  cast(room,[5,5,2,2,0,0,null,2,0]);
  const ballot = room.history.filter(h => h.votes).at(-1).votes;
  assert.equal(ballot.find(v => v.voter === 8).weight,1.5);
  assert.equal(room.players[1].alive,false);
});
test('a sheriff half-vote breaks a raw 2–2 tie and timeout votes are recorded', () => {
  const room = table(six,{sheriff:true});
  emptyNight(room);
  send(room,1,'run');
  for (let s=2;s<=6;s++) send(room,s,'pass');
  untilEndOfSpeeches(room);
  cast(room,[5,5,6,6,0,null]);
  tick(room,room.deadline);
  assert.equal(room.phase,'hunter');
  assert.deepEqual(room.history.at(-1).deaths,[5]);
  const votes = room.history.at(-2).votes;
  assert.deepEqual(votes.find(v => v.voter === 6),{voter:6,target:0,weight:1,timedOut:true});
  assert.deepEqual(votes.find(v => v.voter === 5),{voter:5,target:0,weight:1,timedOut:false});
});
test('tied day vote gives only the tied seats a speech; only others revote; second tie results in no exile', () => {
  const room = table(six);
  emptyNight(room);
  const first = room.phaseId;
  const prevDeadline = room.deadline;
  assert.equal(tick(room,prevDeadline - 1),false);
  assert.equal(tick(room,prevDeadline),true);
  assert.equal(room.phaseId,first + 1);
  assert.equal(room.deadline - prevDeadline,room.config.speechSeconds * 1000);
  untilEndOfSpeeches(room);
  cast(room,[1,1,2,2,0,0]);
  assert.equal(room.phase,'pkSpeech');
  assert.deepEqual(see(room,3).candidates,[1,2]);
  untilEndOfSpeeches(room);
  assert.equal(see(room,3).round,2);
  assert.throws(() => send(room,1,'vote',2));
  assert.throws(() => send(room,3,'vote',3));
  cast(room,[null,null,1,1,2,2]);
  assert.equal(room.phase,'night');
  assert.ok(room.players.every(p => p.alive));
  assert.deepEqual(room.history.find(h => h.kind === 'exile').deaths,[]);
});
test('sheriff election runoff uses original off-police electorate and a second tie leaves badge vacant', () => {
  const room = table(six,{sheriff:true});
  emptyNight(room);
  for (const s of [1,2]) send(room,s,'run');
  for (const s of [3,4,5,6]) send(room,s,'pass');
  untilEndOfSpeeches(room);
  cast(room,[null,null,1,2,1,2]);
  assert.equal(room.phase,'campaign');
  assert.equal(see(room,1).round,2);
  untilEndOfSpeeches(room);
  cast(room,[null,null,1,2,1,2]);
  assert.equal(room.sheriff,0);
  assert.equal(room.phase,'speech');
  assert.equal(room.history.filter(h => h.votes).length,2);
});
test('hunter resolves before win; last wolf and last god dying yields village victory and public role reveal', () => {
  const room = table(six);
  room.players[0].alive = room.players[2].alive = false;
  send(room,2,'wolfVote',4);
  endNightWindow(room);
  assert.equal(room.phase,'hunter');
  assert.equal(room.winner,null);
  assert.ok(actions(room,4).includes('shoot'));
  send(room,4,'shoot',2);
  assert.equal(room.phase,'finished');
  assert.equal(room.winner,'village');
  assert.deepEqual(see(room,5).players.map(p => p.role),six);
  assert.ok(!JSON.stringify(see(room,5)).includes('private-credential'));
  assert.equal(tick(room,Number.MAX_SAFE_INTEGER),false);
});
test('all civilians eliminated grants wolf edge victory, even while good roles survive', () => {
  const room = table(six);
  room.players[4].alive = false;
  send(room,1,'wolfVote',6);
  send(room,2,'wolfVote',6);
  send(room,3,'pass');
  endNightWindow(room);
  send(room,6,'pass');
  assert.equal(room.winner,'wolf');
  assert.equal(room.phase,'finished');
});
test('night windows always run to their deadline, so the clock never shows whether a power role is alive', () => {
  const villagerClock = room => { const v = see(room,9); return [v.phase, v.deadline]; };
  // The same nine-seat board twice; in the second, the seer (4) and witch (5) are already out.
  const [alive, dead] = [false, true].map(gone => {
    const room = table(nine);
    if (gone) room.players[3].alive = room.players[4].alive = false;
    return room;
  });
  for (const room of [alive, dead]) for (const s of [1,2,3]) send(room,s,'wolfVote',7);
  send(alive,4,'inspect',1);
  assert.equal(alive.phase,'night');
  assert.deepEqual(villagerClock(alive),villagerClock(dead));
  for (const room of [alive, dead]) endNightWindow(room);
  send(alive,5,'pass');
  assert.throws(() => send(alive,5,'poison',2));
  assert.deepEqual(see(alive,5).selection,{pass:true});
  assert.deepEqual(see(alive,1).selection,{});
  assert.equal(alive.phase,'witch');
  assert.deepEqual(villagerClock(alive),villagerClock(dead));
  for (const room of [alive, dead]) endNightWindow(room);
  assert.deepEqual(villagerClock(alive),villagerClock(dead));
});

test('all fifteen classic boards can reach a result using the public player action interfaces', () => {
  for (const {size} of PRESETS) {
    const room = lobby(size);
    readyEveryone(room);
    send(room,1,'start');
    for (let step = 0; step < 1500 && room.phase !== 'finished'; step++) {
      const privateViews = room.players.map(p => see(room,p.seat));
      const speaking = privateViews.find(v => v.speaker === v.me.seat);
      if (speaking) { send(room,speaking.me.seat,'endSpeech'); continue; }
      const wolf = privateViews.find(v => v.me.alive && v.me.role === 'wolf');
      // These virtual players agree on abstaining at night and voting one wolf
      // each day, giving the test a finite run regardless of shuffled seats.
      let submitted = false;
      for (const v of privateViews) {
        const {seat} = v.me;
        const selectable = type => v.actions.some(a => a.type === type);
        if (selectable('wolfVote') && !Object.hasOwn(v.selection,'wolfVote')) send(room,seat,'wolfVote',0);
        else if (v.phase === 'candidacy' && seat === 1 && selectable('run')) send(room,seat,'run');
        else if (selectable('pass')) send(room,seat,'pass');
        else if (selectable('vote')) send(room,seat,'vote',wolf.me.seat);
        else continue;
        submitted = true;
        break;
      }
      if (!submitted) assert.equal(tick(room,room.deadline),true,'expected a running time window');
    }
    assert.equal(room.winner,'village',`${size}-seat board should finish`);
    const final = see(room,1);
    assert.ok(final.history.some(event => event.kind === 'finish'));
    assert.ok(final.players.every(p => p.role));
    assert.equal(final.actions.length,0);
  }
});
