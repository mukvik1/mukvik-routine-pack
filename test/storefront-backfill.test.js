const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backfill = require('../config/storefront-backfill-messages.json');
const locales = ['uk', 'de', 'es', 'th', 'id', 'ar', 'hi', 'it', 'pt-BR', 'ko', 'vi', 'zh-CN', 'ja', 'nl', 'pl'];

test('backfill covers every non-English storefront locale and nothing else', () => {
  assert.deepEqual(Object.keys(backfill).sort(), [...locales].sort());
});

test('backfill entries are non-empty strings that keep count placeholders', () => {
  for (const [locale, entries] of Object.entries(backfill)) {
    for (const [key, value] of Object.entries(entries)) {
      assert.equal(typeof value, 'string', `${locale}: ${key}`);
      assert.ok(value.trim().length > 0, `${locale}: empty translation for ${key}`);
      assert.equal(value, value.trim(), `${locale}: stray whitespace in ${key}`);
      assert.equal(key.includes('{count}'), value.includes('{count}'), `${locale}: {count} mismatch in ${key}`);
      assert.ok(!/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(value), `${locale}: directional control character in ${key}`);
    }
  }
});

test('interface labels built by the storefront script are translated in every locale', () => {
  const labels = ['Tone Play', 'Wordplay', 'DJ Tricks', 'Creative Transitions', 'Legal'];
  for (const locale of locales) {
    for (const label of labels) {
      assert.ok(backfill[locale][label], `${locale}: missing ${label}`);
    }
  }
});

test('the build merges the backfill underneath existing translations', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'sync-assets.js'), 'utf8');
  assert.match(source, /storefront-backfill-messages\.json/);
  assert.match(source, /messages\[locale\]=\{\.\.\.entries,\.\.\.messages\[locale\]\}/);
});

test('labels created at runtime carry a translation key', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'web', 'storefront-refresh.js'), 'utf8');
  assert.match(script, /label\.dataset\.i18n='Legal'/);
  assert.match(script, /<li data-i18n="'\+skill\+'">/);
});
