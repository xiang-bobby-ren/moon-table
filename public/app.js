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
  let labels = {
    wolf: '狼人',
    seer: '预言家',
    witch: '女巫',
    hunter: '猎人',
    guard: '守卫',
    villager: '平民',
  };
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
        ? '一夜狼 · 大桌扩展'
        : '一夜狼'
      : '经典狼人杀';
  const modePresets = (mode) =>
    mode === 'oneNight' ? oneNightPresets : presets;
  const modeLabels = (mode) => (mode === 'oneNight' ? oneNightLabels : labels);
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
  const phaseLabels = {
    lobby: '等待入座',
    night: '夜间行动',
    witch: '夜间行动',
    candidacy: '警长竞选',
    campaign: '竞选发言',
    election: '警长投票',
    speech: '轮流发言',
    pkSpeech: '平票发言',
    exile: '放逐投票',
    hunter: '出局确认',
    transfer: '警徽移交',
    finished: '本局结束',
    onNight: '一夜行动',
    onDiscussion: '全桌讨论',
    onVote: '最终投票',
  };
  const artClasses = ['camp', 'trees', 'keep'];
  const phaseHints = {
    night: '请低头查看自己的手机，完成本轮夜间操作。',
    witch: '请保持低头，等待上帝公布下一环节。',
    candidacy: '决定是否参与警长竞选。',
    campaign: '请听候选人依次发言。',
    election: '有投票资格的玩家可在手机上选择警长。',
    speech: '请在倒计时内发言，结束后可以提前过麦。',
    pkSpeech: '同票候选人进行限时发言。',
    exile: '独立选择放逐对象，结算后公布票型。',
    hunter: '正在结算出局座位的操作。',
    transfer: '等待警长处理警徽。',
    finished: '所有身份和已结算的公开记录均可查看。',
    onNight:
      '请低头查看起手身份，选择你的行动。全桌确认或时间到后，上帝按角色顺序结算。',
    onDiscussion:
      '抬头讨论谁的身份发生了变化。讨论结束时统一投票，全员准备好也可提前开票。',
    onVote: '每人投给一位其他玩家。所有选票一起揭晓，按最终身份判定胜负。',
  };
  function note(message) {
    clearTimeout(toastTimer);
    byId('toast').textContent = message;
    toastTimer = setTimeout(() => {
      byId('toast').textContent = '';
    }, 3300);
  }
  function openDialog(title, content, kind) {
    currentDialog = kind;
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
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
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
        const e = new Error(data.error || '操作未成功，请重试。');
        e.status = r.status;
        throw e;
      }
      if (cacheTag !== undefined) data.tag = r.headers.get('ETag');
      return data;
    } catch (e) {
      if (e.status || signal?.aborted) throw e;
      throw new Error('暂时连不上牌桌，请检查网络后重试。');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  function rolesSummary(roles, mode) {
    const names = modeLabels(mode);
    return Object.keys(names)
      .filter((r) => roles?.[r] > 0)
      .map((r) => `${roles[r]}${names[r]}`)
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
  async function quickStart(button) {
    const config = requestedTable();
    if (openingTable || !config) return;
    openingTable = true;
    button.disabled = true;
    const error = byId('quick-error');
    error.textContent = '';
    const keyName = tag('pending:' + config.mode + ':' + config.size);
    try {
      await loadSetup();
      if (!preset(config.size, config.mode)) throw new Error('这个主机没有对应的推荐板子，请选择其他人数或玩法。');
      let entryKey = pendingKeys.get(keyName);
      try { entryKey ||= sessionStorage.getItem(keyName); } catch {}
      entryKey ||= nonce();
      pendingKeys.set(keyName, entryKey);
      try { sessionStorage.setItem(keyName, entryKey); } catch {}
      const name = storage.get('nickname') || '房主';
      const data = await api('/api/rooms', { method: 'POST', payload: { name, entryKey, config } });
      startRoom(data.code, data.token, data);
      pendingKeys.delete(keyName);
      try { sessionStorage.removeItem(keyName); } catch {}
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
      { mode: 'classic', size: 9, title: '标准预女猎', detail: '经典狼人杀' },
      { mode: 'classic', size: 20, title: '二十人屠边', detail: '经典狼人杀' },
      { mode: 'oneNight', size: 6, title: '一夜狼', detail: '一夜一投' },
    ];
    const boards = examples
      .map(({ mode, size, title, detail }, i) => {
        const p = preset(size, mode);
        const roster = p ? rolesSummary(p.roles, mode).split(' · ').map(label => `<span>${escape(label)}</span>`).join(' ') : '查看推荐角色';
        return `<button class="board" data-do="create" data-size="${size}" data-mode="${mode}">
        <span class="board-top"><i class="board-icon" aria-hidden="true"><b class="${artClasses[i]}"></b></i>
        <span><span class="board-name">${title}</span><span class="board-size">${detail} · ${size} 人</span></span></span>
        <span class="board-roles">${roster}</span></button>`;
      })
      .join('');
    main.innerHTML = `<section class="hero" aria-labelledby="home-title"><canvas class="hero-art" aria-hidden="true"></canvas>
      <div class="hero-content"><div class="eyebrow">面对面狼人杀</div><h1 id="home-title"><span>天黑，</span><wbr><span>请闭眼。</span></h1>
      <p>${ready ? `${choice.size} 人${modeName(choice)} · 系统主持，房主也拿牌。` : '开桌链接的人数或玩法无效，请重新选择。'}</p>
      <div class="hero-actions"><button class="btn-hero" data-do="${ready ? 'quick-start' : 'create'}"><i class="plus-icon" aria-hidden="true"></i>${ready ? '开桌并入座' : '选择玩法'}</button><button class="btn-ghost" data-do="join">加入房间</button></div>
      <button class="hero-settings" data-do="create" data-mode="${choice.mode}" data-size="${choice.size}">调整玩法、人数或称呼</button><p id="quick-error" role="alert"></p></div></section>
      <div class="home-tools"><section aria-labelledby="boards-title"><div class="section-heading"><h2 id="boards-title">推荐板子</h2><button class="text-btn" data-do="custom">自选人数与角色</button></div><div class="boards">${boards}</div></section>
      ${homeAccessPanel()}</div>
      <div class="home-foot"><i class="dot"></i><span>经典 6–20 人 · 一夜狼 3–20 人</span>${remembered && storage.get('seat:' + remembered) ? `<button class="text-btn" data-do="resume" data-code="${escape(remembered)}">返回我的牌桌</button>` : ''}</div>`;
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
    const addresses = realtime === 'poll' ? [location.origin] : [location.origin, ...alternatives];
    for (const address of addresses) {
      let link;
      try { link = new URL(address); } catch { continue; }
      const loopback = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i.test(link.hostname);
      if (loopback || !['http:', 'https:'].includes(link.protocol)) continue;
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
      ? '手机联网后扫码，即可在浏览器中建房或加入房间。同一 Wi-Fi 和移动网络都可以。'
      : '手机和电脑连接同一 Wi-Fi 后扫码。电脑保持运行，第一位玩家可以在手机上开房。';
    return `<section class="panel home-access" aria-labelledby="start-heading">
      <div><h2 id="start-heading">用手机开桌</h2><p class="subtle">${links.length ? hint : '请从手机可访问的网络地址打开首页，以获取扫码入口。'}</p></div>
      ${links.length ? qrControls('start', links) : ''}
    </section>`;
  }
  function rules(mode = current?.config.mode || 'classic') {
    const classicRules = [
      [
        '开局与胜负',
        '6–20 人各自用手机领牌。所有狼人出局，好人胜。全部平民或全部神职出局，狼人胜。',
      ],
      [
        '夜间行动',
        '狼人可发送预设暗号并投刀票，最高票并列或全体弃刀则空刀。预言家查验一位其他玩家的阵营。守卫可守自己，不能连续两夜守同一人。',
      ],
      [
        '女巫与猎人',
        '女巫有一瓶解药和一瓶毒药，每夜最多用一瓶，不能自救。同一玩家当夜被守护又被救仍会出局。猎人被刀或被放逐可带走一人，被毒无法开枪。',
      ],
      [
        '警长竞选',
        '启用警长后，首日先竞选，再公布死讯。警上玩家依次发言，可退水。由原警下玩家投票。同票者再发言和复投，再平则警徽流失。',
      ],
      [
        '发言与放逐',
        '按座次发言，警长最后。倒计时结束自动过麦，也可提前结束。放逐时警长计 1.5 票，其他人各 1 票。平票者进入 PK，由其他存活玩家复投，再平则无人出局。警长出局可移交或撕毁警徽。',
      ],
    ];
    const oneNightRules = [
      [
        '一夜一投',
        '3–10 人采用基础玩法，11–20 人使用本桌的大桌扩展。洗入比玩家多三张的身份牌，每人一张，另有三张中央牌。全局只有一个夜晚、一次全桌讨论和一次同时投票。',
      ],
      [
        '起手身份与最终身份',
        '每个人按起手身份行动。手机同时收集选择，上帝按角色次序处理查验和换牌，结果私下显示。换到新角色后，胜负随最终身份改变。',
      ],
      [
        '谁能看到什么',
        '狼人互认，孤狼可查看一张中央牌。爪牙认识起手狼人。两名共济会成员互认。预言家可看一名其他玩家或两张中央牌。',
      ],
      [
        '谁会换牌',
        '强盗可与一位玩家交换并查看换来的牌。捣蛋鬼可交换另外两人的身份。酒鬼必须与一张中央牌交换，超时默认选第一张。失眠者在最后查看自己的身份。',
      ],
      [
        '讨论与投票',
        '整桌共用一段讨论时间。全员准备好或时间到即投票，每人投给一位其他玩家，超时计弃票。最高票至少两票时所有并列第一者出局，否则无人出局。',
      ],
      [
        '胜负',
        '按结算时的身份判断。有狼在桌时，至少一狼出局则村民方胜，所有狼存活则狼方胜。无狼在桌时，全员存活则村民方胜。有爪牙在桌且其他玩家出局则爪牙胜，其他情况无人获胜。',
      ],
    ];
    const parts = mode === 'oneNight' ? oneNightRules : classicRules;
    openDialog(
      '游戏规则',
      `<div class="history-filters" aria-label="选择玩法规则">${[
        ['classic', '经典狼人杀'],
        ['oneNight', '一夜狼'],
      ]
        .map(
          ([id, title]) =>
            `<button data-do="rules" data-mode="${id}" aria-pressed="${mode === id}">${title}</button>`,
        )
        .join(
          '',
        )}</div><p class="rules-guide"><button class="text-btn" data-do="guide" data-mode="${mode}">查看本玩法身份图鉴</button></p><div class="rule-list">${parts.map(([title, copy]) => `<section><h3>${title}</h3><p>${copy}</p></section>`).join('')}</div>`,
      'rules',
    );
  }
  function guideFields(entry) {
    return `<dl class="role-facts"><div><dt>行动要点</dt><dd>${escape(entry.tip)}</dd></div><div><dt>获胜条件</dt><dd>${escape(entry.win)}</dd></div></dl>`;
  }
  function showGuide(mode) {
    if (mode !== 'oneNight') mode = 'classic';
    if (!window.moonRoleGuide) {
      openDialog('身份图鉴', '<p>身份说明暂时未加载。网络恢复后可刷新页面重试。</p>', 'guide');
      return;
    }
    const roster = current && (current.config.mode || 'classic') === mode ? current.config.roles : null;
    const cards = window.moonRoleGuide.list(mode).map(entry => {
      const count = roster ? Number(roster[entry.role]) || 0 : null;
      const amount = count === null ? '' : ` · ${count ? '本桌 ' + count + ' 张' : '本桌未使用'}`;
      return `<details name="guide-role" class="guide-card"><summary><span class="guide-seal ${entry.camp === '狼人阵营' ? 'wolf-camp' : ''}" aria-hidden="true">${escape(entry.name.slice(0, 1))}</span><span><b>${escape(entry.name)}</b><small>${escape(entry.camp + amount)}</small></span><i aria-hidden="true"></i></summary><div class="guide-copy"><p>${escape(entry.ability)}</p>${guideFields(entry)}</div></details>`;
    }).join('');
    const tabs = [['classic', '经典狼人杀'], ['oneNight', '一夜狼']].map(([key, title]) =>
      `<button data-do="guide" data-mode="${key}" aria-pressed="${key === mode}">${title}</button>`
    ).join('');
    const intro = mode === 'oneNight'
      ? '每人一张起手牌，中央另有三张。按起手身份行动，按最终身份判胜。'
      : '好人分为平民和神职。警长由竞选产生，放逐投票时有 1.5 票。';
    openDialog('身份图鉴', `<div class="history-filters guide-modes" aria-label="选择图鉴玩法">${tabs}</div><p class="guide-intro">${intro}</p><div class="guide-list">${cards}</div>`, 'guide');
  }
  function durationOptions(values, initial) {
    return [...new Set([...values, initial])]
      .sort((a, b) => a - b)
      .map(
        (s) =>
          `<option value="${s}" ${s === initial ? 'selected' : ''}>${s} 秒</option>`,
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
          `<option value="${p.size}" ${p.size === selected ? 'selected' : ''}>${p.size} 人${mode === 'oneNight' && p.size > 10 ? ' · 大桌扩展' : ''}</option>`,
      )
      .join('');
  }
  function clockFields(cfg) {
    const one = isOneNight(cfg);
    const speechChoices = one
      ? [15, 30, 60, 90, 120, 180, 240, 300, 450, 600]
      : [15, 30, 45, 60, 90, 120, 180];
    return `<div class="form-grid"><label class="field">${one ? '全桌讨论时长' : '每人发言时长'}<select name="speechSeconds">${durationOptions(speechChoices, cfg.speechSeconds)}</select></label>${one ? '' : `<label class="field">警长竞选<select name="sheriff"><option value="yes" ${cfg.sheriff ? 'selected' : ''}>启用 · 1.5 票</option><option value="no" ${cfg.sheriff ? '' : 'selected'}>关闭</option></select></label>`}</div>
      <details class="fold"><summary>夜间与投票时限</summary><div class="form-grid"><label class="field">夜间行动窗口<select name="nightSeconds">${durationOptions([10, 15, 20, 25, 30, 45, 60, 90], cfg.nightSeconds)}</select></label><label class="field">投票窗口<select name="voteSeconds">${durationOptions([10, 15, 20, 30, 45, 60, 90], cfg.voteSeconds)}</select></label></div></details>`;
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
      note('此主机尚未开放这种玩法。');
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
      : `<label class="field">你的称呼<input name="name" required maxlength="16" autocomplete="nickname" placeholder="其他玩家看到的名字" value="${escape(storage.get('nickname') || '房主')}"></label>`;
    openDialog(
      edit ? '修改本桌设置' : '创建房间',
      `<form id="create-form" class="form-stack" data-edit="${edit}" data-key="${nonce()}">${nameField}
      <label class="field">玩法<select name="gameMode"><option value="classic" ${mode === 'classic' ? 'selected' : ''}>经典狼人杀 · 多轮屠边</option>${oneNightPresets.length ? `<option value="oneNight" ${mode === 'oneNight' ? 'selected' : ''}>一夜狼 · 一夜一投</option>` : ''}</select></label>
      <div class="form-grid"><label class="field">玩家人数<select name="size">${sizeOptions(mode, cfg.size)}</select></label><label class="field">角色配置<select name="mode"><option value="preset" ${customized ? '' : 'selected'}>推荐板子</option><option value="custom" ${customized ? 'selected' : ''}>自选角色</option></select></label></div><div id="role-fields"></div>
      <div id="clock-fields" class="form-stack">${clockFields(cfg)}</div><p class="form-error" role="alert"></p><button class="btn fill" type="submit">${edit ? '保存设置' : '创建并入座'}</button></form>`,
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
      ? `<p class="subtle">${size > 10 ? '大桌扩展。' : ''}${size} 个座位 ＋ 3 张中央牌，共 ${size + 3} 张。一夜行动后直接讨论和投票。</p>`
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
        )}</div><p class="subtle role-total">已选 <b id="role-total"></b> / ${size + (one ? 3 : 0)} 张牌</p>${one ? '<p class="subtle">失眠者需搭配强盗或捣蛋鬼。</p>' : ''}`;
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
  function openJoin(code = '') {
    openDialog(
      '加入房间',
      `<form id="join-form" class="form-stack" data-key="${nonce()}"><label class="field">六位房间号<input class="join-code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" placeholder="000000" required value="${escape(code)}"></label><label class="field">你的称呼<input name="name" maxlength="16" autocomplete="nickname" placeholder="其他玩家看到的名字" value="${escape(storage.get('nickname'))}"></label><p class="subtle">打开房主分享的游戏地址，输入六位房间号即可入座。</p><p class="form-error" role="alert"></p><button class="btn fill" type="submit">加入牌桌</button></form>`,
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
        throw new Error(`角色总数必须正好是 ${cards} 张。`);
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
    if (!saved) note('此浏览器无法保存座位。请在本局中保持此页打开。');
    if (packet) accept(packet);
    else
      main.innerHTML =
        '<section class="panel"><h1>正在返回牌桌</h1><p id="network" class="network"></p><button class="text-btn" data-do="home">返回首页</button></section>';
    const session = seat;
    connectStream(session, controller.signal);
    poll(session, controller.signal);
  }

  async function openHostCard(code, token) {
    verifyingHost?.abort();
    const request = new AbortController();
    verifyingHost = request;
    if (!current) main.innerHTML = '<section class="panel"><h1>正在验证房主座位</h1></section>';
    try {
      if (!/^\d{6}$/.test(code || '') || !/^[a-f0-9]{64}$/.test(token)) {
        throw new Error('房主卡格式不正确，请重新打开部署时保存的私人房主卡。');
      }
      const packet = await api('/api/rooms/' + code, { token, signal: request.signal });
      if (request.signal.aborted) return;
      if (packet.code !== code || packet.view?.code !== code || packet.view.me?.isHost !== true) {
        throw new Error('这张卡无法验证为本桌房主，请使用部署时保存的私人房主卡。');
      }
      startRoom(code, token, packet);
    } catch (err) {
      if (request.signal.aborted) return;
      verifyingHost = null;
      setUrl(seat?.code || null);
      if (current) renderRoom();
      else showHome();
      const message = err.status === 401 || err.status === 404
        ? '房间或房主凭证已失效。可以创建新房间，或回到此浏览器原有的座位。'
        : err.message + ' 网络恢复后也可重新打开私人房主卡。';
      openDialog('房主座位未打开',
        `<p>${escape(message)}</p><div class="row"><button class="btn-alt" data-do="close">${current ? '返回牌桌' : '返回首页'}</button></div>`,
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
      currentDialog === 'action'
    ) {
      closeDialog();
      note('已进入下一环节。');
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
      setNetwork(e.message + ' 正在自动重连…');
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
  function seatLabel(n) {
    const p = current?.players.find((x) => x.seat === Number(n));
    return p ? `${p.seat} 号 ${p.name}` : `${n} 号`;
  }
  function inviteLinks() {
    return accessibleLinks(lastLinks, current.code);
  }
  function setupPanel() {
    const { config } = current;
    const one = isOneNight(config);
    const timing = one
      ? `全桌讨论 ${config.speechSeconds} 秒 · 中央 3 张牌`
      : `每人发言 ${config.speechSeconds} 秒 · ${config.sheriff ? '警长 1.5 票' : '无警长'}`;
    return `<section class="panel" id="table-settings"><div class="panel-head"><h2>本桌设置</h2>${current.phase === 'lobby' && current.me.isHost ? '<button class="text-btn" data-do="edit-config">修改</button>' : ''}</div>
      <h3>${escape(modeName(config))} · ${config.size} 人</h3><p>${escape(rolesSummary(config.roles, config.mode))}</p><p class="subtle">${timing}</p><p class="subtle">夜间 ${config.nightSeconds} 秒 · 投票 ${config.voteSeconds} 秒</p></section>`;
  }
  function seatPanel() {
    const v = current,
      available = [];
    for (let n = 1; n <= v.config.size; n++) {
      const p = v.players.find((x) => x.seat === n);
      if (!p) {
        available.push(
          `<div class="seat empty"><b>${n}</b><div><span>空位</span></div></div>`,
        );
        continue;
      }
      const meta = [
        p.seat === v.me.seat ? '我' : null,
        p.seat === v.hostSeat ? '房主' : null,
        p.sheriff ? '警长' : null,
        !p.alive ? '已出局' : null,
        p.role
          ? isOneNight(v.config)
            ? '起手 ' +
              modeLabels('oneNight')[p.originalRole] +
              ' → 最终 ' +
              modeLabels('oneNight')[p.role]
            : labels[p.role]
          : null,
      ]
        .filter(Boolean)
        .join(' · ');
      available.push(
        `<div class="seat ${p.alive ? '' : 'out'} ${p.seat === v.me.seat ? 'my-seat' : ''}"><b>${p.seat}</b><div><span>${escape(p.name)}</span>${meta ? `<small>${escape(meta)}</small>` : ''}</div></div>`,
      );
    }
    return `<section class="panel"><div class="panel-head"><h2>桌上座位</h2><span class="tag">${v.phase === 'lobby' ? v.players.length + ' / ' + v.config.size + ' 已入座' : v.players.filter((p) => p.alive).length + ' 人存活'}</span></div><div class="seats">${available.join('')}</div></section>`;
  }
  function sharePanel() {
    const links = inviteLinks();
    const network =
      realtime === 'poll'
        ? '扫码或打开分享的链接加入。'
        : '连接同一 Wi-Fi 后，扫码或打开入桌链接。';
    return `<section class="panel share-panel"><h2>邀请同桌玩家</h2><p class="subtle">${network}</p>${links.length ? qrControls('invite', links) : '<p class="subtle">请用手机可访问的地址打开牌桌。</p>'}</section>`;
  }

  function qrSource(url) {
    return '/api/invite.svg?url=' + encodeURIComponent(url);
  }

  function qrControls(kind, links) {
    const home = kind === 'start';
    const title = home ? '首页' : '入桌';
    const qr = escape(qrSource(links[0]));
    const address = links.length === 1
      ? `<input id="${kind}-url" readonly value="${escape(links[0])}">`
      : `<select id="${kind}-url">${links.map(link => `<option value="${escape(link)}">${escape(link)}</option>`).join('')}</select>`;
    const filename = home ? '月下狼桌-首页.svg' : '月下狼桌-' + current.code + '.svg';
    return `<div class="invite">
      <img id="${kind}-qr" width="160" height="160" alt="${home ? '扫码打开游戏首页' : '扫码加入本桌'}" src="${qr}">
      <div class="share-grid"><label class="field">${title}地址${address}</label>
        <div class="row"><button class="btn-alt" data-do="${home ? 'copy-home' : 'copy-link'}">复制${title}链接</button>
          <a class="text-btn" id="${kind}-download" download="${escape(filename)}" href="${qr}">下载二维码</a>
          ${home ? '' : '<button class="text-btn" data-do="copy-code">复制房间号</button>'}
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
    const entry = window.moonRoleGuide?.get(current.config.mode || 'classic', role);
    const title = one ? (finished ? '最终身份' : '起手身份') : '我的身份牌';
    const name = entry?.name || modeLabels(one ? 'oneNight' : 'classic')[role] || '尚未发牌';
    const face = `<div class="identity-face"><small>${title}</small><h3>${escape(name)}</h3>${entry ? `<span>${escape(entry.camp)}</span>` : ''}</div>`;
    const instructions = entry ? `<p class="identity-ability">${escape(entry.ability)}</p><details class="identity-rules" data-event="my-role-rules"><summary>行动要点与获胜条件</summary>${guideFields(entry)}</details>` : '';
    const notes = (me.notes || []).map(t => `<p>${escape(t)}</p>`).join('');
    if (one) {
      return `<div class="identity-card">${face}${notes ? `<div class="private-note">${notes}</div>` : ''}${instructions}</div>`;
    }
    const knife = Number.isInteger(me.knifeTarget)
      ? me.knifeTarget === 0
        ? '本夜空刀。'
        : me.knifeTarget === me.seat
          ? '刀口是你，本桌不可自救。'
          : `本夜刀口：${escape(seatLabel(me.knifeTarget))}`
      : '';
    const wolfVotes = me.wolfVotes?.length
      ? `<p>狼队当前刀票</p><ul class="signals">${me.wolfVotes.map((v) => `<li>${escape(v.voter)} 号 · ${v.target ? '刀 ' + escape(v.target) + ' 号' : '空刀'}</li>`).join('')}</ul>`
      : '';
    const personal = `${knife ? `<p>${knife}</p>` : ''}${wolfVotes}${me.wolves?.length ? `<p>狼队座位：${me.wolves.map(escape).join('、')} 号</p>` : ''}${me.role === 'witch' ? `<p>解药${me.antidote ? '可用' : '已用'} · 毒药${me.poison ? '可用' : '已用'}</p>` : ''}${me.role === 'guard' && me.lastGuard > 0 ? `<p>上夜守护 ${escape(me.lastGuard)} 号</p>` : ''}${notes}${me.signals?.length ? `<p><b>狼队口令</b></p><ul class="signals">${me.signals.map((s) => `<li>${escape(s.seat)} 号 · ${escape(s.signal)}${s.target ? ` · ${escape(s.target)} 号` : ''}</li>`).join('')}</ul>` : ''}`;
    return `<div class="identity-card">${face}${personal ? `<div class="private-note">${personal}</div>` : ''}${instructions}</div>`;
  }
  function rolesPanel() {
    const revealed = privateFor === current.me.seat;
    return `<section class="panel identity-panel"><div class="panel-head"><h2>我的身份</h2><button class="text-btn" data-do="private" aria-expanded="${revealed}">${revealed ? '收起私人信息' : '查看私人信息'}</button></div>${revealed ? privateContent() : '<p class="subtle">只在自己的手机上翻牌，查看身份、行动说明和私人记录。</p>'}</section>`;
  }
  function publicRoleLines(v) {
    if (!isOneNight(v.config) || v.phase !== 'finished') return [];
    const names = modeLabels(v.config.mode);
    return [
      ...v.players.map(
        (p) =>
          `${p.seat} 号 · 起手 ${names[p.originalRole]} → 最终 ${names[p.role]}`,
      ),
      ...(v.centerCards || []).map((r, i) => `中央牌 ${i + 1} · ${names[r]}`),
    ];
  }
  function voteLine(v) {
    return `${v.voter} 号${v.target ? ' 投 ' + v.target + ' 号' : v.timedOut ? ' 超时弃票' : ' 弃票'} · 权重 ${v.weight}`;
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
        return ['身份揭晓', ...publicRoleLines(current)];
      const total = e.votes ? totals(e.votes).map(([n, w]) => `${n} 号 ${w} 票`).join(' · ') : '';
      return [
        `第 ${e.day} 天 · ${e.text}`,
        ...(total ? ['  票数：' + total] : []),
        ...(e.votes ? e.votes.map((v) => '  ' + voteLine(v)) : []),
      ];
    });
    const blob = new Blob(
      [
        '\uFEFF月下狼桌 · ' + modeName(current.config) + ' · 公开战报\n',
        rows.join('\n'),
      ],
      {
        type: 'text/plain;charset=utf-8',
      },
    );
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = `月下狼桌-${current.code}-公开战报.txt`;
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
      all: '全部',
      votes: '票型',
      deaths: '出局',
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
          return `<li><details class="ballots" data-event="${e.id}"><summary>查看全桌身份与中央牌</summary>${reveal}</details></li>`;
        }
        const tally = totals(e.votes || []).map(([target, weight]) =>
          `<span>${escape(target)} 号 <b>${escape(weight)} 票</b></span>`).join('');
        const abstentions = e.votes?.filter(v => !v.target).length || 0;
        const abstained = abstentions ? `<span>弃票 <b>${abstentions} 人</b></span>` : '';
        const ballots = e.votes?.length
          ? `<details class="ballots" data-event="${e.id}"><summary>查看 ${e.votes.length} 张选票</summary><div class="vote-list">${e.votes.map((v) => `<div><b>${escape(v.voter)} 号</b><span>${v.target ? `投给 ${escape(v.target)} 号` : v.timedOut ? '超时弃票' : '弃票'}</span><small>${v.target ? escape(v.weight) + ' 票' : '—'}</small></div>`).join('')}</div></details>`
          : '';
        return `<li><small>第 ${escape(e.day)} 天</small><strong>${escape(e.text)}</strong>${tally || abstained ? `<div class="vote-tally">${tally}${abstained}</div>` : ''}${ballots}</li>`;
      })
      .join('');
    return `<section class="panel"><div class="panel-head"><h2>公共战报</h2><button class="text-btn" data-do="export-history" ${events.length ? '' : 'disabled'}>导出公开战报</button></div><div class="history-filters" aria-label="筛选战报">${filters}</div>${list ? `<ol class="history">${list}</ol>` : '<p class="subtle">当前分类还没有已结算的记录。</p>'}<p class="expiry">房间最后一次游戏操作 24 小时后过期。可导出留存。</p></section>`;
  }
  function actionPanel() {
    const v = current;
    if (v.phase === 'lobby') {
      const full = v.players.length === v.config.size;
      const canStart = v.actions.some((a) => a.type === 'start');
      const canRemove = v.actions.some(
        (a) => a.type === 'removeSeat' && a.targets?.length,
      );
      const start = `<button class="btn" data-do="act" data-type="start" ${canStart ? '' : 'disabled'}>开始发牌</button>`;
      const remove = canRemove
        ? '<button class="btn-alt" data-do="act" data-type="removeSeat">移除误入座位</button>'
        : '';
      const remaining = v.config.size - v.players.length;
      return `<section class="panel lobby-status"><div class="panel-head"><h2>${full ? '所有人已就座' : `还差 ${remaining} 人开局`}</h2><span class="tag">${v.players.length} / ${v.config.size} 人</span></div><progress max="${v.config.size}" value="${v.players.length}" aria-label="入座进度"></progress><p class="subtle">${v.me.isHost ? '你是房主，人齐后点「开始发牌」。' : '人齐后，由房主开始发牌。'}</p>${v.me.isHost ? `<div class="action-list">${start}${remove}</div>` : ''}<a class="text-btn" href="#table-settings">查看本桌设置</a></section>`;
    }
    const secret = isPrivatePhase(v.phase) && privateFor !== v.me.seat;
    const who = v.speaker
      ? `<p><strong>${escape(seatLabel(v.speaker))}</strong> 正在发言</p>`
      : '';
    const candidates =
      ['campaign', 'election', 'pkSpeech', 'exile'].includes(v.phase) &&
      v.candidates?.length
        ? `<p class="subtle">候选座位：${v.candidates.map(escape).join('、')} 号</p>`
        : '';
    const acts = (v.actions || []).filter((a) => a.type !== 'configure');
    let buttons = '';
    if (secret && v.phase !== 'finished')
      buttons = '<button class="btn" data-do="private" aria-expanded="false">查看我的身份与行动</button>';
    else
      buttons = acts
        .map(
          (a) =>
            `<button class="${a.type === 'signal' ? 'btn-alt signal-btn' : a.type === 'pass' || a.type === 'withdraw' ? 'btn-alt' : 'btn'}" data-do="act" data-type="${escape(a.type)}">${escape(a.label)}</button>`,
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
        ? `<p class="private-note">已提交：${selected.map(([k, x]) => (typeof x === 'number' ? (x ? escape(x) + ' 号' : '弃权 / 跳过') : k === 'run' ? '上警' : '跳过本环节')).join('、')}</p>`
        : '';
    if (
      isOneNight(v.config) &&
      !secret &&
      Object.keys(v.selection || {}).length
    ) {
      const choice = v.selection;
      let result = '夜间行动已锁定，等待全桌结算。';
      if (v.phase === 'onDiscussion') result = '你已准备投票，等待其他玩家。';
      if (v.phase === 'onVote')
        result = '已投给 ' + seatLabel(choice.vote) + '。';
      submitted = `<p class="private-note">${escape(result)}</p>`;
    }
    if (v.selection?.vote != null && privateFor !== v.me.seat)
      submitted = '<p class="private-note">选票已提交，等待开票。</p>';
    const heading = v.phase === 'finished'
      ? escape(v.winnerText || (v.winner === 'wolf' ? '狼人阵营获胜' : '好人阵营获胜'))
      : '当前环节';
    const revealedNight = isPrivatePhase(v.phase) && !secret;
    const hide = revealedNight ? '<button class="text-btn" data-do="private" aria-expanded="true">收起私人信息</button>' : '';
    const hint = revealedNight && !acts.length
      ? submitted ? '' : '本环节无需你操作，等待系统推进。'
      : phaseHints[v.phase] || '等待上帝进入下一环节。';
    return `<section class="panel turn-panel"><div class="panel-head"><h2>${heading}</h2>${hide}</div>${v.phase === 'finished' && v.centerCards ? `<p class="center-reveal">${v.centerCards.map((r, i) => `中央 ${i + 1} · ${escape(modeLabels('oneNight')[r])}`).join('　')}</p>` : ''}${who}${hint ? `<p>${escape(hint)}</p>` : ''}${candidates}${submitted}<div class="action-list">${buttons}</div>${revealedNight ? privateContent() : ''}</section>`;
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
      ? '<div class="timer"><span id="clock"></span><small>环节倒计时</small></div>'
      : '';
    const subtitle = `${escape(modeName(v.config))} · ${lobby ? v.config.size + ' 人桌' : isOneNight(v.config) ? '一夜一投' : '第 ' + escape(v.day) + ' 天'}`;
    const seatInfo = `你在 <b>${v.me.seat} 号位</b>${v.me.isHost ? ' · 房主' : ''}${v.me.alive ? '' : ' · 已出局'}`;
    const playing = !lobby && !isPrivatePhase(v.phase);
    main.innerHTML = `<header class="room-banner"><div><small>${subtitle}</small><h1>${escape(phaseLabels[v.phase] || '游戏进行中')}</h1><span class="banner-seat">${seatInfo}</span></div>${lobby ? `<div class="lobby-code"><small>房间号</small><b class="room-code">${escape(v.code)}</b></div>` : clock}</header><p id="network" class="network" role="status">${escape(networkMessage)}</p><div class="room-layout"><div class="column">${actionPanel()}${lobby ? sharePanel() : playing ? rolesPanel() : ''}${lobby ? '' : historyPanel()}</div><div class="column">${seatPanel()}${setupPanel()}</div></div><div class="room-footer">${v.me.isHost ? `<button class="text-btn" data-do="bell" aria-pressed="${!!window.moonBell?.enabled}">公共提示音${window.moonBell?.enabled ? '：开' : '：关'}</button>` : ''}<button class="text-btn" data-do="home">返回首页</button>${!lobby ? `<button class="text-btn" data-do="copy-code">复制房间号 ${escape(v.code)}</button>` : ''}</div>`;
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
    if (n < 0) return '中央牌 ' + -n;
    if (n) return seatLabel(n);
    return (
      {
        transfer: '撕毁警徽',
        shoot: '不开枪',
        signal: '不指定座位',
        wolfVote: '空刀',
        vote: '弃票',
        guard: '空守',
        save: '不用解药',
        poison: '不用毒药',
      }[type] || '跳过'
    );
  }
  function openAction(type) {
    const a = current.actions.find((a) => a.type === type);
    if (!a) {
      note('本环节操作已更新。');
      return;
    }
    actionPhase = current.phaseId;
    actionType = type;
    const sig = a.signals
      ? `<div><h3>选择口令</h3>${choices(
          'signal',
          a.signals.map((s) => [s, s]),
        )}</div>`
      : '';
    const paired = Array.isArray(a.secondTargets);
    function targetField(name, title, targets) {
      if (!Array.isArray(targets)) return '';
      if (paired || (targets.length > 12 && !['vote', 'wolfVote'].includes(type))) {
        return `<label class="field">${title}<select name="${name}" required><option value="">请选择</option>${targets.map((n) => `<option value="${n}">${escape(targetText(type, n))}</option>`).join('')}</select></label>`;
      }
      return `<div><h3>${title}</h3>${choices(
        name,
        targets.map((n) => [n, targetText(type, n)]),
      )}</div>`;
    }
    const target =
      targetField(
        'target',
        paired ? '第一个位置' : type === 'signal' ? '关联座位' : '选择对象',
        a.targets,
      ) + targetField('target2', '第二个位置', a.secondTargets);
    const hint =
      type === 'removeSeat'
        ? '请核对座号和昵称。移除后，该玩家需重新入座，后面的玩家座号依次前移。'
        : type === 'signal'
          ? '仅本局狼队成员可见。'
          : type === 'start'
            ? '确认所有人已拿好自己的手机，发牌后本桌设置将锁定。'
            : type === 'endSpeech'
              ? '确认后立即进入下一个发言或投票环节。'
              : '请核对选择，再提交给上帝。';
    openDialog(
      a.label,
      `<form id="action-form" class="form-stack" data-key="${nonce()}"><p class="subtle">${hint}</p>${sig}${target}<p class="form-error" role="alert"></p><button type="submit" class="btn fill">确认${type === 'signal' ? '发送' : '提交'}</button></form>`,
      'action',
    );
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
      if (f.id === 'create-form' && f.dataset.edit === 'true') {
        await submitAction(
          { type: 'configure', config: collectConfig(f) },
          f.dataset.key,
          current.phaseId,
        );
        if (body.contains(f)) closeDialog();
        note('设置已保存。');
        return;
      }
      if (f.id === 'action-form') {
        const data = new FormData(f),
          payload = { type: actionType };
        if (data.has('target')) payload.target = Number(data.get('target'));
        if (data.has('target2')) {
          payload.target2 = Number(data.get('target2'));
          if (payload.target2 === payload.target)
            throw new Error('请选择两个不同的位置。');
        }
        if (data.has('signal')) payload.signal = data.get('signal');
        await submitAction(payload, f.dataset.key, actionPhase);
        if (body.contains(f)) closeDialog();
        note('已提交。');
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
      if (!name) throw new Error('请填写你的称呼。');
      const payload = { name, entryKey: f.dataset.key };
      if (!join) payload.config = collectConfig(f);
      const data = await api(
        join ? '/api/rooms/' + code + '/join' : '/api/rooms',
        { method: 'POST', payload },
      );
      storage.set('nickname', name);
      startRoom(data.code, data.token, data);
    } catch (err) {
      if (body.contains(f)) {
        error.textContent = err.message;
        submit.disabled = false;
      } else if (!err.status || err.status !== 409) note(err.message);
    }
  }
  async function copyValue(value, title) {
    if (!value) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(value);
      note('已复制' + title + '。');
    } catch {
      openDialog(
        title,
        `<label class="field">长按或选中后复制<input readonly id="copy-value" value="${escape(value)}"></label>`,
        'copy',
      );
      byId('copy-value').select();
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-do]');
    if (!b) return;
    switch (b.dataset.do) {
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
        } else openAction(b.dataset.type);
        break;
      case 'private':
        privateFor = document.hidden || privateFor === current.me.seat ? null : current.me.seat;
        renderRoom();
        break;
      case 'copy-home':
        copyValue(byId('start-url')?.value, '首页链接');
        break;
      case 'copy-link':
        copyValue(byId('invite-url')?.value, '入桌链接');
        break;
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
            .catch(() => note('本设备暂时无法播放提示音。'));
        }
        break;
      case 'copy-code':
        copyValue(current.code, '房间号');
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
      else if (!seat && !verifyingHost && !openingTable && (!dialog.open || currentDialog === 'guide' || currentDialog === 'rules')) showHome();
    })
    .catch(() => {});
})();
