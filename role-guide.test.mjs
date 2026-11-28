import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { ROLE_LABELS } from './game.mjs';
import { ONE_NIGHT_ROLE_LABELS } from './one-night.mjs';

test('the public guide covers every role and distinguishes its two rulesets', async () => {
  const window = {};
  const script = await readFile(new URL('./public/role-guide.js', import.meta.url), 'utf8');
  runInNewContext(script, { window });
  const guide = window.moonRoleGuide;
  for (const [mode, labels] of Object.entries({ classic: ROLE_LABELS, oneNight: ONE_NIGHT_ROLE_LABELS })) {
    assert.equal(guide.list(mode).length, Object.keys(labels).length);
    for (const [role, name] of Object.entries(labels)) {
      const card = guide.get(mode, role);
      assert.equal(card.name, name);
      for (const field of ['camp', 'ability', 'tip', 'win']) assert.ok(card[field]?.trim());
    }
  }
  assert.notEqual(guide.get('classic', 'seer').ability, guide.get('oneNight', 'seer').ability);
  assert.equal(guide.get('classic', 'minion'), null);
});
