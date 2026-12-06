const assert = require('node:assert/strict');
const test = require('node:test');
const { loadClassic } = require('../helpers/load-classic.cjs');

test('TextSourceRange.isAlpha accepts Unicode letters, hyphen, apostrophe and rejects pipe/NBSP', () => {
    const TextSourceRange = loadClassic('src/fg/js/range.js', 'TextSourceRange', {});
    const range = new TextSourceRange({});

    for (const ch of ['a', 'Z', 'ç', 'ğ', 'İ', 'ö', 'ş', 'ü', '-', "'", '’']) {
        assert.equal(range.isAlpha(ch), true, `expected ${ch} to be alpha`);
    }
    for (const ch of ['|', '\u00A0', ' ', '.', ',', '!', '?', '0', '9', '/']) {
        assert.equal(range.isAlpha(ch), false, `expected ${JSON.stringify(ch)} not to be alpha`);
    }
});
