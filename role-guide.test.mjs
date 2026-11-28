import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { ROLE_LABELS } from './game.mjs';
import { ONE_NIGHT_ROLE_LABELS } from './one-night.mjs';

test('the public guide covers every role and distinguishes its two rulesets', async () => {
  const window = {};
  const english = await readFile(new URL('./public/role-guide-en.js', import.meta.url), 'utf8');
  runInNewContext(english, { window });
  const script = await readFile(new URL('./public/role-guide.js', import.meta.url), 'utf8');
  runInNewContext(script, { window });
  const guide = window.moonRoleGuide;
  for (const [mode, labels] of Object.entries({ classic: ROLE_LABELS, oneNight: ONE_NIGHT_ROLE_LABELS })) {
    assert.equal(guide.list(mode).length, Object.keys(labels).length);
    for (const [role, name] of Object.entries(labels)) {
      const card = guide.get(mode, role);
      assert.equal(card.name, name);
      for (const field of ['camp', 'ability', 'tip', 'win']) assert.ok(card[field]?.trim());
      const englishCard = guide.get(mode, role, 'en');
      assert.equal(englishCard.role, role);
      for (const field of ['name', 'camp', 'ability', 'tip', 'win']) {
        assert.ok(englishCard[field]?.trim());
        assert.doesNotMatch(englishCard[field], /\p{Script=Han}/u);
      }
    }
  }
  assert.notEqual(guide.get('classic', 'seer').ability, guide.get('oneNight', 'seer').ability);
  assert.equal(guide.get('classic', 'minion'), null);
});

test('both languages can render the same stored events, role notes and wolf signals', async () => {
  const window = {};
  const script = await readFile(new URL('./public/game-messages.js', import.meta.url), 'utf8');
  runInNewContext(script, { window });
  const t = window.moonGameText;
  assert.equal(t('倒钩'), 'Distance from our fellow wolves');
  assert.equal(t('警长投票（复投） · 1 号、12 号 平票'), 'Sheriff election runoff · tie between #1, #12.');
  assert.equal(t('放逐投票 · 20 号 得票最高'), 'Exile vote · #20 received the most votes.');
  assert.equal(t('中央 2 号牌是狼人，中央 3 号牌是平民。'), 'Center card 2 was Werewolf. Center card 3 was Villager.');
  assert.equal(t('起始 → 最终身份：1 号 强盗 → 狼人；2 号 狼人 → 强盗。最终中央牌（1–3）：平民、爪牙、失眠者。'),
    'Starting → final cards: #1 Robber → Werewolf; #2 Werewolf → Robber. Final center cards (1–3): Villager, Minion, Insomniac.');
  assert.match(t('等所有玩家确认准备后再开局'), /Every player/);
});

test('table talk shows both languages at once, with prompts for the selected rules', async () => {
  const window = {};
  const script = await readFile(new URL('./public/table-talk.js', import.meta.url), 'utf8');
  runInNewContext(script, { window });
  const en = window.moonTableTalk('oneNight', 'en');
  const zh = window.moonTableTalk('classic', 'zh');
  assert.match(en, /<b lang="en">Which seat do you mean/);
  assert.match(en, /<span lang="zh-CN">你指的是几号/);
  assert.match(en, /Who moved the card/);
  assert.match(zh, /<b lang="zh-CN">你指的是几号/);
  assert.match(zh, /Which night did you check/);
});
