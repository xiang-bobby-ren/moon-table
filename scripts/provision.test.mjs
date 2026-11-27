import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server.mjs';
import { inviteSvg } from '../invite.mjs';
import { postgresConnection } from './provision-connection.mjs';
import { phoneOrigin, provisionRoom } from './provision-room.mjs';
import { provisionSchema } from './provision-schema.mjs';

test('schema and runtime share the Marketplace URI, TLS and pooling configuration', () => {
  const example = 'postgresql://test:pass%40x@db.example/postgres?workaround=supabase-pooler.vercel&pgbouncer=true&sslmode=verify-full';
  assert.equal(postgresConnection({}), null);
  const { url, options } = postgresConnection({ POSTGRES_URL: example });
  const decoded = new URL(url);
  assert.equal(decoded.password, 'pass%40x');
  assert.equal(decoded.searchParams.has('workaround'), false);
  assert.equal(decoded.searchParams.has('pgbouncer'), false);
  assert.equal(options.ssl, 'verify-full');
  assert.equal(options.prepare, false);
  assert.equal(options.max_pipeline, 1);
  assert.equal(postgresConnection({ DATABASE_URL: 'postgres://localhost/x?sslmode=disable', POSTGRES_URL: example }).options.ssl, false);
  assert.equal(postgresConnection({ DATABASE_URL: 'postgres://db.example/x?sslmode=disable' }).options.ssl, 'require');
  assert.throws(() => postgresConnection({ DATABASE_URL: 'secret-invalid-input' }), error => !error.message.includes('secret-invalid-input'));
});

test('a local host QR uses the same service port on a physical interface', () => {
  const nics = { WiFi: [{ address: '192.168.0.12', internal: false }] };
  const home = 'http://localhost:8787';
  const advertised = ['https://unrelated.example:8787', 'http://192.168.0.12:9999', 'http://192.168.0.12:8787'];
  assert.equal(phoneOrigin(home, advertised, nics), 'http://192.168.0.12:8787');
  assert.equal(phoneOrigin(home, advertised.slice(0, 2), nics), home);
  assert.equal(phoneOrigin('https://moon.example', advertised, nics), 'https://moon.example');
});

test('concurrent and repeated setup deliver one real room, separate guest QR and private owner card', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'moon-provision-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const app = createApp({ filename: ':memory:', addresses: [] });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(() => app.close());
  const origin = 'http://127.0.0.1:' + app.server.address().port;

  const input = { url: origin, output: folder, mode: 'oneNight', size: 20 };
  const [room, same] = await Promise.all([provisionRoom(input), provisionRoom(input)]);
  assert.deepEqual(room, same);
  assert.deepEqual(await provisionRoom({ url: origin, output: folder }), room);
  await assert.rejects(provisionRoom({ ...input, size: 19 }), /另一组/);

  const card = await readFile(room.ownerCard, 'utf8');
  const token = /#seat=([a-f0-9]{64})/.exec(card)?.[1];
  assert.ok(token);
  const saved = JSON.parse(await readFile(join(folder, 'room.private.json'), 'utf8'));
  const qr = await readFile(room.guestQrFile, 'utf8');
  assert.equal(qr.trim(), inviteSvg(room.roomUrl));
  assert.ok(card.includes(inviteSvg(room.roomUrl + '#seat=' + token)));
  assert.equal(room.roomUrl, origin + '/?room=' + room.code);
  assert.equal(new URL(room.qrUrl).searchParams.get('url'), room.roomUrl);
  for (const visible of [JSON.stringify(room), qr]) {
    assert.ok(!visible.includes(token) && !visible.includes(saved.entryKey));
  }
  const state = await (await fetch(origin + '/api/rooms/' + room.code, { headers: { Authorization: 'Bearer ' + token } })).json();
  assert.equal(state.view.me.isHost, true);
  assert.equal(state.view.config.size, 20);

  await writeFile(join(folder,'unrelated.txt'), 'existing file');
  await assert.rejects(provisionRoom(input), /其他文件/);
});

test('a credentialed setup request never follows a redirect', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'moon-redirect-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  let leaked = false;
  const server = createServer((req, res) => {
    if (req.url === '/api/setup') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ presets: [], oneNightPresets: [] }));
    }
    if (req.url === '/api/rooms') {
      res.writeHead(307, { Location: '/untrusted' });
      return res.end();
    }
    leaked = true;
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  await assert.rejects(provisionRoom({ url: 'http://127.0.0.1:' + server.address().port, output: folder }), /连接/);
  assert.equal(leaked, false);
  await assert.rejects(provisionRoom({ url:'http://untrusted.example', output:folder }), /HTTPS/);
});

test('concurrent production builds install the canonical schema once on PostgreSQL', {
  skip: process.env.MOON_TEST_DATABASE_URL ? false : 'requires local MOON_TEST_DATABASE_URL'
}, async t => {
  const url = new URL(process.env.MOON_TEST_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  const { default: postgres } = await import('postgres');
  const admin = postgres(url.href, { max: 1, prepare: false });
  const name = 'moon_provision_' + randomUUID().replaceAll('-', '');
  let made = false;
  t.after(async () => {
    try { if (made) await admin`drop database ${admin(name)}`; }
    finally { await admin.end(); }
  });
  await admin`create database ${admin(name)}`;
  made = true;
  url.pathname = '/' + name;
  url.searchParams.set('sslmode', 'disable');
  url.searchParams.set('workaround', 'supabase-pooler.vercel');
  await Promise.all([1, 2].map(() => provisionSchema({ env: { POSTGRES_URL: url.href } })));
});
