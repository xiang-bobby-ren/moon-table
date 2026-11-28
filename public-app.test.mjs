import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('switching language after a lost join response retries the same seat', async () => {
  const listeners = {};
  const fields = new Map();
  const element = id => {
    if (!fields.has(id)) fields.set(id, {
      dataset: {},
      setAttribute() {},
      addEventListener(type, listener) { listeners[id + '/' + type] = listener; },
      querySelector(selector) { return element(id + ' ' + selector); },
    });
    return fields.get(id);
  };
  const document = {
    ...element('document'),
    documentElement: {},
    querySelector: element,
    querySelectorAll: () => [],
    getElementById: id => element('#' + id),
  };
  const dialog = element('#dialog');
  dialog.showModal = () => { dialog.open = true; };
  const body = element('#dialog-body');
  body.contains = form => element('#join-form') === form;
  // Model the form replacement that assigning dialog-body.innerHTML performs.
  Object.defineProperty(body, 'innerHTML', { set(html) {
    if (!html.includes('id="join-form"')) return;
    const [, key] = html.match(/data-key="([^"]+)"/);
    const [, code] = html.match(/name="code"[^>]*value="([^"]*)"/);
    fields.delete('#join-form');
    const f = element('#join-form');
    f.id = 'join-form';
    f.dataset = { key };
    f.elements = { code: { value: code }, name: { value: '' } };
    fields.delete('#join-form [type="submit"]');
  } });

  const joins = [];
  const page = await readFile(new URL('./public/app.js', import.meta.url), 'utf8');
  runInNewContext(page, {
    document, window: { addEventListener() {} }, navigator: { language: 'en' },
    location: new URL('https://table.example/?room=123456'),
    crypto, URLSearchParams, AbortController, setTimeout() {}, clearTimeout() {}, setInterval() {},
    fetch: async (url, options) => {
      if (url === '/api/setup') return new Promise(() => {});
      assert.equal(url, '/api/rooms/123456/join');
      joins.push(JSON.parse(options.body));
      throw new Error('Response lost after the server accepted the request.');
    },
  });

  element('#join-form').elements.name.value = 'Guest';
  const submit = () => listeners['#dialog-body/submit']({
    preventDefault() {}, target: element('#join-form'),
  });
  await submit();
  listeners['document/click']({ target: { closest: () => ({ dataset: { do: 'language' } }) } });
  await submit();
  assert.equal(joins.length, 2);
  assert.deepEqual(joins[1], joins[0]);
  assert.equal(joins[0].name, 'Guest');
  assert.match(joins[0].entryKey, /^[a-f0-9]{40}$/);
});
