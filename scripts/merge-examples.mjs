import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isQualityPair, scorePair, normKey } from './example-quality.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');
const corporaDir = '/tmp/odh-dict-src/corpora';

const pairs = [
    ['Tatoeba.en-tr.en', 'Tatoeba.en-tr.tr'],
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
        if (!isQualityPair(en, tr)) continue;

        const tokens = en.toLowerCase().match(/[a-z]{2,}/g);
        if (!tokens) continue;

        const uniqueTokens = new Set(tokens);
        for (const token of uniqueTokens) {
            const entry = dict.get(token);
            if (!entry) continue;
            if (!isQualityPair(en, tr, token)) continue;
            const key = normKey(en);
            if (entry.e.some(p => normKey(p[0]) === key)) continue;
            const candidate = [en, tr];
            if (entry.e.length < 3) {
                entry.e.push(candidate);
                corpusAdded++;
                addedLinks++;
            } else {
                const candidateScore = scorePair(en, tr, token);
                let worstIdx = -1;
                let worstScore = candidateScore;
                for (let j = 0; j < entry.e.length; j++) {
                    const s = scorePair(entry.e[j][0], entry.e[j][1], token);
                    if (s < worstScore) {
                        worstScore = s;
                        worstIdx = j;
                    }
                }
                if (worstIdx !== -1) {
                    entry.e[worstIdx] = candidate;
                    corpusAdded++;
                    addedLinks++;
                }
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
