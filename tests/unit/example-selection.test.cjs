const assert = require('node:assert/strict');
const test = require('node:test');
const { loadClassic } = require('../helpers/load-classic.cjs');

function makeApi(overrides = {}) {
    return {
        locale: async () => 'tr-TR',
        deinflect: async () => [],
        getBuiltin: async () => null,
        fetch: async () => null,
        ...overrides
    };
}

function loadDict(clsPath, clsName, api) {
    return loadClassic(clsPath, clsName, { api, setTimeout, clearTimeout });
}

function countRenderedExamples(notes) {
    if (!notes || !notes[0]) return 0;
    const html = notes[0].definitions.join('\n');
    const matches = html.match(/<li class='sent'>/g);
    return matches ? matches.length : 0;
}

test('1) API returns 5 raw examples that fail quality filter -> fills from offline builtin', async () => {
    const api = makeApi({
        fetch: async url => {
            if (url.includes('translate.googleapis.com')) {
                return JSON.stringify([[['koşmak', 'run']], [['verb', ['koşmak']]]]);
            }
            if (url.includes('api.dictionaryapi.dev')) {
                return JSON.stringify([{
                    word: 'run',
                    phonetics: [{ text: '/rʌn/' }],
                    meanings: [{
                        partOfSpeech: 'verb',
                        definitions: [
                            { definition: 'move fast', example: 'Run fast.' },
                            { definition: 'go', example: 'I run.' },
                            { definition: 'move', example: 'Run away now.' },
                            { definition: 'act', example: 'run.' },
                            { definition: 'try', example: 'He can run.' }
                        ]
                    }]
                }]);
            }
            return null;
        },
        getBuiltin: async () => JSON.stringify({
            r: 'rʌn',
            d: [{ p: 'fiil', t: ['koşmak'] }],
            e: [
                ['Every morning I run along the quiet river path.', 'Her sabah sakin nehir yolu boyunca koşarım.'],
                ['She decided to run for student council this semester.', 'Bu dönem öğrenci konseyi için aday olmaya karar verdi.']
            ]
        })
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const dict = new Google({ maxexample: '2', exampleSource: 'auto' });
    const res = await dict.findTerm('run');
    assert.equal(countRenderedExamples(res), 2);
    assert.ok(res[0].definitions.join('').includes('quiet river path'));
});

test('2) Translation batch fails -> falls back to offline/Tatoeba instead of dropping examples', async () => {
    const api = makeApi({
        fetch: async url => {
            if (url.includes('translate.googleapis.com') && url.includes('q=run')) {
                return JSON.stringify([[['koşmak', 'run']], [['verb', ['koşmak']]]]);
            }
            if (url.includes('api.dictionaryapi.dev')) {
                return JSON.stringify([{
                    word: 'run',
                    meanings: [{
                        partOfSpeech: 'verb',
                        definitions: [{
                            definition: 'move fast',
                            example: 'The athletes run around the stadium track every morning.'
                        }]
                    }]
                }]);
            }
            if (url.includes('tatoeba.org')) {
                return JSON.stringify({
                    results: [{
                        text: 'Children love to run across the green meadow together.',
                        translations: [[{ lang: 'tur', text: 'Çocuklar yeşil çayırda birlikte koşmayı çok severler.' }]]
                    }]
                });
            }
            // translateBatch fails (returns null)
            return null;
        }
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const dict = new Google({ maxexample: '1', exampleSource: 'auto' });
    const res = await dict.findTerm('run');
    assert.equal(countRenderedExamples(res), 1);
    assert.ok(res[0].definitions.join('').includes('green meadow'));
});

test('3) No internet -> offline builtin examples still work without Turkish word meanings', async () => {
    const api = makeApi({
        fetch: async () => null,
        getBuiltin: async () => JSON.stringify({
            r: 'ˈæpl',
            d: [{ p: 'isim', t: ['elma'] }],
            e: [['She picked a fresh red apple from the tall tree.', 'Uzun ağaçtan taze kırmızı bir elma kopardı.']]
        })
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const dict = new Google({ maxexample: '2' });
    const res = await dict.findTerm('apple');
    assert.equal(res.length, 1);
    assert.ok(!res[0].definitions.join('').includes('tr_tran'));
    assert.equal(countRenderedExamples(res), 1);
});

test('4) maxexample=0 renders zero examples in both entr_Google and builtin_entr_Local', async () => {
    const api = makeApi({
        getBuiltin: async () => JSON.stringify({
            r: 'ˈæpl',
            d: [{ p: 'isim', t: ['elma'] }],
            e: [['She picked a fresh red apple from the tall tree.', 'Uzun ağaçtan taze kırmızı bir elma kopardı.']]
        })
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const g = new Google({ maxexample: '0', exampleSource: 'offline-only' });
    g.setOptions({ maxexample: '0', exampleSource: 'offline-only' });
    assert.equal(countRenderedExamples(await g.findTerm('apple')), 0);

    const Builtin = loadDict('src/dict/builtin_entr_Local.js', 'builtin_entr_Local', api);
    const b = new Builtin({ maxexample: '0' });
    b.setOptions({ maxexample: '0' });
    assert.equal(countRenderedExamples(await b.findTerm('apple')), 0);
});

test('5) offline-only mode never calls api.fetch', async () => {
    let fetchCalls = 0;
    const api = makeApi({
        fetch: async () => {
            fetchCalls++;
            return null;
        },
        getBuiltin: async () => JSON.stringify({
            r: 'ˈæpl',
            d: [{ p: 'isim', t: ['elma'] }],
            e: [['She picked a fresh red apple from the tall tree.', 'Uzun ağaçtan taze kırmızı bir elma kopardı.']]
        })
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const dict = new Google({ maxexample: '2', exampleSource: 'offline-only' });
    dict.setOptions({ maxexample: '2', exampleSource: 'offline-only' });
    const res = await dict.findTerm('apple');
    assert.equal(fetchCalls, 0);
    assert.equal(countRenderedExamples(res), 1);
});

test('6) Duplicate English sentences differing only by case/punctuation are deduplicated', async () => {
    const api = makeApi({
        fetch: async url => {
            if (url.includes('translate.googleapis.com') && url.includes('q=run')) {
                return JSON.stringify([[['koşmak', 'run']], [['verb', ['koşmak']]]]);
            }
            if (url.includes('translate.googleapis.com')) {
                return JSON.stringify([[['Her sabah nehir boyunca koşarım.', 'I run along the river every morning.']]]);
            }
            if (url.includes('api.dictionaryapi.dev')) {
                return JSON.stringify([{
                    word: 'run',
                    meanings: [{
                        partOfSpeech: 'verb',
                        definitions: [{
                            definition: 'move fast',
                            example: 'I run along the river every morning.'
                        }]
                    }]
                }]);
            }
            return null;
        },
        getBuiltin: async () => JSON.stringify({
            r: 'rʌn',
            d: [{ p: 'fiil', t: ['koşmak'] }],
            e: [
                ['i run along the river every morning!', 'Her sabah nehir boyunca koşarım!'],
                ['They always run together in the park before breakfast.', 'Kahvaltıdan önce parkta her zaman birlikte koşarlar.']
            ]
        })
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const dict = new Google({ maxexample: '4', exampleSource: 'auto' });
    const res = await dict.findTerm('run');
    assert.equal(countRenderedExamples(res), 2);
});

test('7) No examples in any source -> English definitions still return cleanly', async () => {
    const api = makeApi({
        fetch: async url => {
            if (url.includes('api.dictionaryapi.dev')) {
                return JSON.stringify([{
                    word: 'apple',
                    meanings: [{
                        partOfSpeech: 'noun',
                        definitions: [{ definition: 'A round fruit with red or green skin.' }]
                    }]
                }]);
            }
            return null;
        }
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const dict = new Google({ maxexample: '4', exampleSource: 'auto' });
    dict.setOptions({ maxexample: '4', exampleSource: 'auto' });
    const res = await dict.findTerm('apple');
    assert.equal(res.length, 1);
    assert.equal(countRenderedExamples(res), 0);
    assert.ok(res[0].definitions[0].includes('round fruit'));
});

test('8) Simplifies long Wiktionary definitions and prefers concise local learner English defs', async () => {
    const api = makeApi({
        fetch: async url => {
            if (url.includes('api.dictionaryapi.dev')) {
                return JSON.stringify([{
                    word: 'abandon',
                    meanings: [{
                        partOfSpeech: 'verb',
                        definitions: [
                            { definition: '(transitive, archaic or literary) To cease to support or look after someone or something completely; to desert or leave behind permanently in distress (especially in times of danger).' },
                            { definition: 'To leave behind or give up completely.' }
                        ]
                    }]
                }]);
            }
            return null;
        }
    });

    const Google = loadDict('src/dict/entr_Google.js', 'entr_Google', api);
    const dict = new Google({ maxexample: '0', exampleSource: 'auto' });
    dict.setOptions({ maxexample: '0', exampleSource: 'auto' });
    const res = await dict.findTerm('abandon');
    assert.equal(res.length, 1);
    assert.ok(res[0].definitions[0].includes('To leave behind or give up completely.'));

    // When concise local Oxford/cikis_v2 English definition exists, prefer it.
    const apiWithLocal = makeApi({
        getBuiltin: async () => JSON.stringify({
            en: [{ p: 'fiil', d: 'Cease to support or look after' }],
            d: [{ p: 'fiil', t: ['terk etmek'] }]
        })
    });
    const GoogleLocal = loadDict('src/dict/entr_Google.js', 'entr_Google', apiWithLocal);
    const dictLocal = new GoogleLocal({ maxexample: '0', exampleSource: 'offline-only' });
    dictLocal.setOptions({ maxexample: '0', exampleSource: 'offline-only' });
    const resLocal = await dictLocal.findTerm('abandon');
    assert.ok(resLocal[0].definitions[0].includes('Cease to support or look after'));
});
