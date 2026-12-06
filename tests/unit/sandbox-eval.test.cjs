const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const dictDir = path.resolve(__dirname, '../../src/dict');

test('every dictionary script evaluates as a single class expression in sandbox.js', () => {
    const files = fs.readdirSync(dictDir).filter(f => f.endsWith('.js')).sort();
    assert.ok(files.length > 0);
    for (const file of files) {
        const scriptText = fs.readFileSync(path.join(dictDir, file), 'utf8');
        const cls = eval(`(${scriptText})`);
        assert.equal(typeof cls, 'function', `${file} must evaluate to a constructor`);
        assert.equal(cls.name, file.replace(/\.js$/, ''), `${file} class name must match filename`);
    }
});
