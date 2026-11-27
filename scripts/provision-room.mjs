import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { link, mkdir, open, readFile, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { isIP } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inviteSvg } from '../invite.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const stateFile = 'room.private.json';
const ownerFile = 'owner.private.html';
const guestFile = 'guest-qr.svg';
const files = [stateFile, ownerFile, guestFile];

function localHost(host) {
  if (isIP(host) === 4) {
    const [a, b] = host.split('.').map(Number);
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }
  return host === '[::1]' || host.endsWith('.local') || !/[.:]/.test(host) || /^\[(?:f[cd]|fe[89ab])/i.test(host);
}

function siteOrigin(address) {
  let url;
  try { url = new URL(address); } catch { throw new Error('提供完整的网址，例如 --url https://example.vercel.app'); }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && localHost(url.hostname)))) {
    throw new Error('请提供 HTTPS 网站首页，或本机、局域网的 HTTP 首页。');
  }
  return url.origin;
}

function loopback(host) {
  return host === 'localhost' || host === '[::1]' || (isIP(host) === 4 && host.startsWith('127.'));
}

export function phoneOrigin(origin, startUrls, networks = networkInterfaces()) {
  const local = new URL(origin);
  if (!loopback(local.hostname) || !Array.isArray(startUrls)) return origin;
  const addresses = new Set(Object.values(networks).flat().filter(entry => entry && !entry.internal).map(entry => entry.address));
  for (const entry of startUrls) {
    let candidate;
    try { candidate = new URL(entry); } catch { continue; }
    if (candidate.protocol === local.protocol && candidate.port === local.port && !candidate.username && !candidate.password &&
        addresses.has(candidate.hostname.replace(/^\[|\]$/g, ''))) return candidate.origin;
  }
  return origin;
}

async function resolvedDestination(path) {
  try { return await realpath(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parent = dirname(path);
    if (parent === path) throw error;
    return join(await resolvedDestination(parent), relative(parent, path));
  }
}

async function privateFolder(origin, requested) {
  const key = createHash('sha256').update(origin).digest('hex').slice(0, 20);
  const folder = await resolvedDestination(resolve(requested || join(homedir(), '.moon-table', key)));
  const inside = relative(await realpath(project), folder);
  if (inside === '' || (!isAbsolute(inside) && !/^\.\.(?:[\\/]|$)/.test(inside))) {
    throw new Error('房主卡含私人座位凭证，请在项目目录之外选择自己的私有目录。');
  }
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const names = await readdir(folder);
  if (names.some(name => !files.includes(name) && !/^\.moon-[-\da-f]{36}\.tmp$/.test(name)) ||
      (!names.includes(stateFile) && names.some(name => files.includes(name)))) {
    throw new Error('交付目录含其他文件。请使用新的空目录，或原来的月下狼桌交付目录。');
  }
  return folder;
}

async function privateWrite(folder, filename, contents, exclusive = false) {
  const tmp = join(folder, '.moon-' + randomUUID() + '.tmp');
  const handle = await open(tmp, 'wx', 0o600);
  try {
    try { await handle.writeFile(contents, 'utf8'); await handle.sync(); }
    finally { await handle.close(); }
    if (exclusive) await link(tmp, join(folder, filename));
    else await rename(tmp, join(folder, filename));
  } finally { await unlink(tmp).catch(() => {}); }
}

function validateSettings(origin, opt, state) {
  if (state.origin !== origin || !/^[a-f0-9]{64}$/.test(state.entryKey) ||
      !['classic','oneNight'].includes(state.mode) || !Number.isInteger(state.size) ||
      state.size < (state.mode === 'classic' ? 6 : 3) || state.size > 20 ||
      typeof state.name !== 'string' || !state.name.trim() || Array.from(state.name).length > 16 ||
      /[\x00-\x1f\x7f]/.test(state.name)) {
    throw new Error('房间参数或私有交付记录无效。请选择有效玩法、人数、昵称和交付目录。');
  }
  for (const key of ['mode', 'size', 'name']) {
    if (opt[key] !== undefined && opt[key] !== state[key]) {
      throw new Error('该目录属于另一组开桌设置。另开一桌时请给 --output 指定新目录。');
    }
  }
  return state;
}

async function roomRequest(folder, origin, options) {
  const path = join(folder, stateFile);
  try { return validateSettings(origin, options, JSON.parse(await readFile(path, 'utf8'))); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const mode = options.mode ?? 'classic';
  const state = validateSettings(origin, options, {
    origin, entryKey: randomBytes(32).toString('hex'), mode,
    size: options.size ?? (mode === 'classic' ? 9 : 5), name: options.name ?? '房主'
  });
  try { await privateWrite(folder, stateFile, JSON.stringify(state) + '\n', true); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return validateSettings(origin, options, JSON.parse(await readFile(path, 'utf8')));
  }
  return state;
}

async function request(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
  } catch { throw new Error('连接未成功。请使用参与者可直接访问的最终网址，然后用原命令重试。'); }
  if (!response.ok) {
    throw new Error('开桌验证失败（HTTP ' + response.status + '）。请核对网址、部署访问权限及数据库设置，修复后用原命令重试。');
  }
  return response;
}

const html = text => text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function ownerCard(roomUrl, token, code) {
  const link = roomUrl + '#seat=' + token;
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="referrer" content="no-referrer"><title>月下狼桌 · 私人房主卡</title>' +
    '<style>body{max-width:34rem;margin:4vh auto;padding:2rem;font:18px/1.6 system-ui,sans-serif;color:#193d34}svg{display:block;width:min(100%,19rem);margin:1.3rem 0}a{color:#145746}</style>' +
    '<main><h1>私人房主卡</h1><p>房间 ' + code + ' 已开好。用房主手机扫描，或在本机打开房主座位。</p>' +
    inviteSvg(link) + '<p><a href="' + html(link) + '">进入我的房主座位</a></p>' +
    '<p>这张卡可以接管房主座位，请自己保管。邀请其他玩家时分享 guest-qr.svg。</p></main></html>\n';
}

export async function provisionRoom(options) {
  const origin = siteOrigin(options.url);
  // Verify the deployment before handing it the idempotent creation credential.
  const meta = await (await request(origin + '/api/setup')).json();
  if (!Array.isArray(meta.presets) || !Array.isArray(meta.oneNightPresets)) throw new Error('该网址未提供月下狼桌服务。');
  const folder = await privateFolder(origin, options.output);
  const state = await roomRequest(folder, origin, options);
  const opened = await (await request(origin + '/api/rooms', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entryKey: state.entryKey, name: state.name, config: { size: state.size, mode: state.mode } })
  })).json();
  if (!/^\d{6}$/.test(opened.code) || !/^[a-f0-9]{64}$/.test(opened.token)) throw new Error('开桌响应无效。');
  const verified = await (await request(origin + '/api/rooms/' + opened.code, {
    headers: { Authorization: 'Bearer ' + opened.token }
  })).json();
  if (verified.view?.code !== opened.code || verified.view?.me?.isHost !== true) throw new Error('无法验证房主座位。');
  const publicOrigin = phoneOrigin(origin, meta.startUrls);
  const roomUrl = publicOrigin + '/?room=' + opened.code;
  const qr = new URL('/api/invite.svg', publicOrigin);
  qr.searchParams.set('url', roomUrl);
  const qrResponse = await request(qr);
  const expected = inviteSvg(roomUrl);
  if (!qrResponse.headers.get('content-type')?.startsWith('image/svg+xml') || (await qrResponse.text()).trim() !== expected) {
    throw new Error('网页未返回可用的房间二维码。');
  }
  // Render locally so provider HTML/SVG cannot introduce scripts into the private card.
  await privateWrite(folder, ownerFile, ownerCard(roomUrl, opened.token, opened.code));
  await privateWrite(folder, guestFile, expected + '\n');
  const result = { code: opened.code, roomUrl, qrUrl: qr.href, ownerCard: join(folder, ownerFile), guestQrFile: join(folder, guestFile) };
  if (loopback(new URL(publicOrigin).hostname)) {
    result.networkNote = '当前只检测到本机回环地址。要让手机扫码，请使用启动窗口打印的局域网地址或公开部署网址。';
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: {
      url: { type: 'string' }, mode: { type: 'string' }, size: { type: 'string' },
      name: { type: 'string' }, output: { type: 'string' }, help: { type: 'boolean', short: 'h' }
    }});
    if (values.help) console.log('node scripts/provision-room.mjs --url URL [--mode classic|oneNight] [--size 9] [--name 房主] [--output 私有目录]');
    else {
      const settings = { ...values, size: values.size === undefined ? undefined : Number(values.size) };
      const result = await provisionRoom(settings);
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (error) {
    // Avoid printing data from a malformed response or corrupted private state.
    if (error instanceof SyntaxError) console.error('返回内容或交付记录格式无效。请核实网址及私有目录。');
    else console.error(error.message);
    process.exitCode = 1;
  }
}
