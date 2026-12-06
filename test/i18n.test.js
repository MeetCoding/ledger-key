const test = require('node:test');
const assert = require('node:assert/strict');
const I18n = require('../renderer/i18n.js');

test('Hindi transliteration (phonetic)', () => {
  const T = I18n.translitHi;
  assert.equal(T('raam'), 'राम');
  assert.equal(T('Raam'), 'राम');
  assert.equal(T('namaste'), 'नमस्ते');
  assert.equal(T('bhaarat'), 'भारत');
  assert.equal(T('kumaar'), 'कुमार');
  assert.equal(T('dillii'), 'दिल्ली');
  assert.equal(T('shrii'), 'श्री');
  assert.equal(T('gupt'), 'गुप्त');
  assert.equal(T('ram 42'), 'रम 42');
  assert.equal(T('aaTaa'), 'आटा');
  assert.equal(T('xatriya'), 'क्षत्रिय');
  assert.equal(T('maMgal'), 'मंगल');
});

test('last word transliteration keeps the rest of the field', () => {
  const r = I18n.translitLastWord('Sharma raam', 11);
  assert.equal(r.value, 'Sharma राम');
  assert.equal(r.caret, 10);
  assert.deepEqual(I18n.translitLastWord('१२', 2), { value: '१२', caret: 2 });
});

test('interface translation with suffixes; unknown strings stay English', () => {
  const t = s => I18n.t(s, 'hi');
  assert.equal(t('Balance Sheet'), 'तुलन पत्र');
  assert.equal(t('Name :'), 'नाम :');
  assert.equal(t('  Quit'), '  बाहर निकलें');
  assert.equal(t('Create Ledger (Alt+C)'), 'खाता बनाएं (Alt+C)');
  assert.equal(t('Ravi Stores'), 'Ravi Stores');
  assert.equal(I18n.t('Balance Sheet', 'en'), 'Balance Sheet');
  const n = Object.keys(I18n.DICTS.hi).length;
  assert.ok(n > 380, 'dictionary has ' + n + ' entries');
});

test('regional display languages: 8 languages with the core screens', () => {
  const I = require('../renderer/i18n.js'); require('../renderer/i18n-regional.js');
  const codes = ['gu', 'mr', 'bn', 'ta', 'te', 'kn', 'ml', 'pa'];
  for (const c of codes) {
    assert.ok(I.LANGS.some(l => l.code === c && l.partial), c + ' listed');
    for (const k of I.REGIONAL_KEYS) { const v = I.t(k, c); assert.ok(v && v !== k || /^(POS|GST|TDS)/.test(k), c + ': ' + k); }
  }
  assert.equal(I.t('Gateway of LedgerKey', 'mr'), 'लेजरकीचे प्रवेशद्वार');
  assert.equal(I.t('Delete (Alt+D)', 'bn'), 'মুছুন (Alt+D)');
  assert.equal(I.t('Some text not in the list', 'ta'), 'Some text not in the list');
});
