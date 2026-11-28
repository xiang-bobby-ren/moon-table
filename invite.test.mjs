import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { makeHandler } from './api/table.js';
import { inviteSvg } from './invite.mjs';
import { createApp, lanUrls } from './server.mjs';

// Public invitations must work before any room or database exists.
async function verifyPublicCodes(origin, send) {
  const getQr = address => send('/api/invite.svg?url=' + encodeURIComponent(address));
  for (const path of ['/', '/?room=123456', '/?new=classic&size=6', '/?new=classic&size=20',
    '/?new=oneNight&size=3', '/?new=oneNight&size=20']) {
    const address = origin + path;
    const response = await getQr(address);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('content-type'), /image\/svg\+xml/);
    assert.equal(await response.text(), inviteSvg(address));
  }
  const plan = '/?new=classic&size=9';
  const credentialedPlan = new URL(plan, origin);
  credentialedPlan.username = 'user';
  credentialedPlan.password = 'test';
  const invalid = [
    origin + '/?room=123456#seat=' + 'a'.repeat(64),
    origin + plan + '#private', origin + plan + '#', credentialedPlan.href,
    'https://other.example' + plan, origin + '/other' + plan,
    origin + '/?new=classic&size=5', origin + '/?new=oneNight&size=21',
    origin + '/?new=unknown&size=9', origin + '/?new=classic&size=09', origin + '/?new=classic',
    origin + plan + '&extra=1', origin + plan + '&size=9', origin + '/?size=9&new=classic',
  ];
  for (const address of invalid) assert.equal((await getQr(address)).status, 400, address);
}

test('hosted QR encodes public homepage, room and supported table plan addresses', async () => {
  const handler = makeHandler(() => assert.fail('QR requests must not use a database'));
  const origin = 'https://moontable.example';
  await verifyPublicCodes(origin, path => handler(new Request(origin + path)));
});

test('LAN QR encodes homepage, room and supported table plans at the Wi-Fi address', async t => {
  const wifi = 'http://192.168.12.34:8787';
  const app = createApp({ filename: ':memory:', addresses: [wifi, 'http://10.3.2.1:8787'] });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(() => app.close());
  const local = 'http://127.0.0.1:' + app.server.address().port;
  assert.deepEqual((await (await fetch(local + '/api/setup')).json()).startUrls, [wifi]);
  await verifyPublicCodes(wifi, path => fetch(local + path));

  // A phone using a custom LAN hostname sees that hostname in setup, in its
  // seat packet, and in the first SSE packet even when the desktop has other adapters.
  const phoneHost = 'table.local:' + app.server.address().port;
  const sendPhone = async (path, body, token) => {
    const headers = { Host: phoneHost };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const req = request(local + path, { method: body ? 'POST' : 'GET', headers });
    const received = once(req, 'response');
    req.end(body && JSON.stringify(body));
    const [response] = await received;
    assert.ok(response.statusCode === 200 || response.statusCode === 201);
    if (path.endsWith('/events')) {
      const [first] = await once(response, 'data');
      response.destroy();
      return JSON.parse(first.toString().trim().slice('data: '.length));
    }
    const chunks = [];
    for await (const chunk of response) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks));
  };
  const phoneOrigin = 'http://' + phoneHost;
  assert.deepEqual((await sendPhone('/api/setup')).startUrls, [phoneOrigin]);
  const seat = await sendPhone('/api/rooms', { name: 'Guest', config: { size: 6 } });
  const invite = [phoneOrigin + '/?room=' + seat.code];
  assert.deepEqual(seat.joinUrls, invite);
  assert.deepEqual((await sendPhone('/api/rooms/' + seat.code + '/events', null, seat.token)).joinUrls, invite);
});

test('LAN discovery selects only one physical private Wi-Fi address, with wired fallback', () => {
  const nic = address => [{ family: 'IPv4', internal: false, address }];
  const networks = {
    'Wi-Fi Direct Virtual Adapter': nic('192.168.88.1'),
    docker0: nic('172.18.0.1'),
    Tailscale: nic('100.70.0.1'),
    wired: nic('172.16.4.1'),
    'Wi-Fi': nic('192.168.30.6'),
  };
  assert.deepEqual(lanUrls(4210, networks), ['http://192.168.30.6:4210']);
  delete networks['Wi-Fi'];
  assert.deepEqual(lanUrls(4210, networks), ['http://172.16.4.1:4210']);
  delete networks.wired;
  assert.deepEqual(lanUrls(4210, networks), []);
});
