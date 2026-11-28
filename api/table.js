import { enterRoom, readSeat, submitMove } from '../cloud/rooms.mjs';
import { checkRequestId, digest, fail, HttpError, inviteImage, setup } from '../protocol.mjs';
import { postgresConnection } from '../scripts/provision-connection.mjs';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const json = (data, status = 200) => Response.json(data, { status, headers });
let client;

function seatResponse(packet, previousTag) {
  const visibleState = { ...packet.view, serverNow: undefined };
  const tag = '"' + digest(JSON.stringify(visibleState)) + '"';
  const snapshotHeaders = { ...headers, ETag: tag, 'X-Moon-Time': String(packet.serverTime), Vary: 'Authorization' };
  if (previousTag === tag) return new Response(null, { status: 304, headers: snapshotHeaders });
  return Response.json(packet, { headers: snapshotHeaders });
}

async function database() {
  if (!client) {
    const connection = postgresConnection();
    if (!connection) fail(503, '主持服务尚未连接数据库。');
    const { default: postgres } = await import('postgres');
    client ??= postgres(connection.url, connection.options);
  }
  return client;
}

async function bodyOf(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') fail(415, '请使用 JSON 提交操作。');
  const limit = 8192;
  if (Number(request.headers.get('content-length')) > limit) fail(413, '提交的内容过长。');
  if (!request.body) fail(400, '无法读取提交的内容。');
  const decoder = new TextDecoder();
  let length = 0;
  let text = '';
  for await (const chunk of request.body) {
    length += chunk.byteLength;
    if (length > limit) fail(413, '提交的内容过长。');
    text += decoder.decode(chunk, { stream: true });
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  fail(400, '无法读取提交的内容。');
}

export function makeHandler(getDb) {
  return async function handle(request) {
    try {
      const url = new URL(request.url);
      const path = url.pathname === '/api/table' ? url.searchParams.get('route') : url.pathname.slice('/api/'.length);
      const method = request.method;
      const origin = request.headers.get('origin');
      if (method === 'POST' && origin && origin !== url.origin) fail(403, '请回到游戏页面操作。');
      if (method === 'GET' && path === 'setup') return json(setup([], 'poll'));
      if (method === 'GET' && path === 'invite.svg') {
        const svg = inviteImage(url.searchParams.get('url'), link => link.origin === url.origin);
        return new Response(svg, { headers: { ...headers, 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=300' } });
      }
      if (method === 'POST' && path === 'rooms') {
        const body = await bodyOf(request);
        return json(await enterRoom(await getDb(), null, body, url.origin), 201);
      }
      const parts = /^rooms\/(\d{6})(?:\/(join|actions|events))?$/.exec(path || '');
      if (!parts) fail(404, '未找到房间接口。');
      const [, code, operation] = parts;
      if (method === 'POST' && operation === 'join') {
        const body = await bodyOf(request);
        return json(await enterRoom(await getDb(), code, body, url.origin));
      }
      const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization') || '')?.[1];
      if (!token) fail(401, '此浏览器的入座凭证无效。');
      const id = digest(token);
      if (method === 'GET' && !operation) {
        const packet = await readSeat(await getDb(), code, id, url.origin);
        return seatResponse(packet, request.headers.get('if-none-match'));
      }
      if (method === 'POST' && operation === 'actions') {
        const body = await bodyOf(request);
        checkRequestId(body.requestId);
        return json(await submitMove(await getDb(), code, id, body, url.origin));
      }
      fail(405, '此请求方式不适用于当前房间。');
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error('Moon Table database request failed', err.code || err.name);
      return json({ error: '主持服务暂时无法读写房间，请稍后重试。' }, 503);
    }
  };
}

export default { fetch: makeHandler(database) };
