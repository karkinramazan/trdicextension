import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isQualityPair, scorePair, normKey } from './example-quality.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'src', 'bg', 'data', 'entr');

let totalWords = 0;
let beforeExamples = 0;
let afterExamples = 0;
let wordsWithBefore = 0;
let wordsWithAfter = 0;
let totalBytes = 0;

for (const file of fs.readdirSync(outDir).sort()) {
    if (!file.endsWith('.json')) continue;
    const filePath = path.join(outDir, file);
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const next = {};

    for (const [word, entry] of Object.entries(data)) {
        totalWords++;
        const existing = Array.isArray(entry.e) ? entry.e : [];
        if (existing.length > 0) {
            wordsWithBefore++;
            beforeExamples += existing.length;
        }

        const seen = new Set();
        const cleaned = [];
        for (const pair of existing) {
            if (!Array.isArray(pair) || pair.length < 2) continue;
            const en = String(pair[0] || '').trim();
            const tr = String(pair[1] || '').trim();
            if (!isQualityPair(en, tr, word)) continue;
            const key = normKey(en);
            if (seen.has(key)) continue;
            seen.add(key);
            cleaned.push({ pair: [en, tr], score: scorePair(en, tr, word) });
        }

        cleaned.sort((a, b) => b.score - a.score);
        const top = cleaned.slice(0, 3).map(item => item.pair);

        const compact = {};
        if (entry.r) compact.r = entry.r;
        compact.d = entry.d;
        if (top.length > 0) {
            compact.e = top;
            wordsWithAfter++;
            afterExamples += top.length;
        }
        next[word] = compact;
    }

    const json = JSON.stringify(next);
    fs.writeFileSync(filePath, json, 'utf8');
    totalBytes += Buffer.byteLength(json, 'utf8');
}

console.log(`Scanned ${totalWords} headwords.`);
console.log(`Words with examples: ${wordsWithBefore} -> ${wordsWithAfter}`);
console.log(`Total examples: ${beforeExamples} -> ${afterExamples}`);
console.log(`Total shard size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
