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
  const roleKeys = Object.keys(labels);
  let presets = [],
    startUrls = [];
  let current = null,
    seat = null,
    controller = null,
    streamOnline = false,
    pollingTimer,
    streamTimer;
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
  };
  const boardTitles = { 6: '预猎速玩', 9: '标准预女猎', 12: '预女猎守' };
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
  }
  function roomUrl(code) {
    const u = new URL('/', location.href);
    u.searchParams.set('room', code);
    return u.href;
  }
  function setUrl(code) {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    if (code) u.searchParams.set('room', code);
    history.replaceState({}, '', u.pathname + u.search);
  }
  async function api(path, { method = 'GET', payload, token, signal } = {}) {
    const timeout = new AbortController();
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    const abort = () => timeout.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 8000);
    try {
      const headers = {};
      if (token) headers.Authorization = 'Bearer ' + token;
      if (payload !== undefined) headers['Content-Type'] = 'application/json';
      const r = await fetch(path, {
        method,
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
        cache: 'no-store',
        signal: timeout.signal,
      });
      const data = await r.json();
      if (!r.ok) {
        const e = new Error(data.error || '操作未成功，请重试。');
        e.status = r.status;
        throw e;
      }
      return data;
    } catch (e) {
      if (e.status || signal?.aborted) throw e;
      throw new Error('暂时连不上牌桌，请检查网络后重试。');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  function rolesSummary(roles) {
    return roleKeys
      .filter((r) => roles?.[r] > 0)
      .map((r) => `${roles[r]}${labels[r]}`)
      .join(' · ');
  }
  function showHome() {
    window.drawLandscape?.(null);
    const remembered = storage.get('recent');
    const boards = [6, 9, 12]
      .map((size, i) => {
        const p = presets.find((p) => p.size === size);
        return `<button class="board" data-do="create" data-size="${size}"><span class="board-top"><i class="board-icon" aria-hidden="true"><b class="${artClasses[i]}"></b></i><span><span class="board-name">${boardTitles[size]}</span><span class="board-size" style="display:block">${size} 人局</span></span></span><span class="board-roles">${p ? escape(rolesSummary(p.roles)) : '查看推荐角色'}</span></button>`;
      })
      .join('');
    main.innerHTML = `<section class="hero" aria-labelledby="home-title"><canvas class="hero-art" aria-hidden="true"></canvas><div class="hero-content"><div class="eyebrow">面对面狼人杀</div><h1 id="home-title"><span>天黑，</span><wbr><span>请闭眼。</span></h1><p>一人一部手机。上帝主持、发言计时、票型留档。</p><div class="hero-actions"><button class="btn-hero" data-do="create"><i class="plus-icon" aria-hidden="true"></i>创建房间</button><button class="btn-ghost" data-do="join">加入房间</button></div></div></section><section aria-labelledby="boards-title"><div class="section-heading"><h2 id="boards-title">推荐板子</h2><button class="text-btn" data-do="custom">自选人数与角色</button></div><div class="boards">${boards}</div></section><div class="home-foot"><i class="dot"></i><span>6–12 人围桌 · 无需注册</span>${isLoopback() && startUrls.length ? '<button class="text-btn" data-do="phone-start">用手机开桌</button>' : ''}${remembered && storage.get('seat:' + remembered) ? `<button class="text-btn" data-do="resume" data-code="${escape(remembered)}">返回我的牌桌</button>` : ''}</div>`;
    window.drawLandscape?.(main.querySelector('canvas'));
  }
  async function loadSetup() {
    const setup = await api('/api/setup');
    presets = setup.presets;
    startUrls = Array.isArray(setup.startUrls) ? setup.startUrls : [];
    labels = setup.roleLabels;
  }
  function isLoopback() {
    return /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i.test(
      location.hostname,
    );
  }
  function phoneStart() {
    if (!isLoopback() || !startUrls.length) return;
    openDialog(
      '用手机开桌',
      `<p>第一位玩家连接同一 Wi-Fi，扫码在手机上建房。电脑保持运行，其余玩家扫描房间里的入桌码。</p><div class="invite home-invite"><img id="start-qr" width="152" height="152" alt="扫码在手机上开桌" src="${escape(qrSource(startUrls[0]))}"><div class="share-grid"><label class="field">手机访问地址<select id="start-url">${startUrls.map((link) => `<option value="${escape(link)}">${escape(link)}</option>`).join('')}</select></label></div></div>`,
      'phone-start',
    );
  }
  function rules() {
    const rules = [
      [
        '开局与胜负',
        '6–12 人各就各位，房主也是玩家。手机随机发身份。好人放逐全部狼人即胜；狼人淘汰全部平民或全部神职即胜。',
      ],
      [
        '夜间行动',
        '狼人用固定口令交流，分别提交刀人目标，可选自己或狼队友。有效刀票最多者成为目标，第一名平票或全体弃刀时空刀。预言家查看一位其他玩家的阵营；守卫可守自己，不能连续两夜守同一人。',
      ],
      [
        '女巫与猎人',
        '女巫有一瓶解药和一瓶毒药，每晚最多用一瓶，不能自救。同一人当夜既被守护又被解救仍会出局。猎人出局时可以带走一人，被毒时无法开枪。',
      ],
      [
        '警长竞选',
        '启用警长后，首日竞选先于公布死讯。玩家可上警、发言或退水，由未上警的玩家投票。同票者进入限时发言和复投，再次同票则本局无警长。',
      ],
      [
        '发言与放逐',
        '发言按座次依次进行，警长最后发言。发言人可提前结束，倒计时结束自动过麦。放逐时警长一票按 1.5 票计算，其他有效票各 1 票。首轮同票进入 PK，复投仍平票则无人出局。警长出局可移交或撕毁警徽。',
      ],
      [
        '记录与隐私',
        '投票结算后，公共战报展示每一票的投向、权重和出局座号。对局中，夜间查验、药剂、狼队口令仅显示给相应玩家。公共界面不会播报私人操作。',
      ],
    ];
    openDialog(
      '本桌游戏规则',
      `<div class="rule-list">${rules.map(([h, p]) => `<section><h3>${h}</h3><p>${p}</p></section>`).join('')}</div>`,
      'rules',
    );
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
  const preset = (size) => presets.find((p) => p.size === Number(size));
  async function openCreate(size = 9, custom = false, edit = false) {
    if (!presets.length) {
      try {
        await loadSetup();
      } catch (e) {
        note(e.message);
        return;
      }
    }
    const cfg = edit
      ? current.config
      : {
          size,
          roles: preset(size).roles,
          sheriff: true,
          speechSeconds: 45,
          nightSeconds: 25,
          voteSeconds: 20,
        };
    const mode =
      custom ||
      (edit &&
        !roleKeys.every(
          (r) =>
            Number(cfg.roles[r] || 0) ===
            Number(preset(cfg.size)?.roles[r] || 0),
        ))
        ? 'custom'
        : 'preset';
    const seatFields = !edit
      ? `<label class="field">你的称呼<input name="name" required maxlength="16" autocomplete="nickname" placeholder="其他玩家看到的名字" value="${escape(storage.get('nickname'))}"></label>`
      : '';
    const sizes = presets
      .map(
        (p) =>
          `<option value="${p.size}" ${p.size === cfg.size ? 'selected' : ''}>${p.size} 人</option>`,
      )
      .join('');
    openDialog(
      edit ? '修改本桌设置' : '创建房间',
      `<form id="create-form" class="form-stack" data-edit="${edit}" data-key="${nonce()}">${seatFields}<div class="form-grid"><label class="field">玩家人数<select name="size">${sizes}</select></label><label class="field">角色配置<select name="mode"><option value="preset" ${mode === 'preset' ? 'selected' : ''}>推荐板子</option><option value="custom" ${mode === 'custom' ? 'selected' : ''}>自选角色</option></select></label></div><div id="role-fields"></div><div class="form-grid"><label class="field">每人发言时长<select name="speechSeconds">${durationOptions([15, 30, 45, 60, 90, 120, 180], cfg.speechSeconds)}</select></label><label class="field">警长竞选<select name="sheriff"><option value="yes" ${cfg.sheriff ? 'selected' : ''}>启用 · 1.5 票</option><option value="no" ${!cfg.sheriff ? 'selected' : ''}>关闭</option></select></label></div><details class="fold"><summary>夜间与投票时限</summary><div class="form-grid"><label class="field">夜间行动窗口<select name="nightSeconds">${durationOptions([10, 15, 20, 30, 45, 60, 90], cfg.nightSeconds)}</select></label><label class="field">投票窗口<select name="voteSeconds">${durationOptions([10, 15, 20, 30, 45, 60, 90], cfg.voteSeconds)}</select></label></div></details><p class="form-error" role="alert"></p><button class="btn fill" type="submit">${edit ? '保存设置' : '创建并入座'}</button></form>`,
      'create',
    );
    drawRoleFields(cfg.roles);
  }
  function drawRoleFields(roles) {
    const f = byId('create-form');
    if (!f) return;
    const fields = byId('role-fields');
    if (f.elements.mode.value === 'preset') {
      fields.innerHTML = `<p class="private-note" style="margin:0">${escape(rolesSummary(preset(Number(f.elements.size.value)).roles))}</p>`;
      return;
    }
    fields.innerHTML = `<div class="role-grid">${roleKeys.map((r) => `<label class="field">${escape(labels[r])}<input type="number" name="role_${r}" min="0" max="${r === 'wolf' ? 5 : r === 'villager' ? 10 : 1}" step="1" required value="${roles?.[r] || 0}"></label>`).join('')}</div><p class="subtle" style="margin-top:8px">共 <span id="role-total"></span> 人，需与玩家人数一致。</p>`;
    updateRoleTotal();
  }
  function updateRoleTotal() {
    const f = byId('create-form'),
      out = byId('role-total');
    if (f && out)
      out.textContent = roleKeys.reduce(
        (sum, r) => sum + Number(f.elements['role_' + r].value),
        0,
      );
  }
  function openJoin(code = '') {
    openDialog(
      '加入房间',
      `<form id="join-form" class="form-stack" data-key="${nonce()}"><label class="field">六位房间号<input class="join-code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" placeholder="000000" required value="${escape(code)}"></label><label class="field">你的称呼<input name="name" maxlength="16" autocomplete="nickname" placeholder="其他玩家看到的名字" value="${escape(storage.get('nickname'))}"></label><p class="subtle">在同一 Wi-Fi 下，打开房主分享的地址即可入座。</p><p class="form-error" role="alert"></p><button class="btn fill" type="submit">加入牌桌</button></form>`,
      'join',
    );
  }
  function collectConfig(f) {
    const n = Number(f.elements.size.value);
    const config = { size: n, sheriff: f.elements.sheriff.value === 'yes' };
    for (const key of ['nightSeconds', 'voteSeconds', 'speechSeconds'])
      config[key] = Number(f.elements[key].value);
    if (f.elements.mode.value === 'custom') {
      config.roles = Object.fromEntries(
        roleKeys.map((r) => [r, Number(f.elements['role_' + r].value)]),
      );
      if (Object.values(config.roles).reduce((a, b) => a + b, 0) !== n)
        throw new Error(`角色总数必须正好是 ${n} 人。`);
    }
    return config;
  }
  function stopRoom() {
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
    if (
      current &&
      current.phaseId !== next.phaseId &&
      !['night', 'witch', 'hunter'].includes(next.phase)
    )
      privateFor = null;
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
    streamTimer = setTimeout(() => connectStream(session, signal), 3500);
  }
  async function poll(session, signal) {
    if (signal.aborted) return;
    try {
      const packet = await api('/api/rooms/' + session.code, {
        token: session.token,
        signal,
      });
      if (seat !== session) return;
      retryDelay = 800;
      accept(packet);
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
    if (!signal.aborted)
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
    t.textContent = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  }
  function seatLabel(n) {
    const p = current?.players.find((x) => x.seat === Number(n));
    return p ? `${p.seat} 号 ${p.name}` : `${n} 号`;
  }
  function inviteLinks() {
    let localHost = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(
      location.hostname,
    );
    return [
      ...new Set(
        [...(localHost ? [] : [roomUrl(current.code)]), ...lastLinks].filter(
          (s) => {
            try {
              return ['http:', 'https:'].includes(new URL(s).protocol);
            } catch {
              return false;
            }
          },
        ),
      ),
    ];
  }
  function setupPanel() {
    const { config } = current;
    return `<section class="panel"><div class="panel-head"><h2>本桌设置</h2>${current.phase === 'lobby' && current.me.isHost ? '<button class="text-btn" data-do="edit-config">修改</button>' : ''}</div><p>${escape(rolesSummary(config.roles))}</p><p class="subtle">${config.size} 人 · 发言 ${config.speechSeconds} 秒 · ${config.sheriff ? '警长 1.5 票' : '无警长'}</p><p class="subtle">夜间 ${config.nightSeconds} 秒 · 投票 ${config.voteSeconds} 秒</p></section>`;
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
        p.role ? labels[p.role] : null,
      ]
        .filter(Boolean)
        .join(' · ');
      available.push(
        `<div class="seat ${p.alive ? '' : 'out'}"><b>${p.seat}</b><div><span>${escape(p.name)}</span>${meta ? `<small>${escape(meta)}</small>` : ''}</div></div>`,
      );
    }
    return `<section class="panel"><div class="panel-head"><h2>桌上座位</h2><span class="tag">${v.phase === 'lobby' ? v.players.length + ' / ' + v.config.size + ' 已入座' : v.players.filter((p) => p.alive).length + ' 人存活'}</span></div><div class="seats">${available.join('')}</div></section>`;
  }
  function sharePanel() {
    const links = inviteLinks();
    return `<section class="panel"><h2>邀请同桌玩家</h2><p class="subtle">让朋友连接同一 Wi-Fi，扫码或打开入桌链接。房间号 <b>${escape(current.code)}</b>。</p>${links.length ? `<div class="invite"><img id="invite-qr" width="152" height="152" alt="扫码加入本桌" src="${escape(qrSource(links[0]))}"><div class="share-grid"><label class="field">入桌地址<select id="invite-url">${links.map((link) => `<option value="${escape(link)}">${escape(link)}</option>`).join('')}</select></label><div class="row"><button class="btn-alt" data-do="copy-link">复制入桌链接</button><button class="text-btn" data-do="copy-code">复制房间号</button></div></div></div>` : '<p class="subtle">在主持服务的启动窗口中查找手机可访问的地址。</p>'}</section>`;
  }
  function qrSource(url) {
    return '/api/invite.svg?url=' + encodeURIComponent(url);
  }
  function syncQr() {
    const qr = byId('invite-qr'),
      select = byId('invite-url');
    if (qr && select) qr.src = qrSource(select.value);
  }
  function privateContent() {
    const me = current.me;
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
    return `<div class="private-note"><h3>${escape(labels[me.role] || '尚未发牌')}</h3>${knife ? `<p>${knife}</p>` : ''}${wolfVotes}${me.wolves?.length ? `<p>狼队座位：${me.wolves.map(escape).join('、')} 号</p>` : ''}${me.role === 'witch' ? `<p>解药${me.antidote ? '可用' : '已用'} · 毒药${me.poison ? '可用' : '已用'}</p>` : ''}${me.role === 'guard' && me.lastGuard > 0 ? `<p>上夜守护 ${escape(me.lastGuard)} 号</p>` : ''}${(me.notes || []).map((t) => `<p>${escape(t)}</p>`).join('')}${me.signals?.length ? `<p><b>狼队口令</b></p><ul class="signals">${me.signals.map((s) => `<li>${escape(s.seat)} 号 · ${escape(s.signal)}${s.target ? ` · ${escape(s.target)} 号` : ''}</li>`).join('')}</ul>` : ''}</div>`;
  }
  function rolesPanel() {
    const revealed = privateFor === current.me.seat;
    return `<section class="panel"><div class="panel-head"><h2>我的身份</h2><span class="tag">${current.me.seat} 号${current.me.alive ? '' : ' · 已出局'}</span></div><button class="btn-alt" data-do="private">${revealed ? '收起私人信息' : '查看私人信息'}</button>${revealed ? privateContent() : ''}</section>`;
  }
  function voteLine(v) {
    return `${v.voter} 号${v.target ? ' 投 ' + v.target + ' 号' : v.timedOut ? ' 超时弃票' : ' 弃票'} · 权重 ${v.weight}`;
  }
  function totals(votes) {
    const counts = new Map();
    for (const { target, weight } of votes)
      if (target) counts.set(target, (counts.get(target) || 0) + weight);
    return [...counts]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([n, w]) => `${n} 号 ${w} 票`)
      .join(' · ');
  }
  function exportHistory() {
    const entries = current.history || [];
    const rows = entries.flatMap((e) => {
      const total = e.votes ? totals(e.votes) : '';
      return [
        `第 ${e.day} 天 · ${e.text}`,
        ...(total ? ['  票数：' + total] : []),
        ...(e.votes ? e.votes.map((v) => '  ' + voteLine(v)) : []),
      ];
    });
    const blob = new Blob(['\uFEFF月下狼桌 · 公开战报\n', rows.join('\n')], {
      type: 'text/plain;charset=utf-8',
    });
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
            : ['dawn', 'shoot', 'exile'].includes(e.kind)),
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
        const tally = e.votes?.length ? totals(e.votes) : '';
        const ballots = e.votes?.length
          ? `<details class="ballots" data-event="${e.id}"><summary>查看 ${e.votes.length} 张选票</summary>${e.votes.map((v) => `<div>${escape(voteLine(v))}</div>`).join('')}</details>`
          : '';
        return `<li><small>第 ${escape(e.day)} 天</small>${escape(e.text)}${tally ? `<div class="subtle">${escape(tally)}</div>` : ''}${ballots}</li>`;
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
      return `<section class="panel"><h2>${full ? '所有人已就座' : '等待朋友入座'}</h2><p class="subtle">${v.me.isHost ? '人齐后，由你开始发牌。上帝将自动主持之后的环节。' : '人齐后，房主即可开始发牌。'}</p>${v.me.isHost ? `<div class="action-list">${start}${remove}</div>` : ''}</section>`;
    }
    const secret =
      ['night', 'witch', 'hunter'].includes(v.phase) &&
      privateFor !== v.me.seat;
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
      buttons = '<button class="btn" data-do="private">查看我的环节</button>';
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
    const submitted =
      !secret && selected.length
        ? `<p class="private-note">已提交：${selected.map(([k, x]) => (typeof x === 'number' ? (x ? escape(x) + ' 号' : '弃权 / 跳过') : k === 'run' ? '上警' : '跳过本环节')).join('、')}</p>`
        : '';
    return `<section class="panel"><h2>${v.phase === 'finished' ? (v.winner === 'wolf' ? '狼人阵营获胜' : '好人阵营获胜') : '当前环节'}</h2>${who}<p>${escape(phaseHints[v.phase] || '等待上帝进入下一环节。')}</p>${candidates}${submitted}<div class="action-list">${buttons}</div></section>`;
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
    main.innerHTML = `<header class="room-banner"><div><small>${lobby ? '等待大厅' : `第 ${escape(v.day)} 天`} · 房间 <b class="room-code">${escape(v.code)}</b></small><h1>${escape(phaseLabels[v.phase] || '游戏进行中')}</h1></div>${clock}</header><p id="network" class="network" role="status">${escape(networkMessage)}</p><div class="room-layout"><div class="column">${actionPanel()}${lobby ? sharePanel() : rolesPanel()}${lobby ? '' : historyPanel()}</div><div class="column">${seatPanel()}${setupPanel()}</div></div><div class="room-footer">${v.me.isHost ? `<button class="text-btn" data-do="bell" aria-pressed="${!!window.moonBell?.enabled}">公共提示音${window.moonBell?.enabled ? '：开' : '：关'}</button>` : ''}<button class="text-btn" data-do="home">返回首页</button>${!lobby ? '<button class="text-btn" data-do="copy-code">复制房间号</button>' : ''}</div>`;
    for (const el of main.querySelectorAll('[data-event]'))
      if (opened.has(el.dataset.event)) el.open = true;
    if (
      prevInvite &&
      inviteLinks().includes(prevInvite) &&
      byId('invite-url')
    ) {
      byId('invite-url').value = prevInvite;
      syncQr();
    }
    if (focusAction && !dialog.open) {
      const target = [...main.querySelectorAll('[data-do]')].find(
        (e) =>
          e.dataset.do === focusAction.dataset.do &&
          e.dataset.type === focusAction.dataset.type,
      );
      target?.focus({ preventScroll: true });
    }
    updateClock();
  }
  function choices(name, options) {
    return `<div class="options">${options.map(([value, label], i) => `<label class="choice"><input type="radio" name="${name}" value="${escape(value)}" required ${options.length === 1 || (name === 'target' && i === 0 && actionType === 'signal') ? 'checked' : ''}><span>${escape(label)}</span></label>`).join('')}</div>`;
  }
  function targetText(type, n) {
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
    const target = Array.isArray(a.targets)
      ? `<div><h3>${type === 'signal' ? '关联座位' : '选择对象'}</h3>${choices(
          'target',
          a.targets.map((n) => [n, targetText(type, n)]),
        )}</div>`
      : '';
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
        rules();
        break;
      case 'create':
        openCreate(Number(b.dataset.size) || 9);
        break;
      case 'custom':
        openCreate(9, true);
        break;
      case 'phone-start':
        phoneStart();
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
        privateFor = privateFor === current.me.seat ? null : current.me.seat;
        renderRoom();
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
    currentDialog = null;
    actionPhase = undefined;
    actionType = undefined;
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
    if (e.target.id === 'invite-url') syncQr();
  });
  body.addEventListener('change', (e) => {
    if (e.target.id === 'start-url') {
      byId('start-qr').src = qrSource(e.target.value);
      return;
    }
    const f = byId('create-form');
    if (f && ['size', 'mode'].includes(e.target.name))
      drawRoleFields(preset(f.elements.size.value).roles);
  });
  body.addEventListener('input', (e) => {
    if (e.target.name?.startsWith('role_')) updateRoleTotal();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && privateFor !== null) {
      privateFor = null;
      if (currentDialog === 'action') closeDialog();
      renderRoom();
    }
    if (!document.hidden && seat) {
      const s = seat;
      api('/api/rooms/' + s.code, { token: s.token, signal: controller.signal })
        .then((p) => {
          if (seat === s) accept(p);
        })
        .catch(() => {});
    }
  });
  setInterval(updateClock, 250);
  const queryCode = new URLSearchParams(location.search).get('room');
  const initialCode = queryCode || storage.get('recent');
  showHome();
  if (initialCode && /^\d{6}$/.test(initialCode)) {
    const token = storage.get('seat:' + initialCode);
    if (token) startRoom(initialCode, token);
    else if (queryCode) openJoin(queryCode);
  }
  loadSetup()
    .then(() => {
      if (!seat && !dialog.open) showHome();
    })
    .catch(() => {});
})();
