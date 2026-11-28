(function moonTable() {
  'use strict';
  const main = document.querySelector('#main');
  const dialog = document.querySelector('#dialog');
  const body = document.querySelector('#dialog-body');
  const tag = (key) => 'moon-table:v1:' + key;
  const storage = {
    get(key) {
      try {
        return localStorage.getItem(tag(key));
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(tag(key), value);
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(tag(key));
      } catch {}
    },
  };
  const savedLanguage = storage.get('language');
  const browserLanguage = (navigator.languages || [navigator.language])
    .map(language => language?.split('-')[0]).find(language => language === 'zh' || language === 'en');
  let language = ['zh', 'en'].includes(savedLanguage) ? savedLanguage : browserLanguage || 'zh';
  const T = (chinese, english) => language === 'en' ? english : chinese;
  const gameText = text => text && language === 'en' ? window.moonGameText?.(text) ?? text : text;
  const escape = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  const byId = (id) => document.getElementById(id);
  function nonce() {
    return Array.from(crypto.getRandomValues(new Uint8Array(20)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
  }
  let labels = { wolf: '狼人', seer: '预言家', witch: '女巫', hunter: '猎人', guard: '守卫', villager: '平民' };
  let presets = [],
    oneNightPresets = [],
    oneNightLabels = {},
    startUrls = [],
    realtime,
    setupPending;
  const isOneNight = (config) => config?.mode === 'oneNight';
  const modeName = (config) =>
    isOneNight(config)
      ? config.size > 10
        ? T("一夜狼 · 大桌扩展", "One Night · large table")
        : T("一夜狼", "One Night")
      : T("经典狼人杀", "Classic Werewolf");
  const modePresets = (mode) =>
    mode === 'oneNight' ? oneNightPresets : presets;
  function modeLabels(mode) {
    const names = mode === 'oneNight' ? oneNightLabels : labels;
    if (language === 'zh') return names;
    return Object.fromEntries(Object.entries(names).map(([role, name]) =>
      [role, window.moonRoleGuide?.get(mode || 'classic', role, language)?.name || gameText(name)]));
  }
  const isPrivatePhase = (phase) =>
    ['night', 'witch', 'hunter', 'onNight'].includes(phase);
  let current = null,
    seat = null,
    controller = null,
    streamOnline = false,
    pollingTimer,
    streamTimer,
    verifyingHost;
  let serverOffset = 0,
    newestTime = -1,
    lastSnapshot = '',
    lastLinks = [],
    retryDelay = 800;
  let actionPhase,
    actionType,
    privateFor = null,
    networkMessage = '',
    toastTimer,
    currentDialog;
  let historyFilter = 'all';
  const phaseLabels = () => ({
    lobby: T("等待入座", "Waiting for players"),
    night: T("夜间行动", "Night actions"),
    witch: T("夜间行动", "Night actions"),
    candidacy: T("警长竞选", "Sheriff election"),
    campaign: T("竞选发言", "Campaign speeches"),
    election: T("警长投票", "Elect the sheriff"),
    speech: T("轮流发言", "Speaking round"),
    pkSpeech: T("平票发言", "Tiebreak speeches"),
    exile: T("放逐投票", "Exile vote"),
    hunter: T("出局确认", "Elimination"),
    transfer: T("警徽移交", "Pass the badge"),
    finished: T("本局结束", "Game over"),
    onNight: T("一夜行动", "One Night actions"),
    onDiscussion: T("全桌讨论", "Table discussion"),
    onVote: T("最终投票", "Final vote"),
  });
  const artClasses = ['camp', 'trees', 'keep'];
  const phaseHints = () => ({
    night: T("请低头查看自己的手机，完成本轮夜间操作。", "Look down at your own phone and complete your night action."),
    witch: T("请保持低头，等待上帝公布下一环节。", "Keep looking down until the next phase begins."),
    candidacy: T("决定是否参与警长竞选。", "Decide whether to run for sheriff."),
    campaign: T("请听候选人依次发言。", "Listen to each candidate in turn."),
    election: T("有投票资格的玩家可在手机上选择警长。", "Eligible voters can elect a sheriff on their phones."),
    speech: T("请在倒计时内发言，结束后可以提前过麦。", "Speak until the timer ends, or end your turn early."),
    pkSpeech: T("同票候选人进行限时发言。", "Tied candidates each get a timed speech."),
    exile: T("独立选择放逐对象，结算后公布票型。", "Choose whom to exile. All ballots are revealed together."),
    hunter: T("正在结算出局座位的操作。", "The eliminated players are resolving their actions."),
    transfer: T("等待警长处理警徽。", "Wait while the sheriff handles the badge."),
    finished: T("所有身份和已结算的公开记录均可查看。", "All roles and completed public events are now visible."),
    onNight:
      T("请低头查看起手身份，选择你的行动。全桌确认或时间到后，上帝按角色顺序结算。", "Check your starting role and choose your action. When everyone confirms or time runs out, the game resolves actions in role order."),
    onDiscussion:
      T("抬头讨论谁的身份发生了变化。讨论结束时统一投票，全员准备好也可提前开票。", "Look up and discuss which cards may have moved. Voting begins when time runs out or everyone is ready."),
    onVote: T("每人投给一位其他玩家。所有选票一起揭晓，按最终身份判定胜负。", "Vote for one other player. All ballots are revealed together. Final roles determine the winners."),
  });
  function languageControls() {
    document.documentElement.lang = T('zh-CN', 'en');
    document.title = T('月下狼桌 · 面对面狼人杀', 'Moon Table · Face-to-face Werewolf');
    byId('brand-name').textContent = T('月下狼桌', 'Moon Table');
    byId('brand-sub').textContent = T('MOON TABLE', 'WEREWOLF');
    document.querySelector('.brand').setAttribute('aria-label', T('月下狼桌首页', 'Moon Table home'));
    document.querySelector('.table-help').setAttribute('aria-label', T('游戏帮助与语言', 'Game help and language'));
    byId('guide-label').textContent = T('身份图鉴', 'Roles');
    byId('rules-label').textContent = T('游戏规则', 'Rules');
    dialog.querySelector('.close').setAttribute('aria-label', T('关闭', 'Close'));
    for (const button of document.querySelectorAll('[data-do="language"]')) {
      button.textContent = T('English', '中文');
      button.lang = T('en', 'zh-CN');
      button.setAttribute('aria-label', T('Switch to English', '切换到中文'));
    }
  }
  function switchLanguage() {
    const kind = currentDialog;
    const mode = body.querySelector('[aria-pressed="true"][data-mode]')?.dataset.mode;
    const join = byId('join-form');
    const joinCode = join?.elements.code.value;
    const joinName = join?.elements.name.value;
    language = T('en', 'zh');
    storage.set('language', language);
    languageControls();
    privateFor = null;
    if (current) renderRoom();
    else if (!seat && !verifyingHost) showHome();
    if (kind === 'guide') showGuide(mode);
    if (kind === 'rules') rules(mode);
    if (kind === 'plan') openPlan(byId('plan-mode')?.value, Number(byId('plan-size')?.value));
    if (kind === 'ready') openReady();
    if (kind === 'join') {
      openJoin(joinCode, join.dataset.key);
      byId('join-form').elements.name.value = joinName;
    }
  }
  function note(message) {
    clearTimeout(toastTimer);
    byId('toast').textContent = message;
    toastTimer = setTimeout(() => {
      byId('toast').textContent = '';
    }, 3300);
  }
  function openDialog(title, content, kind) {
    currentDialog = kind;
    dialog.querySelector('[data-do="language"]').hidden = !['guide', 'rules', 'ready', 'join', 'plan'].includes(kind);
    byId('dialog-title').textContent = title;
    body.innerHTML = content;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  function closeDialog() {
    if (dialog.open) dialog.close();
    currentDialog = null;
    body.replaceChildren();
    byId('dialog-title').textContent = '';
  }
  function concealPrivate() {
    if (currentDialog === 'action') closeDialog();
    if (privateFor === null) return;
    privateFor = null;
    if (current) renderRoom();
  }
  function setUrl(code) {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    if (code) u.searchParams.set('room', code);
    history.replaceState({}, '', u.pathname + u.search);
  }
  async function api(
    path,
    { method = 'GET', payload, token, signal, cacheTag } = {},
  ) {
    const timeout = new AbortController();
    if (signal?.aborted) throw new DOMException(T("已取消", "Cancelled"), 'AbortError');
    const abort = () => timeout.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 8000);
    try {
      const headers = {};
      if (token) headers.Authorization = 'Bearer ' + token;
      if (cacheTag) headers['If-None-Match'] = cacheTag;
      if (payload !== undefined) headers['Content-Type'] = 'application/json';
      const r = await fetch(path, {
        method,
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
        cache: 'no-store',
        signal: timeout.signal,
      });
      if (r.status === 304 && cacheTag) {
        return {
          unchanged: true,
          serverTime: Number(r.headers.get('X-Moon-Time')),
        };
      }
      const data = await r.json();
      if (!r.ok) {
        const e = new Error(gameText(data.error) || T("操作未成功，请重试。", "That action did not go through. Please try again."));
        e.status = r.status;
        throw e;
      }
      if (cacheTag !== undefined) data.tag = r.headers.get('ETag');
      return data;
    } catch (e) {
      if (e.status || signal?.aborted) throw e;
      throw new Error(T("暂时连不上牌桌，请检查网络后重试。", "Cannot reach the table. Check your connection and try again."));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  function rolesSummary(roles, mode) {
    const names = modeLabels(mode);
    return Object.keys(names)
      .filter((r) => roles?.[r] > 0)
      .map((r) => language === 'en' ? `${names[r]} ×${roles[r]}` : `${roles[r]}${names[r]}`)
      .join(' · ');
  }
  function requestedTable() {
    const query = new URLSearchParams(location.search);
    const mode = query.get('new') ?? 'classic';
    if (!['classic', 'oneNight'].includes(mode)) return null;
    const size = Number(query.has('new') && query.has('size') ? query.get('size') : mode === 'oneNight' ? 6 : 9);
    if (!Number.isInteger(size) || size < (mode === 'oneNight' ? 3 : 6) || size > 20) return null;
    return { mode, size };
  }
  let openingTable = false;
  const pendingKeys = new Map();
  // An entry key outlives reloads and redrawn forms until its seat is confirmed, so retrying a
  // create or join whose response was lost reaches the seat the server already made. A join key
  // is kept per device, like the saved seat; a create key per tab, so a host can open several rooms.
  function pendingKey(scope, device = false, seed = '') {
    const keyName = tag('pending:' + scope);
    let entryKey = pendingKeys.get(keyName);
    try { entryKey ||= (device ? localStorage : sessionStorage).getItem(keyName); } catch {}
    entryKey ||= seed || nonce();
    pendingKeys.set(keyName, entryKey);
    try { (device ? localStorage : sessionStorage).setItem(keyName, entryKey); } catch {}
    return entryKey;
  }
  function settleKey(scope, device = false) {
    const keyName = tag('pending:' + scope);
    pendingKeys.delete(keyName);
    try { (device ? localStorage : sessionStorage).removeItem(keyName); } catch {}
  }
  async function quickStart(button) {
    const config = requestedTable();
    if (openingTable || !config) return;
    openingTable = true;
    button.disabled = true;
    const error = byId('quick-error');
    error.textContent = '';
    const scope = config.mode + ':' + config.size;
    try {
      await loadSetup();
      if (!preset(config.size, config.mode)) throw new Error(T("这个主机没有对应的推荐板子，请选择其他人数或玩法。", "This setup is unavailable on this host. Choose another mode or table size."));
      const entryKey = pendingKey(scope);
      const name = storage.get('nickname') || T("房主", "Host");
      const data = await api('/api/rooms', { method: 'POST', payload: { name, entryKey, config } });
      startRoom(data.code, data.token, data);
      settleKey(scope);
    } catch (e) {
      error.textContent = e.message;
      button.disabled = false;
    } finally {
      openingTable = false;
    }
  }
  function showHome() {
    window.drawLandscape?.(null);
    const remembered = storage.get('recent');
    const ready = requestedTable();
    const choice = ready || { mode: 'classic', size: 9 };
    const examples = [
      { mode: 'classic', size: 9, title: T("标准预女猎", "Seer, Witch & Hunter"), detail: T("经典狼人杀", "Classic Werewolf") },
      { mode: 'classic', size: 20, title: T("二十人屠边", "Twenty-player classic"), detail: T("经典狼人杀", "Classic Werewolf") },
      { mode: 'oneNight', size: 6, title: T("一夜狼", "One Night"), detail: T("一夜一投", "One night, one vote") },
    ];
    const boards = examples
      .map(({ mode, size, title, detail }, i) => {
        const p = preset(size, mode);
        const roster = p ? rolesSummary(p.roles, mode).split(' · ').map(label => `<span>${escape(label)}</span>`).join(' ') : T("查看推荐角色", "See recommended roles");
        return `<button class="board" data-do="create" data-size="${size}" data-mode="${mode}">
        <span class="board-top"><i class="board-icon" aria-hidden="true"><b class="${artClasses[i]}"></b></i>
        <span><span class="board-name">${title}</span><span class="board-size">${detail} · ${size} ${T("人", "players")}</span></span></span>
        <span class="board-roles">${roster}</span></button>`;
      })
      .join('');
    main.innerHTML = `<section class="hero" aria-labelledby="home-title"><canvas class="hero-art" aria-hidden="true"></canvas>
      <div class="hero-content"><div class="eyebrow">${T("面对面狼人杀", "Face-to-face Werewolf")}</div><h1 id="home-title"><span>${T("天黑，", "Night falls.")}</span><wbr><span>${T("请闭眼。", "Close your eyes.")}</span></h1>
      <p>${ready ? `${choice.size} ${T("人", "players · ")}${modeName(choice)} ${T("· 系统主持，房主也拿牌。", "· The app moderates. The host plays too.")}` : T("开桌链接的人数或玩法无效，请重新选择。", "This link has an invalid mode or size. Choose a new setup.")}</p>
      <div class="hero-actions"><button class="btn-hero" data-do="${ready ? 'quick-start' : 'create'}"><i class="plus-icon" aria-hidden="true"></i>${ready ? T("开桌并入座", "Host a table") : T("选择玩法", "Choose mode")}</button><button class="btn-ghost" data-do="join">${T("加入房间", "Join a room")}</button></div>
      <button class="hero-settings" data-do="create" data-mode="${choice.mode}" data-size="${choice.size}">${T("调整玩法、人数或称呼", "Change mode, players or nickname")}</button><p id="quick-error" role="alert"></p></div></section>
      <div class="home-tools"><section aria-labelledby="boards-title"><div class="section-heading"><h2 id="boards-title">${T("推荐板子", "Recommended setups")}</h2><button class="text-btn" data-do="custom">${T("自选人数与角色", "Choose seats & roles")}</button></div><div class="boards">${boards}</div>
      <button class="btn-alt plan-entry" data-do="plan">${T("规划牌桌", "Plan a table")}</button></section>
      ${homeAccessPanel()}</div>
      <div class="home-foot"><i class="dot"></i><span>${T("经典 6–20 人 · 一夜狼 3–20 人", "Classic 6–20 · One Night 3–20 players")}</span>${remembered && storage.get('seat:' + remembered) ? `<button class="text-btn" data-do="resume" data-code="${escape(remembered)}">${T("返回我的牌桌", "Return to my table")}</button>` : ''}</div>`;
    window.drawLandscape?.(main.querySelector('canvas'));
  }
  async function loadSetup() {
    if (realtime) return;
    if (!setupPending) {
      setupPending = api('/api/setup')
        .then((setup) => {
          presets = setup.presets;
          oneNightPresets = setup.oneNightPresets || [];
          oneNightLabels = setup.oneNightRoleLabels || {};
          startUrls = Array.isArray(setup.startUrls) ? setup.startUrls : [];
          labels = setup.roleLabels;
          realtime = setup.realtime === 'poll' ? 'poll' : 'sse';
        })
        .finally(() => {
          setupPending = undefined;
        });
    }
    await setupPending;
  }
  function accessibleLinks(alternatives, code) {
    const links = new Set();
    const loopback = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i;
    // A reachable browser origin already identifies the right route and protocol.
    const addresses = realtime !== 'poll' && loopback.test(location.hostname)
      ? alternatives : [location.origin];
    for (const address of addresses) {
      let link;
      try { link = new URL(address); } catch { continue; }
      if (loopback.test(link.hostname) || !['http:', 'https:'].includes(link.protocol)) continue;
      const share = new URL('/', link.origin);
      if (code) share.searchParams.set('room', code);
      links.add(share.href);
    }
    return [...links];
  }

  function homeAccessPanel() {
    if (!realtime) return '';
    const links = accessibleLinks(startUrls);
    const hint = realtime === 'poll'
      ? T("手机联网后扫码，即可在浏览器中建房或加入房间。同一 Wi-Fi 和移动网络都可以。", "Scan to host or join in your browser. Wi-Fi and mobile data both work.")
      : T("手机和电脑连接同一 Wi-Fi 后扫码。电脑保持运行，第一位玩家可以在手机上开房。", "Connect your phone and computer to the same Wi-Fi and scan. Keep the computer running while you play.");
    return `<section class="panel home-access" aria-labelledby="start-heading">
      <div><h2 id="start-heading">${T("用手机开桌", "Play on your phone")}</h2><p class="subtle">${links.length ? hint : T("请从手机可访问的网络地址打开首页，以获取扫码入口。", "Open this page at an address reachable from your phone to get a QR code.")}</p></div>
      ${links.length ? qrControls('start', links) : ''}
    </section>`;
  }
  async function openPlan(mode, size) {
    const title = T('规划牌桌', 'Plan a table');
    if (!realtime) {
      openDialog(title, `<p role="status">${T('正在读取推荐牌组…', 'Loading recommended decks…')}</p>`, 'plan');
      try {
        await loadSetup();
      } catch (e) {
        if (currentDialog === 'plan') openDialog(title, `<p role="alert">${escape(e.message)}</p><button class="btn-alt" data-do="plan">${T('重试', 'Try again')}</button>`, 'plan');
        return;
      }
      if (currentDialog !== 'plan') return;
    }
    const choice = requestedTable();
    mode ||= choice?.mode ?? 'classic';
    if (!modePresets(mode).length) mode = mode === 'classic' ? 'oneNight' : 'classic';
    if (!modePresets(mode).length) {
      openDialog(title, `<p>${T('当前主机没有推荐牌组。', 'This server has no recommended decks.')}</p>`, 'plan');
      return;
    }
    size = supportedPlanSize(mode, size || choice?.size);
    const modes = [['classic', T('经典狼人杀', 'Classic Werewolf')], ['oneNight', T('一夜狼', 'One Night')]]
      .filter(([key]) => modePresets(key).length)
      .map(([key, label]) => `<option value="${key}" ${key === mode ? 'selected' : ''}>${label}</option>`).join('');
    openDialog(title, `<div class="form-stack"><div class="form-grid">
      <label class="field">${T('玩法', 'Game mode')}<select id="plan-mode">${modes}</select></label>
      <label class="field">${T('玩家人数', 'Players')}<select id="plan-size">${sizeOptions(mode, size)}</select></label>
      </div><div id="plan-result" class="form-stack"></div></div>`, 'plan');
    updatePlan();
  }
  function supportedPlanSize(mode, size) {
    return (preset(size, mode) || preset(mode === 'oneNight' ? 6 : 9, mode) || modePresets(mode)[0]).size;
  }
  function updatePlan() {
    const mode = byId('plan-mode').value;
    const size = Number(byId('plan-size').value);
    const { roles } = preset(size, mode);
    const cards = Object.values(roles).reduce((sum, n) => sum + n, 0);
    const names = modeLabels(mode);
    const roster = Object.entries(roles).filter(([, count]) => count)
      .map(([role, count]) => `<li>${escape(names[role])}<b>×${count}</b></li>`).join('');
    const path = '/?new=' + mode + '&size=' + size;
    const links = accessibleLinks(startUrls).map(base => new URL(path, base).href);
    byId('plan-result').innerHTML = `<section class="plan-deck" aria-live="polite">
      <h3>${T('推荐牌组', 'Recommended deck')}</h3>
      <p>${T(`${size} 个座位`, `${size} seats`)}${mode === 'oneNight' ? T(' ＋ 3 张中央牌', ' + 3 center cards') : ''} · ${T(`共 ${cards} 张牌`, `${cards} cards`)}</p>
      <ul>${roster}</ul></section>
      <div><h3>${T('房主开桌链接', 'Host setup link')}</h3>
      <p class="subtle">${T('房主打开此设置后，点「开桌并入座」即可创建房间并获得玩家邀请码。', 'The host opens this setup and taps “Host a table” to create the room and get the player invite.')}</p>
      ${links.length ? qrControls('plan', links) : `<p class="plan-no-network">${T('如需分享到手机，请用电脑的局域网地址打开此页。', 'To share with a phone, open this page at the computer’s Wi-Fi address.')}</p>`}</div>
      <a class="btn plan-open" id="plan-open" href="${escape(path)}">${T('在本机打开此设置', 'Open setup on this device')}</a>`;
  }
  function rules(mode = current?.config.mode || 'classic') {
    const classicRules = [
      [
        T("开局与胜负", "Setup and victory"),
        T("6–20 人各自用手机领牌。所有狼人出局，好人胜。全部平民或全部神职出局，狼人胜。", "Each of the 6–20 players gets a private card. The village wins by eliminating every werewolf. The wolves win by eliminating either every ordinary villager or every special village role."),
      ],
      [
        T("夜间行动", "Night actions"),
        T("狼人可发送预设暗号并投刀票，最高票并列或全体弃刀则空刀。预言家查验一位其他玩家的阵营。守卫可守自己，不能连续两夜守同一人。", "Wolves use preset signals and vote on a target. A tie or unanimous pass means no attack. The Seer checks one other player's team. The Guard can protect themselves but cannot protect the same seat two nights in a row."),
      ],
      [
        T("女巫与猎人", "Witch and Hunter"),
        T("女巫有一瓶解药和一瓶毒药，每夜最多用一瓶，不能自救。同一玩家当夜被守护又被救仍会出局。猎人被刀或被放逐可带走一人，被毒无法开枪。", "The Witch has one antidote and one poison, and may use one potion per night. No self-save. A player both guarded and saved still dies. A Hunter killed by wolves or exiled may shoot another player. A poisoned Hunter cannot shoot."),
      ],
      [
        T("警长竞选", "Sheriff election"),
        T("启用警长后，首日先竞选，再公布死讯。警上玩家依次发言，可退水。由原警下玩家投票。同票者再发言和复投，再平则警徽流失。", "When enabled, the election happens before the first dawn announcement. Candidates speak in order and may withdraw. Only players who did not originally run can vote. A tie leads to speeches and a runoff. A second tie leaves the badge unclaimed."),
      ],
      [
        T("发言与放逐", "Speaking and exile"),
        T("按座次发言，警长最后。倒计时结束自动过麦，也可提前结束。放逐时警长计 1.5 票，其他人各 1 票。平票者进入 PK，由其他存活玩家复投，再平则无人出局。警长出局可移交或撕毁警徽。", "Speak in seat order, with the sheriff last. The timer passes the turn, or the speaker can finish early. In exile votes the sheriff has 1.5 votes and everyone else has one. Tied players speak before the other survivors vote again. Another tie means no exile. An eliminated sheriff may pass or discard the badge."),
      ],
    ];
    const oneNightRules = [
      [
        T("一夜一投", "One night, one vote"),
        T("3–10 人采用基础玩法，11–20 人使用本桌的大桌扩展。洗入比玩家多三张的身份牌，每人一张，另有三张中央牌。全局只有一个夜晚、一次全桌讨论和一次同时投票。", "With 3–10 players use the base rules. With 11–20 use this game's large-table variant. Deal a card to each player and put three more in the center. Play one night, one shared discussion and one simultaneous vote."),
      ],
      [
        T("起手身份与最终身份", "Starting and final roles"),
        T("每个人按起手身份行动。手机同时收集选择，上帝按角色次序处理查验和换牌，结果私下显示。换到新角色后，胜负随最终身份改变。", "Act as your starting role. Phones collect your choices, then the game resolves checks and swaps in role order. Results are private. Your final card determines which team you win with."),
      ],
      [
        T("谁能看到什么", "Who sees what"),
        T("狼人互认，孤狼可查看一张中央牌。爪牙认识起手狼人。两名共济会成员互认。预言家可看一名其他玩家或两张中央牌。", "Wolves see one another. A lone wolf may see one center card. The Minion sees the starting wolves. Masons recognize each other. The Seer may look at one other player's card or two center cards."),
      ],
      [
        T("谁会换牌", "Who swaps cards"),
        T("强盗可与一位玩家交换并查看换来的牌。捣蛋鬼可交换另外两人的身份。酒鬼必须与一张中央牌交换，超时默认选第一张。失眠者在最后查看自己的身份。", "The Robber can trade with a player and see the card they took. The Troublemaker can swap two other players. The Drunk must trade with a center card, defaulting to card 1 on timeout. The Insomniac sees their own role last."),
      ],
      [
        T("讨论与投票", "Discussion and voting"),
        T("整桌共用一段讨论时间。全员准备好或时间到即投票，每人投给一位其他玩家，超时计弃票。最高票至少两票时所有并列第一者出局，否则无人出局。", "Everyone shares one discussion timer. Voting starts when everyone is ready or time runs out. Vote for one other player. A missed vote counts as an abstention. All players tied for the most votes are eliminated if they have at least two votes each. Otherwise nobody is eliminated."),
      ],
      [
        T("胜负", "Who wins"),
        T("按结算时的身份判断。有狼在桌时，至少一狼出局则村民方胜，所有狼存活则狼方胜。无狼在桌时，全员存活则村民方胜。有爪牙在桌且其他玩家出局则爪牙胜，其他情况无人获胜。", "Use final cards. If any wolves are seated, the village wins if at least one wolf is eliminated, otherwise the wolves win. With no seated wolves, the village wins if everyone survives. A seated Minion wins alone if someone other than the Minion is eliminated. Otherwise nobody wins."),
      ],
    ];
    const parts = mode === 'oneNight' ? oneNightRules : classicRules;
    openDialog(
      T("游戏规则", "Game rules"),
      `<div class="history-filters" aria-label="${T("选择玩法规则", "Game mode")}">${[
        ['classic', T("经典狼人杀", "Classic Werewolf")],
        ['oneNight', T("一夜狼", "One Night")],
      ]
        .map(
          ([id, title]) =>
            `<button data-do="rules" data-mode="${id}" aria-pressed="${mode === id}">${title}</button>`,
        )
        .join(
          '',
        )}</div><p class="rules-guide"><button class="text-btn" data-do="guide" data-mode="${mode}">${T("查看本玩法身份图鉴", "Explore roles for this mode")}</button></p><div class="rule-list">${parts.map(([title, copy]) => `<section><h3>${title}</h3><p>${copy}</p></section>`).join('')}</div>${window.moonTableTalk?.(mode, language) || ''}`,
      'rules',
    );
  }
  function guideFields(entry) {
    return `<dl class="role-facts"><div><dt>${T("行动要点", "How to play")}</dt><dd>${escape(entry.tip)}</dd></div><div><dt>${T("获胜条件", "How to win")}</dt><dd>${escape(entry.win)}</dd></div></dl>`;
  }
  function showGuide(mode) {
    if (mode !== 'oneNight') mode = 'classic';
    if (!window.moonRoleGuide) {
      openDialog(T("身份图鉴", "Role guide"), `<p>${T("身份说明暂时未加载。网络恢复后可刷新页面重试。", "The role guide has not loaded. Refresh once your connection is back.")}</p>`, 'guide');
      return;
    }
    const roster = current && (current.config.mode || 'classic') === mode ? current.config.roles : null;
    const cards = window.moonRoleGuide.list(mode, language).map(entry => {
      const count = roster ? Number(roster[entry.role]) || 0 : null;
      const amount = count === null ? '' : ` · ${count ? T("本桌 ", "At this table: ") + count + T(" 张", " cards") : T("本桌未使用", "Not in this setup")}`;
      return `<details name="guide-role" class="guide-card"><summary><span class="guide-seal ${['wolf', 'minion'].includes(entry.role) ? 'wolf-camp' : ''}" aria-hidden="true">${escape(entry.name.slice(0, 1))}</span><span><b>${escape(entry.name)}</b><small>${escape(entry.camp + amount)}</small></span><i aria-hidden="true"></i></summary><div class="guide-copy"><p>${escape(entry.ability)}</p>${guideFields(entry)}</div></details>`;
    }).join('');
    const tabs = [['classic', T("经典狼人杀", "Classic Werewolf")], ['oneNight', T("一夜狼", "One Night")]].map(([key, title]) =>
      `<button data-do="guide" data-mode="${key}" aria-pressed="${key === mode}">${title}</button>`
    ).join('');
    const intro = mode === 'oneNight'
      ? T("每人一张起手牌，中央另有三张。按起手身份行动，按最终身份判胜。", "Each player starts with one card and three cards stay in the center. Act as your starting role and score as your final role.")
      : T("好人分为平民和神职。警长由竞选产生，放逐投票时有 1.5 票。", "The village includes ordinary villagers and special roles. The elected sheriff has 1.5 votes in exile ballots.");
    openDialog(T("身份图鉴", "Role guide"), `<div class="history-filters guide-modes" aria-label="${T("选择图鉴玩法", "Role guide mode")}">${tabs}</div><p class="guide-intro">${intro}</p><div class="guide-list">${cards}</div>`, 'guide');
  }
  function durationOptions(values, initial) {
    return [...new Set([...values, initial])]
      .sort((a, b) => a - b)
      .map(
        (s) =>
          `<option value="${s}" ${s === initial ? 'selected' : ''}>${s} ${T("秒", "s")}</option>`,
      )
      .join('');
  }
  function preset(size, mode = 'classic') {
    return modePresets(mode).find((p) => p.size === Number(size));
  }
  function sizeOptions(mode, selected) {
    return modePresets(mode)
      .map(
        (p) =>
          `<option value="${p.size}" ${p.size === selected ? 'selected' : ''}>${p.size} ${T("人", "players")}${mode === 'oneNight' && p.size > 10 ? T(" · 大桌扩展", " · large table") : ''}</option>`,
      )
      .join('');
  }
  function clockFields(cfg) {
    const one = isOneNight(cfg);
    const speechChoices = one
      ? [15, 30, 60, 90, 120, 180, 240, 300, 450, 600]
      : [15, 30, 45, 60, 90, 120, 180];
    return `<div class="form-grid"><label class="field">${one ? T("全桌讨论时长", "Discussion timer") : T("每人发言时长", "Time per speaker")}<select name="speechSeconds">${durationOptions(speechChoices, cfg.speechSeconds)}</select></label>${one ? '' : `<label class="field">${T("警长竞选", "Sheriff election")}<select name="sheriff"><option value="yes" ${cfg.sheriff ? 'selected' : ''}>${T("启用 · 1.5 票", "On · 1.5 votes")}</option><option value="no" ${cfg.sheriff ? '' : 'selected'}>${T("关闭", "Off")}</option></select></label>`}</div>
      <details class="fold"><summary>${T("夜间与投票时限", "Night and voting timers")}</summary><div class="form-grid"><label class="field">${T("夜间行动窗口", "Night actions")}<select name="nightSeconds">${durationOptions([10, 15, 20, 25, 30, 45, 60, 90], cfg.nightSeconds)}</select></label><label class="field">${T("投票窗口", "Voting")}<select name="voteSeconds">${durationOptions([10, 15, 20, 30, 45, 60, 90], cfg.voteSeconds)}</select></label></div></details>`;
  }
  function defaults(mode, size) {
    const one = mode === 'oneNight';
    return {
      mode,
      size,
      roles: preset(size, mode).roles,
      sheriff: !one,
      speechSeconds: one ? 180 : 45,
      nightSeconds: one ? 45 : 25,
      voteSeconds: 20,
    };
  }
  async function openCreate(
    size = 9,
    custom = false,
    edit = false,
    mode = 'classic',
  ) {
    try {
      await loadSetup();
    } catch (e) {
      note(e.message);
      return;
    }
    if (edit) mode = current.config.mode || 'classic';
    if (!modePresets(mode).length) {
      note(T("此主机尚未开放这种玩法。", "This host does not offer that mode."));
      return;
    }
    const cfg = edit ? current.config : defaults(mode, size);
    const customized =
      custom ||
      Object.keys(modeLabels(mode)).some(
        (r) =>
          Number(cfg.roles[r] || 0) !==
          Number(preset(cfg.size, mode)?.roles[r] || 0),
      );
    const nameField = edit
      ? ''
      : `<label class="field">${T("你的称呼", "Your nickname")}<input name="name" required maxlength="16" autocomplete="nickname" placeholder="${T("其他玩家看到的名字", "Name shown to other players")}" value="${escape(storage.get('nickname') || T("房主", "Host"))}"></label>`;
    openDialog(
      edit ? T("修改本桌设置", "Edit table settings") : T("创建房间", "Create a room"),
      `<form id="create-form" class="form-stack" data-edit="${edit}" data-key="${nonce()}">${nameField}
      <label class="field">${T("玩法", "Game mode")}<select name="gameMode"><option value="classic" ${mode === 'classic' ? 'selected' : ''}>${T("经典狼人杀 · 多轮屠边", "Classic Werewolf · multiple rounds")}</option>${oneNightPresets.length ? `<option value="oneNight" ${mode === 'oneNight' ? 'selected' : ''}>${T("一夜狼 · 一夜一投", "One Night · single round")}</option>` : ''}</select></label>
      <div class="form-grid"><label class="field">${T("玩家人数", "Players")}<select name="size">${sizeOptions(mode, cfg.size)}</select></label><label class="field">${T("角色配置", "Role setup")}<select name="mode"><option value="preset" ${customized ? '' : 'selected'}>${T("推荐板子", "Recommended setups")}</option><option value="custom" ${customized ? 'selected' : ''}>${T("自选角色", "Custom roles")}</option></select></label></div><div id="role-fields"></div>
      <div id="clock-fields" class="form-stack">${clockFields(cfg)}</div><p class="form-error" role="alert"></p><button class="btn fill" type="submit">${edit ? T("保存设置", "Save settings") : T("创建并入座", "Create & take a seat")}</button></form>`,
      'create',
    );
    drawRoleFields(cfg.roles);
  }
  function roleMax(role, size, mode) {
    if (mode === 'oneNight') {
      if (role === 'mason') return 2;
      if (role === 'wolf') return size > 10 ? Math.floor(size / 3) : 2;
      if (role === 'villager') return size > 10 ? size + 2 : 3;
    } else {
      if (role === 'wolf') return Math.floor((size - 1) / 2);
      if (role === 'villager') return size - 2;
    }
    return 1;
  }
  function drawRoleFields(roles) {
    const f = byId('create-form');
    if (!f) return;
    const size = Number(f.elements.size.value),
      mode = f.elements.gameMode.value;
    const one = mode === 'oneNight';
    const explanation = one
      ? `<p class="subtle">${size > 10 ? T("大桌扩展。", "Large-table variant. ") : ''}${size} ${T("个座位 ＋ 3 张中央牌，共", "seats + 3 center cards =")} ${size + 3} ${T("张。一夜行动后直接讨论和投票。", "cards. Discuss and vote after one night.")}</p>`
      : '';
    const fields = byId('role-fields');
    if (f.elements.mode.value === 'preset') {
      fields.innerHTML =
        explanation +
        `<p class="private-note role-summary">${escape(rolesSummary(preset(size, mode).roles, mode))}</p>`;
      return;
    }
    fields.innerHTML =
      explanation +
      `<div class="role-grid">${Object.entries(modeLabels(mode))
        .map(([r, label]) => {
          const value = roles?.[r] || 0;
          const input =
            r === 'mason'
              ? `<select name="role_mason"><option value="0" ${value ? '' : 'selected'}>0</option><option value="2" ${value ? 'selected' : ''}>2</option></select>`
              : `<input type="number" name="role_${r}" min="${r === 'wolf' ? 1 : 0}" max="${roleMax(r, size, mode)}" step="1" required value="${value}">`;
          return `<label class="field">${escape(label)}${input}</label>`;
        })
        .join(
          '',
        )}</div><p class="subtle role-total">${T("已选", "Selected")} <b id="role-total"></b> / ${size + (one ? 3 : 0)} ${T("张牌", "cards")}</p>${one ? `<p class="subtle">${T("失眠者需搭配强盗或捣蛋鬼。", "Include the Robber or Troublemaker when using the Insomniac.")}</p>` : ''}`;
    updateRoleTotal();
  }
  function updateRoleTotal() {
    const f = byId('create-form'),
      out = byId('role-total');
    if (f && out)
      out.textContent = Object.keys(
        modeLabels(f.elements.gameMode.value),
      ).reduce((sum, r) => sum + Number(f.elements['role_' + r].value), 0);
  }
  function openJoin(code = '', entryKey = nonce()) {
    openDialog(
      T("加入房间", "Join a room"),
      `<form id="join-form" class="form-stack" data-key="${entryKey}"><label class="field">${T("六位房间号", "Six-digit room code")}<input class="join-code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" placeholder="000000" required value="${escape(code)}"></label><label class="field">${T("你的称呼", "Your nickname")}<input name="name" maxlength="16" autocomplete="nickname" placeholder="${T("其他玩家看到的名字", "Name shown to other players")}" value="${escape(storage.get('nickname'))}"></label><p class="subtle">${T("打开房主分享的游戏地址，输入六位房间号即可入座。", "Open the host's game link and enter the six-digit code to take a seat.")}</p><p class="form-error" role="alert"></p><button class="btn fill" type="submit">${T("加入牌桌", "Take a seat")}</button></form>`,
      'join',
    );
  }
  function collectConfig(f) {
    const size = Number(f.elements.size.value),
      mode = f.elements.gameMode.value;
    const config = {
      size,
      mode,
      sheriff: mode === 'classic' && f.elements.sheriff.value === 'yes',
    };
    for (const key of ['nightSeconds', 'voteSeconds', 'speechSeconds'])
      config[key] = Number(f.elements[key].value);
    if (f.elements.mode.value === 'custom') {
      config.roles = Object.fromEntries(
        Object.keys(modeLabels(mode)).map((r) => [
          r,
          Number(f.elements['role_' + r].value),
        ]),
      );
      const cards = size + (mode === 'oneNight' ? 3 : 0);
      if (Object.values(config.roles).reduce((a, b) => a + b, 0) !== cards)
        throw new Error(`${T("角色总数必须正好是", "Select exactly")} ${cards} ${T("张。", "cards.")}`);
    }
    return config;
  }
  function stopRoom() {
    verifyingHost?.abort();
    verifyingHost = null;
    controller?.abort();
    controller = null;
    clearTimeout(pollingTimer);
    clearTimeout(streamTimer);
    streamOnline = false;
    seat = null;
    current = null;
    privateFor = null;
    lastSnapshot = '';
    newestTime = -1;
    lastLinks = [];
    networkMessage = '';
  }
  function startRoom(code, token, packet) {
    stopRoom();
    closeDialog();
    setUrl(code);
    historyFilter = 'all';
    seat = { code, token };
    controller = new AbortController();
    retryDelay = 800;
    const saved = storage.set('seat:' + code, token);
    storage.set('recent', code);
    if (!saved) note(T("此浏览器无法保存座位。请在本局中保持此页打开。", "This browser cannot save your seat. Keep this tab open during the game."));
    if (packet) accept(packet);
    else
      main.innerHTML =
        `<section class="panel"><h1>${T("正在返回牌桌", "Rejoining your table")}</h1><p id="network" class="network"></p><button class="text-btn" data-do="home">${T("返回首页", "Home")}</button></section>`;
    const session = seat;
    connectStream(session, controller.signal);
    poll(session, controller.signal);
  }

  async function openHostCard(code, token) {
    verifyingHost?.abort();
    const request = new AbortController();
    verifyingHost = request;
    if (!current) main.innerHTML = `<section class="panel"><h1>${T("正在验证房主座位", "Checking the host seat")}</h1></section>`;
    try {
      if (!/^\d{6}$/.test(code || '') || !/^[a-f0-9]{64}$/.test(token)) {
        throw new Error(T("房主卡格式不正确，请重新打开部署时保存的私人房主卡。", "This host card has an invalid format. Reopen the private card saved at setup."));
      }
      const packet = await api('/api/rooms/' + code, { token, signal: request.signal });
      if (request.signal.aborted) return;
      if (packet.code !== code || packet.view?.code !== code || packet.view.me?.isHost !== true) {
        throw new Error(T("这张卡无法验证为本桌房主，请使用部署时保存的私人房主卡。", "This card does not match the host seat. Reopen the private card saved at setup."));
      }
      startRoom(code, token, packet);
    } catch (err) {
      if (request.signal.aborted) return;
      verifyingHost = null;
      setUrl(seat?.code || null);
      if (current) renderRoom();
      else showHome();
      const message = err.status === 401 || err.status === 404
        ? T("房间或房主凭证已失效。可以创建新房间，或回到此浏览器原有的座位。", "This room or host card has expired. Start a new room or return to the seat saved in this browser.")
        : err.message + T(" 网络恢复后也可重新打开私人房主卡。", " Reopen the private host card when your connection returns.");
      openDialog(T("房主座位未打开", "Could not open host seat"),
        `<p>${escape(message)}</p><div class="row"><button class="btn-alt" data-do="close">${current ? T("返回牌桌", "Return to table") : T("返回首页", "Home")}</button></div>`,
        'host-card-error');
    }
  }
  function accept(packet) {
    if (
      !seat ||
      packet.view?.code !== seat.code ||
      packet.serverTime < newestTime
    )
      return;
    if (current && packet.view.phaseId < current.phaseId) return;
    newestTime = packet.serverTime;
    serverOffset = packet.serverTime - Date.now();
    lastLinks = packet.joinUrls || [];
    const next = packet.view;
    if (current && current.phaseId !== next.phaseId) privateFor = null;
    const snap = JSON.stringify({ ...next, serverNow: undefined });
    if (
      actionPhase !== undefined &&
      actionPhase !== next.phaseId &&
      ['action', 'ready'].includes(currentDialog)
    ) {
      closeDialog();
      note(next.phase === 'lobby' ? T('本桌设置或座位已变更，请重新查看规则。', 'The setup or seats changed. Review the updated rules.') : T('已进入下一环节。', 'The next phase has started.'));
    }
    current = next;
    if (realtime === 'poll' && next.phase === 'finished')
      clearTimeout(pollingTimer);
    setNetwork('');
    if (snap !== lastSnapshot) {
      lastSnapshot = snap;
      if (next.me.isHost) window.moonBell?.update(next);
      renderRoom();
    }
    updateClock();
  }
  function setNetwork(message) {
    networkMessage = message;
    const el = byId('network');
    if (el) el.textContent = message;
  }
  async function connectStream(session, signal) {
    if (signal.aborted) return;
    try {
      await loadSetup();
      if (signal.aborted || realtime === 'poll') return;
      const { watchRoom } = await import('/live.js');
      if (signal.aborted) return;
      await watchRoom(
        session.code,
        session.token,
        (data) => {
          if (seat === session) {
            streamOnline = true;
            accept(data);
          }
        },
        signal,
      );
    } catch {}
    if (signal.aborted) return;
    streamOnline = false;
    if (realtime !== 'poll')
      streamTimer = setTimeout(() => connectStream(session, signal), 3500);
  }
  async function poll(session, signal) {
    if (signal.aborted) return;
    const previous = current;
    try {
      const packet = await api('/api/rooms/' + session.code, {
        token: session.token,
        signal,
        cacheTag: realtime === 'poll' ? session.tag || '' : undefined,
      });
      if (seat !== session) return;
      retryDelay = 800;
      if (realtime !== 'poll' || current === previous) {
        if (packet.unchanged) {
          if (
            Number.isFinite(packet.serverTime) &&
            packet.serverTime >= newestTime
          ) {
            newestTime = packet.serverTime;
            serverOffset = packet.serverTime - Date.now();
            updateClock();
          }
          setNetwork('');
        } else if (
          packet.serverTime >= newestTime &&
          (!current || packet.view.phaseId >= current.phaseId)
        ) {
          session.tag = packet.tag;
          accept(packet);
        }
      }
    } catch (e) {
      if (signal.aborted || seat !== session) return;
      if (e.status === 401 || e.status === 404) {
        stopRoom();
        storage.remove('seat:' + session.code);
        if (storage.get('recent') === session.code) storage.remove('recent');
        setUrl(null);
        showHome();
        openJoin(session.code);
        body.querySelector('.form-error').textContent = e.message;
        return;
      }
      setNetwork(e.message + T(" 正在自动重连…", " Reconnecting…"));
      retryDelay = Math.min(8000, retryDelay * 2);
    }
    if (
      !signal.aborted &&
      !(realtime === 'poll' && current?.phase === 'finished')
    )
      pollingTimer = setTimeout(
        () => poll(session, signal),
        streamOnline
          ? 9500
          : Math.max(document.hidden ? 4000 : 1000, retryDelay),
      );
  }
  function updateClock() {
    const t = byId('clock');
    if (!t || !current?.deadline) return;
    const n = Math.max(
      0,
      Math.ceil((current.deadline - (Date.now() + serverOffset)) / 1000),
    );
    const value = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
    if (t.textContent !== value) {
      t.textContent = value;
      t.parentElement.classList.toggle('time-low', n <= 10);
    }
  }
  function seatNumber(n) {
    return T(`${n} 号`, `#${n}`);
  }
  function seatLabel(n) {
    const p = current?.players.find((x) => x.seat === Number(n));
    return p ? `${seatNumber(p.seat)} ${p.name}` : seatNumber(n);
  }
  function inviteLinks() {
    return accessibleLinks(lastLinks, current.code);
  }
  function setupPanel() {
    const { config } = current;
    const one = isOneNight(config);
    const timing = one
      ? `${T("全桌讨论", "Table discussion")} ${config.speechSeconds} ${T("秒 · 中央 3 张牌", "s · 3 center cards")}`
      : `${T("每人发言", "Per speaker")} ${config.speechSeconds} ${T("秒 ·", "s ·")} ${config.sheriff ? T("警长 1.5 票", "Sheriff: 1.5 votes") : T("无警长", "No sheriff")}`;
    return `<section class="panel" id="table-settings"><div class="panel-head"><h2>${T("本桌设置", "Table settings")}</h2>${current.phase === 'lobby' && current.me.isHost ? `<button class="text-btn" data-do="edit-config">${T("修改", "Edit")}</button>` : ''}</div>
      <h3>${escape(modeName(config))} · ${config.size} ${T("人", "players")}</h3><p>${escape(rolesSummary(config.roles, config.mode))}</p><p class="subtle">${timing}</p><p class="subtle">${T("夜间", "Night")} ${config.nightSeconds} ${T("秒 · 投票", "s · Vote")} ${config.voteSeconds} ${T("秒", "s")}</p></section>`;
  }
  function seatPanel() {
    const v = current,
      available = [];
    for (let n = 1; n <= v.config.size; n++) {
      const p = v.players.find((x) => x.seat === n);
      if (!p) {
        available.push(
          `<div class="seat empty"><b>${n}</b><div><span>${T("空位", "Open seat")}</span></div></div>`,
        );
        continue;
      }
      const meta = [
        p.seat === v.me.seat ? T("我", "You") : null,
        p.seat === v.hostSeat ? T("房主", "Host") : null,
        v.phase === 'lobby' ? (p.ready ? T('已准备', 'Ready') : T('未准备', 'Not ready')) : null,
        p.sheriff ? T("警长", "Sheriff") : null,
        !p.alive ? T("已出局", "Eliminated") : null,
        p.role
          ? isOneNight(v.config)
            ? T("起手 ", "Started as ") +
              modeLabels('oneNight')[p.originalRole] +
              T(" → 最终 ", " → now ") +
              modeLabels('oneNight')[p.role]
            : modeLabels('classic')[p.role]
          : null,
      ]
        .filter(Boolean)
        .join(' · ');
      available.push(
        `<div class="seat ${p.alive ? '' : 'out'} ${p.seat === v.me.seat ? 'my-seat' : ''}"><b>${p.seat}</b><div><span>${escape(p.name)}</span>${meta ? `<small>${escape(meta)}</small>` : ''}</div></div>`,
      );
    }
    return `<section class="panel"><div class="panel-head"><h2>${T("桌上座位", "Seats")}</h2><span class="tag">${v.phase === 'lobby' ? v.players.length + ' / ' + v.config.size + T(" 已入座", " seated") : v.players.filter((p) => p.alive).length + T(" 人存活", " alive")}</span></div><div class="seats">${available.join('')}</div></section>`;
  }
  function sharePanel() {
    const links = inviteLinks();
    const network =
      realtime === 'poll'
        ? T("扫码或打开分享的链接加入。", "Scan or open the invite link to join.")
        : T("连接同一 Wi-Fi 后，扫码或打开入桌链接。", "Join the same Wi-Fi and scan or open the invite link.");
    return `<section class="panel share-panel"><h2>${T("邀请同桌玩家", "Invite players")}</h2><p class="subtle">${network}</p>${links.length ? qrControls('invite', links) : `<p class="subtle">${T("请用手机可访问的地址打开牌桌。", "Open your table at an address reachable from your phone.")}</p>`}</section>`;
  }

  function qrSource(url) {
    return '/api/invite.svg?url=' + encodeURIComponent(url);
  }

  function qrControls(kind, links) {
    const titles = { start: T("首页", "Home"), invite: T("入桌", "Room"), plan: T("开桌", "Setup") };
    const title = titles[kind];
    const alt = { start: T("扫码打开游戏首页", "Scan to open the game"), invite: T("扫码加入本桌", "Scan to join this room"), plan: T("扫码打开开桌设置", "Scan to open this setup") };
    const qr = escape(qrSource(links[0]));
    const address = links.length === 1
      ? `<input id="${kind}-url" readonly value="${escape(links[0])}">`
      : `<select id="${kind}-url">${links.map(link => `<option value="${escape(link)}">${escape(link)}</option>`).join('')}</select>`;
    const filename = T("月下狼桌-", "moon-table-") + ({ start: T("首页", "home"), plan: T("开桌", "setup"), invite: current?.code }[kind]) + '.svg';
    return `<div class="invite">
      <img id="${kind}-qr" width="160" height="160" alt="${alt[kind]}" src="${qr}">
      <div class="share-grid"><label class="field">${title}${T("地址", " URL")}${address}</label>
        <div class="row"><button class="btn-alt" data-do="copy-url" data-kind="${kind}">${T("复制" + title + "链接", "Copy " + title.toLowerCase() + " link")}</button>
          <a class="text-btn" id="${kind}-download" download="${escape(filename)}" href="${qr}">${T("下载二维码", "Download QR code")}</a>
          ${kind === 'invite' ? `<button class="text-btn" data-do="copy-code">${T("复制房间号", "Copy room code")}</button>` : ''}
        </div>
      </div>
    </div>`;
  }

  function syncQr(kind) {
    const address = byId(kind + '-url');
    if (!address) return;
    const src = qrSource(address.value);
    byId(kind + '-qr').src = src;
    byId(kind + '-download').href = src;
  }
  function privateContent() {
    const me = current.me;
    const one = isOneNight(current.config);
    const finished = current.phase === 'finished';
    const role = one && !finished ? me.originalRole : me.role;
    const entry = window.moonRoleGuide?.get(current.config.mode || 'classic', role, language);
    const title = one ? (finished ? T("最终身份", "Final role") : T("起手身份", "Starting role")) : T("我的身份牌", "My role card");
    const name = entry?.name || modeLabels(one ? 'oneNight' : 'classic')[role] || T("尚未发牌", "Not yet dealt");
    const face = `<div class="identity-face"><small>${title}</small><h3>${escape(name)}</h3>${entry ? `<span>${escape(entry.camp)}</span>` : ''}</div>`;
    const instructions = entry ? `<p class="identity-ability">${escape(entry.ability)}</p><details class="identity-rules" data-event="my-role-rules"><summary>${T("行动要点与获胜条件", "How to play and win")}</summary>${guideFields(entry)}</details>` : '';
    const notes = (me.notes || []).map(t => `<p>${escape(gameText(t))}</p>`).join('');
    if (one) {
      return `<div class="identity-card">${face}${notes ? `<div class="private-note">${notes}</div>` : ''}${instructions}</div>`;
    }
    const knife = Number.isInteger(me.knifeTarget)
      ? me.knifeTarget === 0
        ? T("本夜空刀。", "No attack tonight.")
        : me.knifeTarget === me.seat
          ? T("刀口是你，本桌不可自救。", "You are the target. You cannot save yourself.")
          : `${T("本夜刀口：", "Tonight's target: ")}${escape(seatLabel(me.knifeTarget))}`
      : '';
    const wolfVotes = me.wolfVotes?.length
      ? `<p>${T("狼队当前刀票", "Current wolf votes")}</p><ul class="signals">${me.wolfVotes.map((v) => `<li>${escape(v.voter)} ${T("号 ·", "·")} ${v.target ? T("刀 ", "Attack ") + escape(v.target) + T(" 号", "") : T("空刀", "No attack")}</li>`).join('')}</ul>`
      : '';
    const personal = `${knife ? `<p>${knife}</p>` : ''}${wolfVotes}${me.wolves?.length ? `<p>${T("狼队座位：", "Wolf seats: ")}${me.wolves.map(seatNumber).join(T('、', ', '))}</p>` : ''}${me.role === 'witch' ? `<p>${T("解药", "Antidote: ")}${me.antidote ? T("可用", "available") : T("已用", "spent")} ${T("· 毒药", "· Poison: ")}${me.poison ? T("可用", "available") : T("已用", "spent")}</p>` : ''}${me.role === 'guard' && me.lastGuard > 0 ? `<p>${T("上夜守护", "Protected last night: ")} ${seatNumber(escape(me.lastGuard))}</p>` : ''}${notes}${me.signals?.length ? `<p><b>${T("狼队口令", "Wolf signals")}</b></p><ul class="signals">${me.signals.map((s) => `<li>${escape(s.seat)} ${T("号 ·", "·")} ${escape(gameText(s.signal))}${s.target ? ` · ${seatNumber(escape(s.target))}` : ''}</li>`).join('')}</ul>` : ''}`;
    return `<div class="identity-card">${face}${personal ? `<div class="private-note">${personal}</div>` : ''}${instructions}</div>`;
  }
  function rolesPanel() {
    const revealed = privateFor === current.me.seat;
    return `<section class="panel identity-panel"><div class="panel-head"><h2>${T("我的身份", "My role")}</h2><button class="text-btn" data-do="private" aria-expanded="${revealed}">${revealed ? T("收起私人信息", "Hide private info") : T("查看私人信息", "Show private info")}</button></div>${revealed ? privateContent() : `<p class="subtle">${T("只在自己的手机上翻牌，查看身份、行动说明和私人记录。", "Reveal your card on your own phone to see your role, actions and private notes.")}</p>`}</section>`;
  }
  function publicRoleLines(v) {
    if (!isOneNight(v.config) || v.phase !== 'finished') return [];
    const names = modeLabels(v.config.mode);
    return [
      ...v.players.map(
        (p) =>
          `${p.seat} ${T("号 · 起手", "· started as")} ${names[p.originalRole]} ${T("→ 最终", "→ now")} ${names[p.role]}`,
      ),
      ...(v.centerCards || []).map((r, i) => `${T("中央牌", "Center card")} ${i + 1} · ${names[r]}`),
    ];
  }
  function voteLine(v) {
    return `${seatNumber(v.voter)}${v.target ? T(" 投 ", " → ") + v.target + T(" 号", "") : v.timedOut ? T(" 超时弃票", " timed out") : T(" 弃票", " abstained")} ${T("· 权重", "· weight")} ${v.weight}`;
  }
  function totals(votes) {
    const counts = new Map();
    for (const { target, weight } of votes)
      if (target) counts.set(target, (counts.get(target) || 0) + weight);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  }
  function exportHistory() {
    const entries = current.history || [];
    const rows = entries.flatMap((e) => {
      if (e.kind === 'reveal' && isOneNight(current.config))
        return [T("身份揭晓", "Role reveal"), ...publicRoleLines(current)];
      const total = e.votes ? totals(e.votes).map(([n, w]) => `${seatNumber(n)} ${w} ${T("票", "votes")}`).join(' · ') : '';
      return [
        `${T("第", "Day")} ${e.day} ${T("天 ·", "·")} ${gameText(e.text)}`,
        ...(total ? [T("  票数：", "  Total: ") + total] : []),
        ...(e.votes ? e.votes.map((v) => '  ' + voteLine(v)) : []),
      ];
    });
    const blob = new Blob(
      [
        T("﻿月下狼桌 · ", "﻿Moon Table · ") + modeName(current.config) + T(" · 公开战报\n", " · public log\n"),
        rows.join('\n'),
      ],
      {
        type: 'text/plain;charset=utf-8',
      },
    );
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = `${T("月下狼桌-", "moon-table-")}${current.code}${T("-公开战报.txt", "-public-log.txt")}`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function historyPanel() {
    const events = current.history || [];
    const visible = events
      .map((e, id) => ({ ...e, id }))
      .filter(
        (e) =>
          historyFilter === 'all' ||
          (historyFilter === 'votes'
            ? e.kind === 'vote'
            : Array.isArray(e.deaths) || e.kind === 'shoot' || e.kind === 'exile' ||
              (e.kind === 'dawn' && !isOneNight(current.config))),
      )
      .reverse();
    const filters = Object.entries({
      all: T("全部", "All"),
      votes: T("票型", "Ballots"),
      deaths: T("出局", "Eliminations"),
    })
      .map(
        ([key, name]) =>
          `<button data-do="filter-history" data-filter="${key}" aria-pressed="${historyFilter === key}">${name}</button>`,
      )
      .join('');
    const list = visible
      .map((e) => {
        if (e.kind === 'reveal' && isOneNight(current.config)) {
          const reveal = publicRoleLines(current)
            .map((row) => `<div>${escape(row)}</div>`)
            .join('');
          return `<li><details class="ballots" data-event="${e.id}"><summary>${T("查看全桌身份与中央牌", "Reveal all seats and center cards")}</summary>${reveal}</details></li>`;
        }
        const tally = totals(e.votes || []).map(([target, weight]) =>
          `<span>${seatNumber(escape(target))} <b>${escape(weight)} ${T("票", "votes")}</b></span>`).join('');
        const abstentions = e.votes?.filter(v => !v.target).length || 0;
        const abstained = abstentions ? `<span>${T("弃票", "Abstain")} <b>${abstentions} ${T("人", "players")}</b></span>` : '';
        const ballots = e.votes?.length
          ? `<details class="ballots" data-event="${e.id}"><summary>${T("查看", "View")} ${e.votes.length} ${T("张选票", "ballots")}</summary><div class="vote-list">${e.votes.map((v) => `<div><b>${seatNumber(escape(v.voter))}</b><span>${v.target ? `${T("投给", "Voted for")} ${seatNumber(escape(v.target))}` : v.timedOut ? T("超时弃票", "Timed out") : T("弃票", "Abstain")}</span><small>${v.target ? escape(v.weight) + T(" 票", " votes") : '—'}</small></div>`).join('')}</div></details>`
          : '';
        return `<li><small>${T("第", "Day")} ${escape(e.day)} ${T("天", "")}</small><strong>${escape(gameText(e.text))}</strong>${tally || abstained ? `<div class="vote-tally">${tally}${abstained}</div>` : ''}${ballots}</li>`;
      })
      .join('');
    return `<section class="panel"><div class="panel-head"><h2>${T("公共战报", "Public game log")}</h2><button class="text-btn" data-do="export-history" ${events.length ? '' : 'disabled'}>${T("导出公开战报", "Export log")}</button></div><div class="history-filters" aria-label="${T("筛选战报", "Filter game log")}">${filters}</div>${list ? `<ol class="history">${list}</ol>` : `<p class="subtle">${T("当前分类还没有已结算的记录。", "No completed events in this category yet.")}</p>`}<p class="expiry">${T("房间最后一次游戏操作 24 小时后过期。可导出留存。", "Rooms expire 24 hours after the last game action. Export the log to keep a copy.")}</p></section>`;
  }
  function actionPanel() {
    const v = current;
    if (v.phase === 'lobby') {
      const full = v.players.length === v.config.size;
      const canStart = v.actions.some((a) => a.type === 'start');
      const canRemove = v.actions.some(
        (a) => a.type === 'removeSeat' && a.targets?.length,
      );
      const start = `<button class="btn" data-do="act" data-type="start" ${canStart ? '' : 'disabled'}>${T("开始发牌", "Deal cards")}</button>`;
      const remove = canRemove
        ? `<button class="btn-alt" data-do="act" data-type="removeSeat">${T("移除误入座位", "Remove a seat")}</button>`
        : '';
      const remaining = v.config.size - v.players.length;
      const readyCount = v.players.filter(player => player.ready).length;
      const allReady = readyCount === v.config.size;
      const title = !full ? T(`还差 ${remaining} 人入座`, `Waiting for ${remaining} more`)
        : allReady ? T('全员已准备', 'Everyone is ready') : T('阅读规则，准备开局', 'Get ready to play');
      const progress = full ? T('准备进度', 'Ready players') : T('入座进度', 'Seats filled');
      const hint = !full ? T('人齐后，每位玩家都要在自己的手机上阅读本局简介并点准备。', 'Once every seat is filled, each player reads the briefing and confirms on their own phone.')
        : allReady ? (v.me.isHost ? T('你可以开始发牌了。', 'You can deal the cards now.') : T('等待房主发牌。', 'Waiting for the host to deal.'))
          : v.me.ready ? T('你已准备，等待其他玩家。', 'You are ready. Waiting for the other players.') : T('房主和其他玩家一样，需要亲自确认本局规则。', 'Everyone, including the host, confirms the rules on their own phone.');
      const ready = v.actions.some(a => a.type === 'ready')
        ? `<button class="btn" data-do="act" data-type="ready">${T('阅读规则并准备', 'Read rules &amp; get ready')}</button>` : '';
      return `<section class="panel lobby-status"><div class="panel-head"><h2>${title}</h2><span class="tag">${full ? readyCount : v.players.length} / ${v.config.size} ${full ? T('已准备', 'ready') : T('已入座', 'seated')}</span></div>
        <progress max="${v.config.size}" value="${full ? readyCount : v.players.length}" aria-label="${progress}"></progress><p class="subtle">${hint}</p>
        <div class="action-list">${ready}${v.me.isHost ? start + remove : ''}</div><a class="text-btn" href="#table-settings">${T('查看本桌设置', 'View table settings')}</a></section>`;
    }
    const secret = isPrivatePhase(v.phase) && privateFor !== v.me.seat;
    const who = v.speaker
      ? `<p><strong>${escape(seatLabel(v.speaker))}</strong> ${T("正在发言", "is speaking")}</p>`
      : '';
    const candidates =
      ['campaign', 'election', 'pkSpeech', 'exile'].includes(v.phase) &&
      v.candidates?.length
        ? `<p class="subtle">${T("候选座位：", "Candidates: ")}${v.candidates.map(seatNumber).join(T('、', ', '))}</p>`
        : '';
    const acts = (v.actions || []).filter((a) => a.type !== 'configure');
    let buttons = '';
    if (secret && v.phase !== 'finished')
      buttons = `<button class="btn" data-do="private" aria-expanded="false">${T("查看我的身份与行动", "Show my role & actions")}</button>`;
    else
      buttons = acts
        .map(
          (a) =>
            `<button class="${a.type === 'signal' ? 'btn-alt signal-btn' : a.type === 'pass' || a.type === 'withdraw' ? 'btn-alt' : 'btn'}" data-do="act" data-type="${escape(a.type)}">${escape(gameText(a.label))}</button>`,
        )
        .join('');
    const selected = Object.entries(v.selection || {}).filter(
      ([k, x]) =>
        x !== null &&
        x !== undefined &&
        x !== false &&
        [
          'wolfVote',
          'inspect',
          'guard',
          'vote',
          'save',
          'poison',
          'pass',
          'run',
          'shoot',
          'transfer',
        ].includes(k),
    );
    let submitted =
      !secret && selected.length
        ? `<p class="private-note">${T("已提交：", "Submitted: ")}${selected.map(([k, x]) => (typeof x === 'number' ? (x ? escape(x) + T(" 号", "") : T("弃权 / 跳过", "Abstain / skip")) : k === 'run' ? T("上警", "Run for sheriff") : T("跳过本环节", "Skip this phase"))).join(T("、", ", "))}</p>`
        : '';
    if (
      isOneNight(v.config) &&
      !secret &&
      Object.keys(v.selection || {}).length
    ) {
      const choice = v.selection;
      let result = T("夜间行动已锁定，等待全桌结算。", "Your night choice is locked. Waiting for the table.");
      if (v.phase === 'onDiscussion') result = T("你已准备投票，等待其他玩家。", "You are ready to vote. Waiting for the other players.");
      if (v.phase === 'onVote')
        result = T("已投给 ", "Voted for ") + seatLabel(choice.vote) + T("。", ".");
      submitted = `<p class="private-note">${escape(result)}</p>`;
    }
    if (v.selection?.vote != null && privateFor !== v.me.seat)
      submitted = `<p class="private-note">${T("选票已提交，等待开票。", "Your vote is in. Waiting for the reveal.")}</p>`;
    const heading = v.phase === 'finished'
      ? escape(gameText(v.winnerText) || (v.winner === 'wolf' ? T("狼人阵营获胜", "The wolves win") : T("好人阵营获胜", "The village wins")))
      : T("当前环节", "Current phase");
    const revealedNight = isPrivatePhase(v.phase) && !secret;
    const hide = revealedNight ? `<button class="text-btn" data-do="private" aria-expanded="true">${T("收起私人信息", "Hide private info")}</button>` : '';
    const hint = revealedNight && !acts.length
      ? submitted ? '' : T("本环节无需你操作，等待系统推进。", "No action for you this phase. Wait for the next one.")
      : phaseHints()[v.phase] || T("等待上帝进入下一环节。", "Waiting for the next phase.");
    const talk = ['campaign', 'speech', 'pkSpeech', 'onDiscussion'].includes(v.phase)
      ? window.moonTableTalk?.(v.config.mode || 'classic', language) || '' : '';
    return `<section class="panel turn-panel"><div class="panel-head"><h2>${heading}</h2>${hide}</div>${v.phase === 'finished' && v.centerCards ? `<p class="center-reveal">${v.centerCards.map((r, i) => `${T("中央", "Center")} ${i + 1} · ${escape(modeLabels('oneNight')[r])}`).join('　')}</p>` : ''}${who}${hint ? `<p>${escape(hint)}</p>` : ''}${talk}${candidates}${submitted}<div class="action-list">${buttons}</div>${revealedNight ? privateContent() : ''}</section>`;
  }
  function renderRoom() {
    if (!current) return;
    const v = current,
      lobby = v.phase === 'lobby';
    const opened = new Set(
      [...main.querySelectorAll('[data-event][open]')].map(
        (n) => n.dataset.event,
      ),
    );
    const focused = document.activeElement,
      focusAction = main.contains(focused)
        ? focused.closest('[data-do]')
        : null;
    const prevInvite = byId('invite-url')?.value;
    const clock = v.deadline
      ? `<div class="timer"><span id="clock"></span><small>${T("环节倒计时", "Time left")}</small></div>`
      : '';
    const subtitle = `${escape(modeName(v.config))} · ${lobby ? v.config.size + T(" 人桌", " players") : isOneNight(v.config) ? T("一夜一投", "One night, one vote") : T("第 ", "Day ") + escape(v.day) + T(" 天", "")}`;
    const seatInfo = `${T("你在", "Your seat")} <b>${v.me.seat} ${T("号位", "")}</b>${v.me.isHost ? T(" · 房主", " · host") : ''}${v.me.alive ? '' : T(" · 已出局", " · eliminated")}`;
    const playing = !lobby && !isPrivatePhase(v.phase);
    main.innerHTML = `<header class="room-banner"><div><small>${subtitle}</small><h1>${escape(phaseLabels()[v.phase] || T("游戏进行中", "Game in progress"))}</h1><span class="banner-seat">${seatInfo}</span></div>${lobby ? `<div class="lobby-code"><small>${T("房间号", "Room code")}</small><b class="room-code">${escape(v.code)}</b></div>` : clock}</header><p id="network" class="network" role="status">${escape(networkMessage)}</p><div class="room-layout"><div class="column">${actionPanel()}${lobby ? sharePanel() : playing ? rolesPanel() : ''}${lobby ? '' : historyPanel()}</div><div class="column">${seatPanel()}${setupPanel()}</div></div><div class="room-footer">${v.me.isHost ? `<button class="text-btn" data-do="bell" aria-pressed="${!!window.moonBell?.enabled}">${T("公共提示音", "Table chime")}${window.moonBell?.enabled ? T("：开", ": on") : T("：关", ": off")}</button>` : ''}<button class="text-btn" data-do="home">${T("返回首页", "Home")}</button>${!lobby ? `<button class="text-btn" data-do="copy-code">${T("复制房间号", "Copy room code")} ${escape(v.code)}</button>` : ''}</div>`;
    for (const el of main.querySelectorAll('[data-event]'))
      if (opened.has(el.dataset.event)) el.open = true;
    if (
      prevInvite &&
      inviteLinks().includes(prevInvite) &&
      byId('invite-url')
    ) {
      byId('invite-url').value = prevInvite;
      syncQr('invite');
    }
    if (focusAction && !dialog.open) {
      const target = [...main.querySelectorAll('[data-do]')].find(
        (e) =>
          e.dataset.do === focusAction.dataset.do &&
          e.dataset.type === focusAction.dataset.type &&
          e.dataset.filter === focusAction.dataset.filter,
      );
      target?.focus({ preventScroll: true });
    }
    updateClock();
  }
  function choices(name, options) {
    return `<div class="options">${options.map(([value, label], i) => `<label class="choice"><input type="radio" name="${name}" value="${escape(value)}" required ${options.length === 1 || (name === 'target' && i === 0 && actionType === 'signal') ? 'checked' : ''}><span>${escape(label)}</span></label>`).join('')}</div>`;
  }
  function targetText(type, n) {
    if (n < 0) return T("中央牌 ", "Center card ") + -n;
    if (n) return seatLabel(n);
    return (
      {
        transfer: T("撕毁警徽", "Discard badge"),
        shoot: T("不开枪", "Do not shoot"),
        signal: T("不指定座位", "No specific seat"),
        wolfVote: T("空刀", "No attack"),
        vote: T("弃票", "Abstain"),
        guard: T("空守", "Skip protection"),
        save: T("不用解药", "Keep antidote"),
        poison: T("不用毒药", "Keep poison"),
      }[type] || T("跳过", "Skip")
    );
  }
  function openReady() {
    if (current?.phase !== 'lobby' || !current.actions.some(a => a.type === 'ready')) return;
    actionPhase = current.phaseId;
    const config = current.config;
    const one = isOneNight(config);
    const sections = [
      [T('本桌阵容', 'At this table'), rolesSummary(config.roles, config.mode)],
      [T('游戏流程', 'How turns work'), one
        ? T(`每人一张起手牌，另有三张中央牌。夜里有 ${config.nightSeconds} 秒按起手身份行动，系统按角色顺序结算。之后全桌讨论 ${config.speechSeconds} 秒。`, `Each player gets a card and three more go in the center. You have ${config.nightSeconds}s to act as your starting role. The game resolves actions in role order, then the table discusses for ${config.speechSeconds}s.`)
        : T(`每夜有 ${config.nightSeconds} 秒查看手机、按身份行动。白天按座号轮流发言，每人 ${config.speechSeconds} 秒。你可以提前结束发言。`, `At night, check your phone and act within ${config.nightSeconds}s. By day, speak in seat order for up to ${config.speechSeconds}s each. You can end your turn early.`)],
      [T('投票与胜负', 'Voting and victory'), one
        ? T(`最终投票限时 ${config.voteSeconds} 秒，每人投给一名其他玩家。最高票至少两票时，并列第一者一起出局。按最终身份判胜：有狼出局则村庄胜，狼全活则狼队胜。若座上无狼，需全员存活才算村庄胜；有爪牙时，爪牙可因其他人出局而独胜。`, `Vote for one other player in ${config.voteSeconds}s. Everyone tied for the most votes is eliminated if they have at least two votes each. Final cards decide the winner. Eliminate a wolf to win for the village; all seated wolves surviving wins for the wolves. If no wolf is seated, the village wins if nobody is eliminated. A seated Minion can win alone if someone else is eliminated.`)
        : T(`放逐票限时 ${config.voteSeconds} 秒。${config.sheriff ? '本桌启用警长，放逐时警长计 1.5 票。' : '本桌无警长，每人一票。'} 好人需让所有狼人出局；狼人需让所有平民或所有神职出局。`, `Exile voting lasts ${config.voteSeconds}s. ${config.sheriff ? 'The elected sheriff has 1.5 votes in exile ballots.' : 'There is no sheriff. Each player has one vote.'} The village wins by eliminating every wolf. Wolves win by eliminating every ordinary villager or every special village role.`)],
      [T('同桌交流', 'Talking at the table'), T('面对面可以用中文或英文发言，语言按钮只改变你自己的界面。夜里请保密。', 'Speak Chinese or English around the table. Your language choice affects only your phone. Keep private cards to yourself.')],
    ];
    const summary = sections.map(([title, copy]) => `<section><h3>${escape(title)}</h3><p>${escape(copy)}</p></section>`).join('');
    openDialog(T('本局规则简介', 'Your game briefing'), `<p class="briefing-mode">${escape(modeName(config))} · ${config.size} ${T('人', 'players')}</p>
      <div class="rule-list briefing-rules">${summary}</div>
      <form id="ready-form" class="form-stack" data-phase="${actionPhase}" data-key="${nonce()}"><p class="form-error" role="alert"></p><button class="btn fill" type="submit">${T('我已读完，准备好了', "I've read the rules. I'm ready.")}</button></form>`, 'ready');
  }
  function openAction(type) {
    const a = current.actions.find((a) => a.type === type);
    if (!a) {
      note(T("本环节操作已更新。", "Available actions have changed."));
      return;
    }
    actionPhase = current.phaseId;
    actionType = type;
    const sig = a.signals
      ? `<div><h3>${T("选择口令", "Choose a signal")}</h3>${choices(
          'signal',
          a.signals.map((s) => [s, gameText(s)]),
        )}</div>`
      : '';
    const paired = Array.isArray(a.secondTargets);
    function targetField(name, title, targets) {
      if (!Array.isArray(targets)) return '';
      if (paired || (targets.length > 12 && !['vote', 'wolfVote'].includes(type))) {
        return `<label class="field">${title}<select name="${name}" required><option value="">${T("请选择", "Choose…")}</option>${targets.map((n) => `<option value="${n}">${escape(targetText(type, n))}</option>`).join('')}</select></label>`;
      }
      return `<div><h3>${title}</h3>${choices(
        name,
        targets.map((n) => [n, targetText(type, n)]),
      )}</div>`;
    }
    const target =
      targetField(
        'target',
        paired ? T("第一个位置", "First position") : type === 'signal' ? T("关联座位", "Related seat") : T("选择对象", "Choose a target"),
        a.targets,
      ) + targetField('target2', T("第二个位置", "Second position"), a.secondTargets);
    const hint =
      type === 'removeSeat'
        ? T("请核对座号和昵称。移除后，该玩家需重新入座，后面的玩家座号依次前移。", "Check the seat and nickname. This player will need to rejoin. Later seats move up by one.")
        : type === 'signal'
          ? T("仅本局狼队成员可见。", "Only this game's wolf team can see this.")
          : type === 'start'
            ? T("确认所有人已拿好自己的手机，发牌后本桌设置将锁定。", "Check that everyone has their phone. Dealing locks the table settings.")
            : type === 'endSpeech'
              ? T("确认后立即进入下一个发言或投票环节。", "Confirm to advance to the next speaker or vote.")
              : T("请核对选择，再提交给上帝。", "Check your choice before confirming.");
    openDialog(
      gameText(a.label),
      `<form id="action-form" class="form-stack" data-key="${nonce()}"><p class="subtle">${hint}</p>${sig}${target}<p class="form-error" role="alert"></p><button type="submit" class="btn fill">${type === 'signal' ? T('确认发送', 'Send signal') : T('确认提交', 'Confirm')}</button></form>`,
      'action',
    );
  }
  // A retry reuses its request key so the server can drop the duplicate, but a changed choice is a
  // new request: under the old key the server would replay the earlier result while the dialog
  // reported success.
  const sentRequests = new WeakMap();
  function requestKey(form, payload) {
    const signature = JSON.stringify(payload);
    const last = sentRequests.get(form);
    const key = !last ? form.dataset.key : last.signature === signature ? last.key : nonce();
    sentRequests.set(form, { signature, key });
    return key;
  }
  async function submitAction(payload, key, phaseId) {
    const session = seat;
    const p = await api('/api/rooms/' + session.code + '/actions', {
      method: 'POST',
      token: session.token,
      payload: { ...payload, requestId: key, phaseId },
    });
    if (seat === session) accept(p);
  }
  async function handleForm(e) {
    e.preventDefault();
    const f = e.target,
      submit = f.querySelector('[type="submit"]'),
      error = f.querySelector('.form-error');
    if (!submit || submit.disabled) return;
    error.textContent = '';
    submit.disabled = true;
    try {
      if (f.id === 'ready-form') {
        await submitAction({ type: 'ready', rulesRead: true }, f.dataset.key, Number(f.dataset.phase));
        if (body.contains(f)) closeDialog();
        note(T('你已准备。', 'You are ready.'));
        return;
      }
      if (f.id === 'create-form' && f.dataset.edit === 'true') {
        const payload = { type: 'configure', config: collectConfig(f) };
        await submitAction(payload, requestKey(f, payload), current.phaseId);
        if (body.contains(f)) closeDialog();
        note(T("设置已保存。", "Settings saved."));
        return;
      }
      if (f.id === 'action-form') {
        const data = new FormData(f),
          payload = { type: actionType };
        if (data.has('target')) payload.target = Number(data.get('target'));
        if (data.has('target2')) {
          payload.target2 = Number(data.get('target2'));
          if (payload.target2 === payload.target)
            throw new Error(T("请选择两个不同的位置。", "Choose two different positions."));
        }
        if (data.has('signal')) payload.signal = data.get('signal');
        await submitAction(payload, requestKey(f, payload), actionPhase);
        if (body.contains(f)) closeDialog();
        note(T("已提交。", "Submitted."));
        return;
      }
      const join = f.id === 'join-form';
      const code = join ? f.elements.code.value.trim() : '';
      const existing = join && storage.get('seat:' + code);
      if (existing) {
        startRoom(code, existing);
        return;
      }
      const name = f.elements.name.value.trim();
      if (!name) throw new Error(T("请填写你的称呼。", "Enter a nickname."));
      const payload = { name };
      if (!join) payload.config = collectConfig(f);
      // A join may start from the form's key, which a language switch carries over. A create must
      // not, or a retry with changed settings would get back the room made with the old ones.
      const scope = join ? 'join:' + code : 'create:' + JSON.stringify(payload.config);
      payload.entryKey = pendingKey(scope, join, join ? f.dataset.key : '');
      const data = await api(
        join ? '/api/rooms/' + code + '/join' : '/api/rooms',
        { method: 'POST', payload },
      );
      storage.set('nickname', name);
      startRoom(data.code, data.token, data);
      settleKey(scope, join);
    } catch (err) {
      if (body.contains(f)) {
        error.textContent = err.message;
        submit.disabled = false;
      } else if (!err.status || err.status !== 409) note(err.message);
    }
  }
  async function copyValue(value, title, field) {
    if (!value) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(value);
      note(T("已复制", "Copied ") + title + T("。", "."));
    } catch {
      if (field?.select) {
        field.focus();
        field.select();
        note(T('链接已选中，可手动复制。', 'Link selected. Use your device’s Copy command.'));
        return;
      }
      openDialog(
        title,
        `<label class="field">${T("长按或选中后复制", "Press and hold or select to copy")}<input readonly id="copy-value" value="${escape(value)}"></label>`,
        'copy',
      );
      byId('copy-value').select();
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-do]');
    if (!b) return;
    switch (b.dataset.do) {
      case 'language':
        switchLanguage();
        break;
      case 'home':
        stopRoom();
        closeDialog();
        setUrl(null);
        showHome();
        break;
      case 'close':
        closeDialog();
        break;
      case 'rules':
        concealPrivate();
        rules(b.dataset.mode || current?.config.mode || requestedTable()?.mode || 'classic');
        break;
      case 'guide':
        concealPrivate();
        showGuide(b.dataset.mode || current?.config.mode || requestedTable()?.mode || 'classic');
        break;
      case 'quick-start':
        quickStart(b);
        break;
      case 'plan':
        openPlan();
        break;
      case 'create':
        openCreate(
          Number(b.dataset.size) || 9,
          false,
          false,
          b.dataset.mode || 'classic',
        );
        break;
      case 'custom':
        openCreate(9, true);
        break;
      case 'join':
        openJoin();
        break;
      case 'edit-config':
        openCreate(current.config.size, false, true);
        break;
      case 'resume': {
        const c = b.dataset.code;
        startRoom(c, storage.get('seat:' + c));
        break;
      }
      case 'act':
        if (b.dataset.type === 'endSpeech') {
          b.disabled = true;
          submitAction({ type: 'endSpeech' }, nonce(), current.phaseId).catch(
            (e) => {
              b.disabled = false;
              note(e.message);
            },
          );
        } else if (b.dataset.type === 'ready') openReady();
        else openAction(b.dataset.type);
        break;
      case 'private':
        privateFor = document.hidden || privateFor === current.me.seat ? null : current.me.seat;
        renderRoom();
        break;
      case 'copy-url': {
        const field = byId(b.dataset.kind + '-url');
        copyValue(field?.value, T('链接', 'link'), field);
        break;
      }
      case 'filter-history':
        historyFilter = b.dataset.filter;
        renderRoom();
        break;
      case 'export-history':
        exportHistory();
        break;
      case 'bell':
        if (window.moonBell && current?.me.isHost) {
          window.moonBell
            .toggle()
            .then(() => renderRoom())
            .catch(() => note(T("本设备暂时无法播放提示音。", "This device cannot play a chime right now.")));
        }
        break;
      case 'copy-code':
        copyValue(current.code, T("房间号", "Room code"));
        break;
    }
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    currentDialog = null;
    actionPhase = undefined;
    actionType = undefined;
    body.replaceChildren();
    byId('dialog-title').textContent = '';
  });
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      closeDialog();
  });
  body.addEventListener('submit', handleForm);
  main.addEventListener('change', (e) => {
    if (e.target.id === 'invite-url') syncQr('invite');
    if (e.target.id === 'start-url') syncQr('start');
  });
  body.addEventListener('change', (e) => {
    if (e.target.id === 'plan-mode') {
      const size = byId('plan-size');
      size.innerHTML = sizeOptions(e.target.value, supportedPlanSize(e.target.value, size.value));
    }
    if (e.target.id === 'plan-mode' || e.target.id === 'plan-size') updatePlan();
    if (e.target.id === 'plan-url') syncQr('plan');
    if (e.target.name === 'target' && e.target.form?.elements.target2) {
      const second = e.target.form.elements.target2;
      if (second.value === e.target.value) second.value = '';
      for (const option of second.options)
        option.disabled = !!e.target.value && option.value === e.target.value;
    }
    const f = byId('create-form');
    if (f && e.target.name === 'gameMode') {
      const mode = f.elements.gameMode.value;
      let size = Number(f.elements.size.value);
      if (!preset(size, mode)) size = mode === 'oneNight' ? 6 : 9;
      f.elements.size.innerHTML = sizeOptions(mode, size);
      f.elements.mode.value = 'preset';
      const cfg = defaults(mode, size);
      byId('clock-fields').innerHTML = clockFields(cfg);
      drawRoleFields(cfg.roles);
    }
    if (f && ['size', 'mode'].includes(e.target.name))
      drawRoleFields(
        preset(f.elements.size.value, f.elements.gameMode.value).roles,
      );
    if (e.target.name === 'role_mason') updateRoleTotal();
  });
  body.addEventListener('input', (e) => {
    if (e.target.name?.startsWith('role_')) updateRoleTotal();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) concealPrivate();
    if (!document.hidden && seat) {
      const s = seat;
      api('/api/rooms/' + s.code, { token: s.token, signal: controller.signal })
        .then((p) => {
          if (seat === s) accept(p);
        })
        .catch(() => {});
    }
  });
  window.addEventListener('pagehide', concealPrivate);
  setInterval(updateClock, 250);
  const query = new URLSearchParams(location.search);
  const queryCode = query.get('room');
  const guideMode = query.get('guide');
  const requestedGuide = guideMode === 'classic' || guideMode === 'oneNight';
  const initialCode = queryCode || (!query.has('new') && !requestedGuide && storage.get('recent'));
  function consumeHostCard() {
    if (!Object.hasOwn(window, 'moonTableHostCard')) return false;
    const token = window.moonTableHostCard;
    delete window.moonTableHostCard;
    openHostCard(new URLSearchParams(location.search).get('room'), token);
    return true;
  }
  window.addEventListener('moon-host-card', consumeHostCard);
  languageControls();
  if (!consumeHostCard()) {
    showHome();
    if (initialCode && /^\d{6}$/.test(initialCode)) {
      const token = storage.get('seat:' + initialCode);
      if (token) startRoom(initialCode, token);
      else if (queryCode) openJoin(queryCode);
    } else if (requestedGuide && !queryCode && !query.has('new')) showGuide(guideMode);
  }
  loadSetup()
    .then(() => {
      if (current) renderRoom();
      else if (!seat && !verifyingHost && !openingTable && (!dialog.open || ['guide', 'rules', 'plan'].includes(currentDialog))) showHome();
    })
    .catch(() => {});
})();
