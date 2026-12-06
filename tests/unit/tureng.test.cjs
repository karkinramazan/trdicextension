const assert = require('node:assert/strict');
const test = require('node:test');
const { loadClassic } = require('../helpers/load-classic.cjs');

function makeDOMParser(rowsSpec) {
    return class {
        parseFromString(html) {
            if (html === '<broken') throw new Error('bad html');
            if (!html.includes('ResultsTable')) {
                return { querySelectorAll: () => [] };
            }
            const rows = rowsSpec.map(cols => ({
                querySelectorAll: (sel) => {
                    if (sel === 'td') {
                        return cols.map(c => ({
                            textContent: c.text,
                            querySelector: (s) => (s === 'a' && c.link ? { textContent: c.link } : (s === 'i' && c.pos ? { textContent: c.pos } : null))
                        }));
                    }
                    return [];
                }
            }));
            return { querySelectorAll: () => rows };
        }
    };
}

test('parseTureng extracts definitions and skips empty/duplicate rows', () => {
    const DOMParser = makeDOMParser([
        [{ text: '1' }, { text: 'Common' }, { text: 'run', link: 'run', pos: 'v.' }, { text: 'koşmak', link: 'koşmak' }],
        [{ text: '2' }, { text: 'Common' }, { text: 'run', link: 'run', pos: 'v.' }, { text: 'koşmak', link: 'koşmak' }],
        [{ text: '3' }, { text: 'Idiom' }, { text: 'run', link: 'run' }, { text: 'işletmek', link: 'işletmek' }]
    ]);
    const Tureng = loadClassic('src/dict/entr_Tureng.js', 'entr_Tureng', {
        api: { locale: async () => 'tr-TR', deinflect: async () => [], fetch: async () => null },
        DOMParser
    });
    const dict = new Tureng({});
    const res = dict.parseTureng('<table id="englishResultsTable"></table>', 'run');
    assert.equal(res.length, 1);
    assert.equal(res[0].definitions.length, 2);
    assert.ok(res[0].definitions[0].includes('koşmak'));
    assert.ok(res[0].definitions[1].includes('işletmek'));
});

test('entr_Tureng handles broken HTML and trips circuit breaker after 3 failures', async () => {
    let fetchCount = 0;
    const DOMParser = makeDOMParser([]);
    const Tureng = loadClassic('src/dict/entr_Tureng.js', 'entr_Tureng', {
        api: {
            locale: async () => 'en-US',
            deinflect: async () => [],
            fetch: async () => {
                fetchCount++;
                return null;
            }
        },
        DOMParser
    });
    const dict = new Tureng({});
    assert.equal(dict.parseTureng('<broken', 'run').length, 0);
    assert.equal((await dict.findTerm('alpha')).length, 0);
    assert.equal((await dict.findTerm('beta')).length, 0);
    assert.equal((await dict.findTerm('gamma')).length, 0);
    const countAfter3 = fetchCount;
    assert.equal(countAfter3, 6); // 3 lookups * 2 attempts each
    // 4th lookup should short-circuit without calling api.fetch
    assert.equal((await dict.findTerm('delta')).length, 0);
    assert.equal(fetchCount, countAfter3);
});
