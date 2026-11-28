import assert from 'node:assert/strict';
import test from 'node:test';
import { makeHandler } from '../api/table.js';

function createRequest(body, headers = {}) {
  return new Request('https://moon-table.test/api/rooms', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body, duplex: 'half',
  });
}

test('cloud room creation stops reading as soon as JSON exceeds the byte limit', async () => {
  for (const declaredLength of [undefined, '10', '8193']) {
    const chunks = [new Uint8Array(8192), Uint8Array.of(32), Uint8Array.of(32)];
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream({
      pull(controller) {
        if (pulls < chunks.length) controller.enqueue(chunks[pulls++]);
        else controller.close();
      },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const headers = declaredLength === undefined ? {} : { 'Content-Length': declaredLength };
    const handle = makeHandler(() => assert.fail('Oversized input reached the database'));
    assert.equal((await handle(createRequest(body, headers))).status, 413);
    assert.equal(pulls, declaredLength === '8193' ? 0 : 2);
    if (pulls) assert.equal(cancelled, true);
  }
});

test('cloud room creation accepts exactly 8192 bytes with a UTF-8 name split across chunks', async () => {
  const name = '月';
  const bytes = Buffer.from(JSON.stringify({ name }));
  const split = bytes.indexOf(Buffer.from(name)) + 1;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, split));
      controller.enqueue(bytes.subarray(split));
      controller.enqueue(Buffer.alloc(8192 - bytes.length, 32));
      controller.close();
    },
  });
  const tx = Object.assign(async () => ({ count: 1 }), { json: value => value });
  const handle = makeHandler(() => ({ begin: run => run(tx) }));
  const response = await handle(createRequest(body));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).view.players[0].name, name);
});
