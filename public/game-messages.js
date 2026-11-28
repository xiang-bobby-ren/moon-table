// The engine persists Chinese system messages in both old and new rooms.
// Translate only bounded, engine-authored fields. Player names never enter here.
(() => {
  const words = {
    '狼人': 'Werewolf', '预言家': 'Seer', '女巫': 'Witch', '猎人': 'Hunter',
    '守卫': 'Guard', '平民': 'Villager', '好人': 'Village', '强盗': 'Robber',
    '捣蛋鬼': 'Troublemaker', '酒鬼': 'Drunk', '失眠者': 'Insomniac', '爪牙': 'Minion', '共济会成员': 'Mason',
    '上警': 'Run for Sheriff', '跳预': 'Claim Seer', '倒钩': 'Distance from our fellow wolves', '对跳': 'Counterclaim',
    '自刀': 'Target yourself', '建议刀': 'Suggest a target', '同意': 'Agree', '改刀': 'Change target',
    '六人预猎速玩': '6 players · Seer & Hunter', '七人预女': '7 players · Seer & Witch',
    '八人预女猎': '8 players · Seer, Witch & Hunter', '九人标准': '9 players · Classic',
    '十人预女猎': '10 players · Seer, Witch & Hunter', '十一人守卫': '11 players · With Guard',
    '十二人预女猎守': '12 players · Four power roles',
    '人数': 'Player count', '一夜狼人数': 'One Night player count', '发言时间': 'Speaking time',
    '全桌讨论时间': 'Discussion time', '投票时间': 'Voting time', '夜间操作时间': 'Night action time', '夜间行动时间': 'Night action time',
    '开始游戏': 'Deal cards', '移除座位': 'Remove a player', '阅读规则并准备': 'Read rules & get ready',
    '狼队暗号': 'Wolf signals', '修改刀票': 'Change attack vote', '投票决定刀口': 'Vote on a target',
    '查验阵营': 'Check a team', '守护玩家': 'Protect a player', '本夜跳过': 'Pass tonight',
    '使用解药': 'Use antidote', '使用毒药': 'Use poison', '不使用药剂': 'Pass on both potions',
    '退水': 'Withdraw', '不上警': 'Stay out of the election', '结束发言': 'End my turn',
    '确认投票': 'Cast vote', '猎人开枪': 'Fire the Hunter’s shot', '确认出局': 'Confirm elimination',
    '移交警徽': 'Pass the badge', '撕毁警徽': 'Discard the badge',
    '独狼查看一张中央牌': 'Look at one center card', '查看另一人的牌': 'Look at another player’s card',
    '查看两张中央牌': 'Look at two center cards', '与另一人换牌并查看新牌': 'Trade cards and see your new card',
    '互换另外两人的牌': 'Swap two other players’ cards', '与一张中央牌盲换': 'Trade blindly with the center',
    '跳过本次技能': 'Skip this ability', '已看牌，准备好了': 'I’ve seen my card', '准备投票': 'Ready to vote',
    '选择一名其他玩家': 'Vote for another player',
    '天亮了，昨夜平安': 'Dawn. Everyone survived the night.', '狼人阵营屠边获胜': 'The Werewolves win by eliminating all Villagers or all village power roles.',
    '所有狼人出局，好人阵营获胜': 'Every Werewolf is out. The village wins.', '无人上警': 'Nobody ran for Sheriff.',
    '本局无警长': 'No Sheriff this game.', '本轮无人被放逐': 'Nobody was exiled this round.', '警徽撕毁': 'The Sheriff’s badge was discarded.',
    '你是唯一睁眼的狼人，可以查看一张中央牌。': 'You were the only Werewolf to wake up. You may look at one center card.',
    '本局没有狼人睁眼。': 'No Werewolves woke up.', '另一张共济会成员牌在中央。': 'The other Mason card is in the center.',
    '天黑，三张牌留在中央。请各自查看起始身份并确认行动。': 'Night falls. Three cards are in the center. Check your starting role and confirm your action.',
    '天亮，开始全桌讨论。': 'Dawn. The table discussion begins.',
    '讨论结束，每人投给一名其他玩家。': 'Discussion is over. Vote for one other player.',
    '村庄阵营获胜，有狼人出局。': 'A Werewolf was eliminated. The village wins.',
    '座位中没有狼人且无人出局，村庄阵营获胜。': 'No one held a Werewolf card and nobody was eliminated. The village wins.',
    '狼人阵营获胜，座位中的狼人全部存活。': 'Every seated Werewolf survived. The Werewolf team wins.',
    '座位中没有狼人，有其他玩家出局，爪牙独自获胜。': 'No one held a Werewolf card and another player was eliminated. The Minion wins alone.',
    '座位中没有狼人，本局无人获胜。': 'No one held a Werewolf card. Nobody wins.',
    '无人获得两票，本局无人出局。': 'Nobody received two votes. Everyone survives.',
    '未找到房间接口。': 'Room endpoint not found.', '找不到这桌游戏，可能已过期。': 'Room not found. It may have expired.',
    '此浏览器的入座凭证无效。': 'This browser’s seat credential is invalid.', '暂时无法分配桌号，请再试一次。': 'Could not assign a room code. Please try again.',
    '这个环节已经结束，请查看当前操作。': 'This phase has ended. Check the actions available now.',
    '请使用 JSON 提交操作。': 'Submit actions as JSON.', '提交的内容过长。': 'The submitted content is too long.',
    '无法读取提交的内容。': 'Could not read the submission.', '请回到游戏页面操作。': 'Return to the game page to submit your action.',
    '不支持此请求。': 'This request is not supported.', '页面不存在。': 'Page not found.',
    '服务暂时无法完成操作，请重试。': 'The game service could not complete the action. Please try again.',
    '这项操作当前不可用。': 'This action is unavailable right now.', '入座凭证格式错误。': 'The seat credential is invalid.',
    '昵称请填写 1–16 个字符。': 'Enter a nickname of 1–16 characters.', '操作缺少有效的请求编号。': 'The action is missing a valid request ID.',
    '邀请链接无效。': 'Invalid invitation link.', '主持服务尚未连接数据库。': 'The game service has no database connection yet.',
    '此请求方式不适用于当前房间。': 'This request method is unavailable for this room.',
    '主持服务暂时无法读写房间，请稍后重试。': 'The game service cannot access the room right now. Please try again.',
    '房间设置无效': 'Invalid room settings.', '游戏模式无效': 'Invalid game mode.', '角色配置无效': 'Invalid role configuration.',
    '角色数量之和必须等于人数': 'The role counts must add up to the number of players.',
    '至少需要一名狼人、一名平民和一名神职，狼人须少于半数': 'Include at least one Werewolf, one Villager and one village power role. Fewer than half the players may be Werewolves.',
    '警长设置无效': 'Invalid Sheriff setting.', '玩家凭证无效': 'Invalid seat credential.', '昵称限 1–20 个字': 'Enter a nickname of 1–20 characters.',
    '游戏已经开始': 'The game has already started.', '房间已满': 'This room is full.',
    '等所有玩家入座后再开局': 'All seats must be filled before the game can start.',
    '等所有玩家确认准备后再开局': 'Every player, including the host, must confirm they are ready before cards can be dealt.',
    '等所有玩家入座后再准备': 'Wait until every seat is filled before confirming readiness.',
    '请先阅读本局规则简介，再确认准备': 'Read this table’s rules before confirming you are ready.',
    '玩家或操作无效': 'Invalid player or action.', '操作时间已结束，请刷新': 'Time is up for this action. Refresh to see the current phase.',
    '仅房主可在开局前调整配置': 'Only the host can change settings before the game starts.',
    '人数不能小于已入座人数': 'The table size cannot be smaller than the number of seated players.',
    '当前不能执行此操作': 'This action is unavailable right now.', '请选择有效座位': 'Select a valid seat.', '请选择预设暗号': 'Choose a preset signal.',
    '一夜狼角色配置无效': 'Invalid One Night deck.', '共济会成员须成对加入': 'Add Masons in pairs.',
    '加入失眠者时，请同时加入强盗或捣蛋鬼': 'Include the Robber or Troublemaker when using the Insomniac.',
    '一夜狼须配置玩家人数加三张牌，三张牌留在中央': 'One Night needs one card per player plus three center cards.',
    '一夜狼牌组数量错误': 'Incorrect One Night deck size.', '请选择有效的玩家或中央牌': 'Select a valid player or center card.',
    '请选择两个不同的目标': 'Choose two different targets.',
  };
  const seats = value => value.split('、').map(s => '#' + Number.parseInt(s, 10)).join(', ');
  function roleReveal(players, center) {
    const lines = players.split('；').map(line =>
      line.replace(/^(\d+) 号 (.+) → (.+)$/, (_, seat, from, to) => '#' + seat + ' ' + words[from] + ' → ' + words[to]));
    return 'Starting → final cards: ' + lines.join('; ') + '. Final center cards (1–3): ' + center.split('、').map(card => words[card]).join(', ') + '.';
  }
  // Variable parts in these templates are engine-owned seat numbers, teams and role names.
  const templates = [
    [/^(\d+) 人预女猎守$/, n => n + ' players · Four power roles'],
    [/^(\d+) 人一夜狼( · 大桌扩展)?$/, (n, large) => n + ' players · One Night' + (large ? ' · Large table' : '')],
    [/^(.+)须为 (\d+)–(\d+) 的整数$/, (label, min, max) => (words[label] || label) + ' must be a whole number from ' + min + ' to ' + max + '.'],
    [/^第 (\d+) 夜，天黑请闭眼$/, n => 'Night ' + n + '. Close your eyes.'],
    [/^天亮了，昨夜 (.+) 出局$/, s => 'Dawn. Eliminated overnight: ' + seats(s) + '.'],
    [/^([\d 号、]+) 上警$/, s => 'Running for Sheriff: ' + seats(s) + '.'],
    [/^(\d+) 号 当选警长$/, s => 'Seat ' + s + ' is the Sheriff.'],
    [/^(警长投票|放逐投票)(（复投）)? · (.+)$/, (kind, runoff, result) => {
      const name = kind === '警长投票' ? 'Sheriff election' : 'Exile vote';
      let outcome = 'no votes cast';
      if (result.endsWith(' 平票')) outcome = 'tie between ' + seats(result.slice(0, -3));
      if (result.endsWith(' 得票最高')) outcome = seats(result) + ' received the most votes';
      return name + (runoff ? ' runoff' : '') + ' · ' + outcome + '.';
    }],
    [/^(\d+) 号 被放逐$/, s => 'Seat ' + s + ' was exiled.'],
    [/^警徽移交给 (\d+) 号$/, s => 'The badge passed to seat ' + s + '.'],
    [/^(\d+) 号 退水$/, s => 'Seat ' + s + ' withdrew from the election.'],
    [/^第 (\d+) 夜 · (\d+) 号 为(狼人|好人)阵营$/, (n, s, camp) => 'Night ' + n + ' · Seat ' + s + ' was on the ' + words[camp].toLowerCase() + ' team.'],
    [/^第 (\d+) 夜 · 对 (\d+) 号 使用(解药|毒药)$/, (n, s, potion) => 'Night ' + n + ' · Used ' + (potion === '解药' ? 'antidote' : 'poison') + ' on seat ' + s + '.'],
    [/^(\d+) 号 猎人开枪，(\d+) 号 出局$/, (hunter, target) => 'The Hunter in seat ' + hunter + ' shot seat ' + target + ', who is now out.'],
    [/^睁眼时的狼队友为 (.+)$/, s => 'Your starting wolf teammates: ' + seats(s) + '.'],
    [/^睁眼时的狼人为 (.+)$/, s => 'Starting Werewolves: ' + seats(s) + '.'],
    [/^另一名睁眼的共济会成员为 (.+)$/, s => 'The other starting Mason was ' + seats(s) + '.'],
    [/^(中央 .+)。$/, note => note.split('，').map(part => part.replace(/^中央 (\d+) 号牌是(.+)$/, (_, n, role) => 'Center card ' + n + ' was ' + words[role])).join('. ') + '.'],
    [/^(\d+) 号当时的牌是(.+)。$/, (s, role) => 'Seat ' + s + ' held the ' + words[role] + ' card.'],
    [/^你与 (\d+) 号换牌，当时看到手中的牌是(.+)。$/, (s, role) => 'You swapped with seat ' + s + ' and saw the ' + words[role] + ' card in your hand.'],
    [/^你互换了 (.+) 的牌。$/, s => 'You swapped the cards at ' + seats(s) + '.'],
    [/^(超时后按本桌约定，)?你与中央 (\d+) 号牌盲换。$/, (late, n) => (late ? 'Time ran out. By table rule, you' : 'You') + ' traded blindly with center card ' + n + '.'],
    [/^夜末你看到自己座位上的牌是(.+)。$/, role => 'At the end of the night, your card was ' + words[role] + '.'],
    [/^最终投票，最高得票为 (\d+) 票。$/, n => 'Final vote. The highest total was ' + n + '.'],
    [/^([\d 号、]+) 出局。$/, s => 'Eliminated: ' + seats(s) + '.'],
    [/^起始 → 最终身份：(.+)。最终中央牌（1–3）：(.+)。$/, roleReveal],
  ];
  window.moonGameText = function (value) {
    if (typeof value !== 'string') return value;
    if (Object.hasOwn(words, value)) return words[value];
    for (const [pattern, format] of templates) {
      const parts = pattern.exec(value);
      if (parts) return format(...parts.slice(1));
    }
    return value;
  };
})();
