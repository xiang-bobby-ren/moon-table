import { createServer } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { act, createRoom, joinRoom, tick } from './game.mjs';
import { openStore } from './storage.mjs';
import { applyGame, checkRequestId, entryToken, fail, HttpError, inviteImage, playerName, seatPacket, setup } from './protocol.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(root, 'public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon' };

async function jsonBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415, '请使用 JSON 提交操作。');
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) fail(413, '提交的内容过长。');
    parts.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  fail(400, '无法读取提交的内容。');
}

export function lanUrls(port, interfaces = networkInterfaces()) {
  const wifi = /wi-?fi|wireless|wlan|^wlp|无线/i;
  const virtual = /vpn|tailscale|virtual|docker|wsl|vethernet|veth|^tun\d|^utun\d|^wg\d/i;
  const networks = Object.entries(interfaces)
    .filter(([name]) => !virtual.test(name))
    .sort(([a], [b]) => Number(wifi.test(b)) - Number(wifi.test(a)));
  const candidate = networks.flatMap(([, entries]) => entries)
    .find(n => n?.family === 'IPv4' && !n.internal &&
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(n.address));
  return candidate ? ['http://' + candidate.address + ':' + port] : [];
}

function requestBases(req, preferred) {
  const authority = req.headers.host;
  if (!authority || /[\s\\/?#@]/.test(authority)) return [];
  let origin;
  try { origin = new URL((req.socket.encrypted ? 'https://' : 'http://') + authority); }
  catch { return []; }
  if (!/^(?:localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/i.test(origin.hostname)) return [origin.origin];
  // Only the machine running the game needs to discover its Wi-Fi invite address.
  return /^(?:::1|(?:::ffff:)?127(?:\.\d+){3})$/i.test(req.socket.remoteAddress) ? preferred : [];
}

export function createApp({ filename = resolve(root, 'data', 'moon-table.sqlite'), now = Date.now, addresses } = {}) {
  const store = openStore(filename, now);
  store.clean();
  const streams = new Map();
  const deadlines = new Map();
  let localBases;

  function roomOrFail(code) {
    const room = store.load(code);
    if (!room) fail(404, '找不到这桌游戏，可能已过期。');
    return room;
  }

  function packet(room, id, bases) {
    return seatPacket(room, id, now(), bases);
  }

  // Forget a stream before closing it, so no later broadcast or heartbeat writes to an ended response.
  function release(client) {
    const clients = streams.get(client.code);
    if (!clients?.delete(client) || clients.size) return;
    streams.delete(client.code);
    clearTimeout(deadlines.get(client.code));
    deadlines.delete(client.code);
  }

  function closeStream(client) {
    release(client);
    client.res.end();
  }

  function push(client, chunk) {
    // A phone that stops reading must not hold up the table: drop its stream and let it reconnect.
    if (client.res.write(chunk)) return;
    release(client);
    client.res.destroy();
  }

  function sendStream(client, room) {
    const data = packet(room, client.id, client.bases);
    // A private night action must not wake unrelated seats or reveal submission timing.
    const snapshot = JSON.stringify({ ...data.view, serverNow: undefined });
    if (snapshot === client.snapshot) return;
    client.snapshot = snapshot;
    push(client, 'data: ' + JSON.stringify(data) + '\n\n');
  }

  function broadcast(room) {
    for (const client of [...(streams.get(room.code) || [])]) {
      if (room.players.some(player => player.id === client.id)) sendStream(client, room);
      else closeStream(client);
    }
    schedule(room);
  }

  function advance(room) {
    if (tick(room, now())) {
      store.saveClock(room);
      broadcast(room);
    }
    return room;
  }

  // Only connected rooms need a live alarm. A reconnect also adjudicates an expired
  // window before accepting an action, including after a process restart.
  function schedule(room) {
    const previous = deadlines.get(room.code);
    if (previous) clearTimeout(previous);
    deadlines.delete(room.code);
    if (!streams.get(room.code)?.size || !room.deadline) return;
    const timer = setTimeout(() => {
      deadlines.delete(room.code);
      const saved = store.load(room.code);
      if (saved && !tick(saved, now())) { schedule(saved); return; }
      if (saved) { store.saveClock(saved); broadcast(saved); }
    }, Math.max(1, room.deadline - now()));
    timer.unref();
    deadlines.set(room.code, timer);
  }

  function enter(code, body, bases) {
    const token = entryToken(body.entryKey, code || 'create');
    const name = playerName(body.name);
    const occupied = store.seat(token);
    if (occupied && (!code || occupied.room === code)) {
      const existing = store.load(occupied.room);
      if (existing) return { ...packet(advance(existing), occupied.id, bases), token };
    }
    const id = randomUUID();
    const room = store.transaction(() => {
      let current;
      if (code) {
        current = roomOrFail(code);
        applyGame(() => joinRoom(current, { id, name }, now()));
        store.save(current);
      } else {
        store.clean();
        let roomCode;
        do { roomCode = String(randomInt(100000, 1000000)); } while (store.load(roomCode));
        current = applyGame(() => createRoom({ code: roomCode, config: body.config, hostId: id, name }, now()));
        store.insert(current);
      }
      store.addSeat(token, current.code, id);
      return current;
    });
    broadcast(room);
    return { ...packet(room, id, bases), token };
  }

  function submit(room, id, body, bases) {
    const { phaseId, requestId } = body;
    checkRequestId(requestId);
    if (store.seen(room.code, id, requestId)) return packet(room, id, bases);
    if (phaseId !== room.phaseId) fail(409, '这个环节已经结束，请查看当前操作。');
    const removed = body.type === 'removeSeat' && room.players.find(p => p.seat === body.target);
    store.transaction(() => {
      applyGame(() => act(room, id, body, now()));
      if (removed) store.removeSeat(room.code, removed.id);
      store.save(room);
      store.record(room.code, id, requestId);
    });
    broadcast(room);
    return packet(room, id, bases);
  }

  function json(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'POST' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) fail(403, '请回到游戏页面操作。');
    if (!url.pathname.startsWith('/api/')) {
      if (!['GET', 'HEAD'].includes(req.method)) fail(405, '不支持此请求。');
      const path = resolve(publicDir, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
      let target;
      try { target = await realpath(path); } catch { fail(404, '页面不存在。'); }
      const sub = relative(publicDir, target);
      if (isAbsolute(sub) || sub.startsWith('..') || !types[extname(target)]) fail(404, '页面不存在。');
      const bytes = await readFile(target);
      res.writeHead(200, { 'Content-Type': types[extname(target)] + '; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : bytes);
    }
    const method = req.method;
    const bases = requestBases(req, localBases);
    if (method === 'GET' && url.pathname === '/api/invite.svg') {
      const svg = inviteImage(url.searchParams.get('url'), link =>
        bases.includes(link.origin) || link.host === req.headers.host);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=300' });
      return res.end(svg);
    }
    if (method === 'GET' && url.pathname === '/api/setup') {
      return json(res, 200, setup(bases, 'sse'));
    }
    if (method === 'POST' && url.pathname === '/api/rooms') return json(res, 201, enter(null, await jsonBody(req), bases));
    const match = /^\/api\/rooms\/(\d{6})(?:\/(join|actions|events))?$/.exec(url.pathname);
    if (!match) fail(404, '未找到房间接口。');
    const [, code, operation] = match;
    if (operation === 'join' && method === 'POST') return json(res, 200, enter(code, await jsonBody(req), bases));
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    const seat = token && store.seat(token);
    if (!seat || seat.room !== code) fail(401, '此浏览器的入座凭证无效。');
    // Read the full request before loading the room. No await splits a mutation.
    const action = operation === 'actions' && method === 'POST' ? await jsonBody(req) : null;
    const room = advance(roomOrFail(code));
    if (action) return json(res, 200, submit(room, seat.id, action, bases));
    if (method !== 'GET') fail(405, '不支持此请求。');
    if (!operation) return json(res, 200, packet(room, seat.id, bases));
    if (operation !== 'events') fail(405, '不支持此请求。');
    const clients = streams.get(code) || new Set();
    const client = { res, code, id: seat.id, bases, snapshot: null };
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
    streams.set(code, clients);
    clients.add(client);
    res.on('close', () => release(client));
    // A failed write to one phone must never take down the whole table.
    res.on('error', () => release(client));
    sendStream(client, room);
    schedule(room);
  }

  const server = createServer((req, res) => {
    route(req, res).catch(err => {
      if (res.headersSent) return res.end();
      if (!(err instanceof HttpError)) console.error('Request failed:', err.message);
      json(res, err.status || 500, { error: err.status ? err.message : '服务暂时无法完成操作，请重试。' });
    });
  });
  server.on('listening', () => { localBases = addresses?.slice(0, 1) ?? lanUrls(server.address().port); });
  const maintenance = setInterval(() => {
    store.clean();
    for (const [code, clients] of [...streams]) {
      const exists = store.load(code);
      for (const client of [...clients]) {
        if (exists) push(client, ': heartbeat\n\n');
        else closeStream(client);
      }
    }
  }, 15000);
  maintenance.unref();
  return {
    server,
    async close() {
      clearInterval(maintenance);
      for (const timer of deadlines.values()) clearTimeout(timer);
      for (const clients of streams.values()) for (const { res } of clients) res.end();
      await new Promise(resolveClose => {
        server.close(resolveClose);
        server.closeAllConnections();
      });
      store.close();
    }
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 8787);
  const app = createApp();
  app.server.on('error', err => {
    console.error(err.code === 'EADDRINUSE' ? '端口已被占用。请打开已启动的游戏，或用 PORT 指定其他端口。' : err.message);
    process.exitCode = 1;
  });
  app.server.listen(port, '0.0.0.0', () => {
    const activePort = app.server.address().port;
    console.log('月下狼桌 · 本机 http://localhost:' + activePort);
    for (const url of lanUrls(activePort)) console.log('同一 Wi-Fi 的手机打开 ' + url);
    console.log('保持这个窗口打开。按 Ctrl+C 结束服务。');
    if (process.platform === 'win32' && process.argv.includes('--open')) {
      const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', 'http://localhost:' + activePort], {
        detached: true, stdio: 'ignore', windowsHide: true
      });
      browser.on('error', () => console.log('请手动打开上方的本机网址。'));
      browser.unref();
    }
  });
}
