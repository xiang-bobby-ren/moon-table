import { createHash, randomBytes } from 'node:crypto';
import { PRESETS, ROLE_LABELS, WOLF_SIGNALS, ONE_NIGHT_PRESETS, ONE_NIGHT_ROLE_LABELS, view } from './game.mjs';
import { inviteSvg } from './invite.mjs';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };
export const digest = value => createHash('sha256').update(value).digest('hex');

export function applyGame(operation) {
  try { return operation(); }
  catch (err) { throw new HttpError(400, err.message || '这项操作当前不可用。'); }
}

export function entryToken(key, scope) {
  if (key === undefined) return randomBytes(32).toString('hex');
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(key)) fail(400, '入座凭证格式错误。');
  return digest('moon-table/entry/v1/' + scope + '/' + key);
}

export function playerName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || Array.from(name).length > 16 || /[\u0000-\u001f\u007f]/.test(name)) fail(400, '昵称请填写 1–16 个字符。');
  return name;
}

export function checkRequestId(id) {
  if (typeof id !== 'string' || !/^[\w-]{8,100}$/.test(id)) fail(400, '操作缺少有效的请求编号。');
}

export function setup(startUrls, realtime) {
  return { presets: PRESETS, roleLabels: ROLE_LABELS, wolfSignals: WOLF_SIGNALS,
    oneNightPresets: ONE_NIGHT_PRESETS, oneNightRoleLabels: ONE_NIGHT_ROLE_LABELS, startUrls, realtime };
}

export function seatPacket(room, id, time, bases) {
  return { code: room.code, view: view(room, id, time), serverTime: time,
    joinUrls: bases.map(base => base + '/?room=' + room.code) };
}

const tablePlans = new Set([
  ...PRESETS.map(({ size }) => '?new=classic&size=' + size),
  ...ONE_NIGHT_PRESETS.map(({ size }) => '?new=oneNight&size=' + size),
]);

export function inviteImage(url, knownOrigin) {
  let link;
  try { link = new URL(url); } catch { fail(400, '邀请链接无效。'); }
  const publicQuery = !link.search || /^\?room=\d{6}$/.test(link.search) || tablePlans.has(link.search);
  if (!knownOrigin(link) || !['http:', 'https:'].includes(link.protocol) || link.pathname !== '/' ||
      !publicQuery || link.username || link.password || link.href.includes('#')) fail(400, '邀请链接无效。');
  return inviteSvg(link.href);
}
