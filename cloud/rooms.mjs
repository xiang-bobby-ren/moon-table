import { randomInt } from 'node:crypto';
import { act, createRoom, joinRoom, tick } from '../game.mjs';
import { applyGame, digest, entryToken, fail, HttpError, playerName, seatPacket } from '../protocol.mjs';

async function fetchRoom(sql, code, lock = false) {
  const [row] = await sql`SELECT state FROM moon_table_private.rooms
    WHERE code = ${code} AND expires_at > clock_timestamp() ${lock ? sql`FOR UPDATE` : sql``}`;
  if (!row) fail(404, '找不到这桌游戏，可能已过期。');
  return row.state;
}

function requireSeat(room, id) {
  if (!room.players.some(player => player.id === id)) fail(401, '此浏览器的入座凭证无效。');
}

async function saveMove(sql, room) {
  await sql`UPDATE moon_table_private.rooms
            SET state = ${sql.json(room)}, expires_at = now() + interval '24 hours'
            WHERE code = ${room.code}`;
}

async function advanceClock(sql, room, now) {
  if (tick(room, now)) {
    await sql`UPDATE moon_table_private.rooms SET state = ${sql.json(room)} WHERE code = ${room.code}`;
  }
}

export async function enterRoom(db, code, body, origin) {
  const name = playerName(body.name);
  const token = entryToken(body.entryKey, code || 'create');
  const id = digest(token);
  const room = await db.begin(async tx => {
    if (code) {
      const current = await fetchRoom(tx, code, true);
      if (current.players.some(p => p.id === id)) await advanceClock(tx, current, Date.now());
      else {
        applyGame(() => joinRoom(current, { id, name }, Date.now()));
        await saveMove(tx, current);
      }
      return current;
    }
    await tx`DELETE FROM moon_table_private.rooms WHERE expires_at <= now()`;
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = String(randomInt(100000, 1000000));
      const fresh = applyGame(() => createRoom({ code: candidate, config: body.config, name, hostId: id }, Date.now()));
      const result = await tx`INSERT INTO moon_table_private.rooms (code, creator, state)
                              VALUES (${candidate}, ${id}, ${tx.json(fresh)}) ON CONFLICT DO NOTHING`;
      if (result.count === 1) return fresh;
      // Repeated creation with the same entry key recovers the original seat.
      const [existing] = await tx`SELECT state FROM moon_table_private.rooms WHERE creator = ${id}`;
      if (existing) return existing.state;
    }
    fail(503, '暂时无法分配桌号，请再试一次。');
  });
  return { ...seatPacket(room, id, Date.now(), [origin]), token };
}

export async function readSeat(db, code, id, origin) {
  let room = await fetchRoom(db, code);
  requireSeat(room, id);
  if (room.deadline && room.deadline <= Date.now()) {
    room = await db.begin(async tx => {
      const latest = await fetchRoom(tx, code, true);
      requireSeat(latest, id);
      await advanceClock(tx, latest, Date.now());
      return latest;
    });
  }
  return seatPacket(room, id, Date.now(), [origin]);
}

export async function submitMove(db, code, id, action, origin) {
  const result = await db.begin(async tx => {
    const room = await fetchRoom(tx, code, true);
    requireSeat(room, id);
    const time = Date.now();
    await advanceClock(tx, room, time);
    const [receipt] = await tx`SELECT 1 FROM moon_table_private.actions WHERE
                               room_code = ${code} AND player_id = ${id} AND request_id = ${action.requestId}`;
    if (receipt) return { room };
    // Returning a validation error commits any clock transition already applied.
    if (action.phaseId !== room.phaseId) return { error: new HttpError(409, '这个环节已经结束，请查看当前操作。') };
    try { applyGame(() => act(room, id, action, time)); }
    catch (error) { if (error instanceof HttpError) return { error }; throw error; }
    await saveMove(tx, room);
    await tx`INSERT INTO moon_table_private.actions (room_code, player_id, request_id)
             VALUES (${code}, ${id}, ${action.requestId})`;
    return { room };
  });
  if (result.error) throw result.error;
  return seatPacket(result.room, id, Date.now(), [origin]);
}
