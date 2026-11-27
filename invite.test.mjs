import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { makeHandler } from './api/table.js';
import { inviteSvg } from './invite.mjs';
import { createApp } from './server.mjs';

// The two public QR formats must stay usable before any room or database exists.
async function verifyPublicCodes(origin, send) {
  for (const path of ['/', '/?room=123456']) {
    const address = origin + path;
    const response = await send('/api/invite.svg?url=' + encodeURIComponent(address));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /image\/svg\+xml/);
    assert.equal(await response.text(), inviteSvg(address));
  }
  const privateCard = origin + '/?room=123456#seat=' + 'a'.repeat(64);
  assert.equal((await send('/api/invite.svg?url=' + encodeURIComponent(privateCard))).status, 400);
}

test('hosted homepage and room QR encode only their public browser addresses', async () => {
  const handler = makeHandler(() => assert.fail('QR requests must not use a database'));
  const origin = 'https://moontable.example';
  await verifyPublicCodes(origin, path => handler(new Request(origin + path)));
});

test('LAN homepage and room QR can encode the Wi-Fi address from the computer', async t => {
  const wifi = 'http://192.168.12.34:8787';
  const app = createApp({ filename: ':memory:', addresses: [wifi] });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(() => app.close());
  const local = 'http://127.0.0.1:' + app.server.address().port;
  assert.deepEqual((await (await fetch(local + '/api/setup')).json()).startUrls, [wifi]);
  await verifyPublicCodes(wifi, path => fetch(local + path));
});
