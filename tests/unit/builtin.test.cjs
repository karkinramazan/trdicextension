const assert = require('node:assert/strict');
const test = require('node:test');
const { loadClassic } = require('../helpers/load-classic.cjs');

const entrShardW = {
    wug: { r: 'wʌɡ', d: [{ p: 'isim', t: ['küçük yapay yaratık'] }], e: [['The wug hopped away across the garden.', 'Wug bahçenin karşısına zıpladı.']] },
    flindle: { d: [{ p: 'isim', t: ['okunuşsuz yapay isim'] }] }
};

async function loadedDictionary() {
    const Builtin = loadClassic('src/bg/js/builtin.js', 'Builtin', {
        fetch: async url => {
            if (url === '/bg/data/entr/w.json' || url === '/bg/data/entr/f.json') {
                return { ok: true, json: async () => structuredClone(entrShardW) };
            }
            return { ok: true, json: async () => ({}) };
        }
    });
    const dictionary = new Builtin();
    await dictionary.loadData();
    return dictionary;
}

test('Builtin loads sharded entr data and returns serialized readings, definitions and examples', async () => {
    const dictionary = await loadedDictionary();
    const result = await dictionary.findShardedTerm('entr', 'wug');
    assert.equal(typeof result, 'string');
    assert.deepEqual(JSON.parse(result), entrShardW.wug);
});

test('Builtin preserves an entry without readings or examples', async () => {
    const dictionary = await loadedDictionary();
    const result = await dictionary.findShardedTerm('entr', 'flindle');
    assert.deepEqual(JSON.parse(result), entrShardW.flindle);
});

test('Builtin returns null for absent, empty and inherited dictionary keys after loading', async () => {
    const dictionary = await loadedDictionary();
    for (const word of ['unlisted-word', '', 'constructor', 'toString']) {
        assert.equal(await dictionary.findShardedTerm('entr', word), null, word);
    }
});

test('Builtin performs a case-sensitive lookup', async () => {
    const dictionary = await loadedDictionary();
    assert.equal(await dictionary.findShardedTerm('entr', 'Wug'), null);
    assert.equal(await dictionary.findShardedTerm('entr', 'WUG'), null);
    assert.ok(await dictionary.findShardedTerm('entr', 'wug'));
});
