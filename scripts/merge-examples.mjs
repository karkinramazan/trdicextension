import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');
const corporaDir = '/tmp/odh-dict-src/corpora';

const pairs = [
    ['TED2020.en-tr.en', 'TED2020.en-tr.tr'],
    ['GlobalVoices.en-tr.en', 'GlobalVoices.en-tr.tr'],
    ['QED.en-tr.en', 'QED.en-tr.tr']
];

const dict = new Map();
let beforeExamples = 0;
let wordsWithExamplesBefore = 0;

for (const file of fs.readdirSync(outDir)) {
    if (!file.endsWith('.json')) continue;
    const data = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8'));
    for (const [word, entry] of Object.entries(data)) {
        if (!Array.isArray(entry.e)) entry.e = [];
        if (entry.e.length > 0) {
            wordsWithExamplesBefore++;
            beforeExamples += entry.e.length;
        }
        dict.set(word, entry);
    }
}

console.log(`Loaded ${dict.size} headwords (${wordsWithExamplesBefore} with examples, ${beforeExamples} total examples).`);

let addedLinks = 0;
for (const [enName, trName] of pairs) {
    const enPath = path.join(corporaDir, enName);
    const trPath = path.join(corporaDir, trName);
    if (!fs.existsSync(enPath) || !fs.existsSync(trPath)) {
        console.warn(`Skipping missing corpus pair: ${enName} / ${trName}`);
        continue;
    }

    const enLines = fs.readFileSync(enPath, 'utf8').split(/\r?\n/);
    const trLines = fs.readFileSync(trPath, 'utf8').split(/\r?\n/);
    const count = Math.min(enLines.length, trLines.length);
    let corpusAdded = 0;

    for (let i = 0; i < count; i++) {
        const en = enLines[i].trim();
        const tr = trLines[i].trim();
        if (en.length < 18 || en.length > 95) continue;
        if (tr.length < 10 || tr.length > 130) continue;
        if (!/^[A-Z].*[.!?]$/.test(en)) continue;
        if (en.includes('http') || en.includes('www.') || tr.includes('http')) continue;

        const tokens = en.toLowerCase().match(/[a-z]{2,}/g);
        if (!tokens) continue;

        const uniqueTokens = new Set(tokens);
        for (const token of uniqueTokens) {
            const entry = dict.get(token);
            if (!entry || entry.e.length >= 3) continue;
            if (!entry.e.some(p => p[0] === en)) {
                entry.e.push([en, tr]);
                corpusAdded++;
                addedLinks++;
            }
        }
    }
    console.log(`${enName}: +${corpusAdded} example links from ${count} sentence pairs.`);
}

const shards = new Map();
let wordsWithExamplesAfter = 0;
let afterExamples = 0;

for (const [word, entry] of dict.entries()) {
    const first = word.charAt(0);
    const shardKey = /^[a-z]$/.test(first) ? first : 'other';
    if (!shards.has(shardKey)) shards.set(shardKey, {});

    const compact = {};
    if (entry.r) compact.r = entry.r;
    compact.d = entry.d;
    if (entry.e.length > 0) {
        compact.e = entry.e;
        wordsWithExamplesAfter++;
        afterExamples += entry.e.length;
    }
    shards.get(shardKey)[word] = compact;
}

let totalBytes = 0;
for (const [key, data] of shards.entries()) {
    const json = JSON.stringify(data);
    fs.writeFileSync(path.join(outDir, `${key}.json`), json, 'utf8');
    totalBytes += Buffer.byteLength(json, 'utf8');
}

console.log(`Added +${addedLinks} example links. Words with examples: ${wordsWithExamplesBefore} -> ${wordsWithExamplesAfter} (${afterExamples} total examples).`);
console.log(`Updated ${shards.size} shards in ${outDir} (${(totalBytes / (1024 * 1024)).toFixed(2)} MB total).`);
