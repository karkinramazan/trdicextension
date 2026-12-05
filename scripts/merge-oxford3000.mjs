import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normKey } from './example-quality.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');
const csvPath = process.argv[2] || '/tmp/oxford3000.csv';

function parseCsvLine(line) {
    const cols = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQuotes) {
            if (ch === '"' && line[i + 1] === '"') {
                cur += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                cur += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            cols.push(cur);
            cur = '';
        } else {
            cur += ch;
        }
    }
    cols.push(cur);
    return cols;
}

async function translateBatch(sentences) {
    if (sentences.length === 0) return [];
    const joined = sentences.join('\n');
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(joined)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const full = Array.isArray(data?.[0]) ? data[0].map(seg => seg?.[0] || '').join('') : '';
    const lines = full.split(/\n/);
    if (lines.length === sentences.length) {
        return lines.map(s => s.trim());
    }
    // Fallback per-sentence if newline count drifted.
    const out = [];
    for (const s of sentences) {
        const singleUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(s)}`;
        const r = await fetch(singleUrl);
        if (!r.ok) {
            out.push('');
            continue;
        }
        const d = await r.json();
        out.push(Array.isArray(d?.[0]) ? d[0].map(seg => seg?.[0] || '').join('').trim() : '');
    }
    return out;
}

const raw = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(Boolean);
const items = [];
const seenWordEx = new Set();

for (let i = 1; i < raw.length; i++) {
    const cols = parseCsvLine(raw[i]);
    if (cols.length < 4) continue;
    const word = (cols[0] || '').trim().toLowerCase();
    const ex = (cols[3] || '').trim();
    if (!word || !ex || ex.toLowerCase() === 'none') continue;
    const key = `${word}::${normKey(ex)}`;
    if (seenWordEx.has(key)) continue;
    seenWordEx.add(key);
    items.push({ word, ex });
}

console.log(`Parsed ${items.length} unique Oxford 3000 word-example pairs.`);

const BATCH_SIZE = 25;
const CONCURRENCY = 4;
const batches = [];
for (let i = 0; i < items.length; i += BATCH_SIZE) {
    batches.push(items.slice(i, i + BATCH_SIZE));
}

let completed = 0;
let idx = 0;
async function worker() {
    while (idx < batches.length) {
        const myIdx = idx++;
        const batch = batches[myIdx];
        try {
            const trs = await translateBatch(batch.map(x => x.ex));
            for (let j = 0; j < batch.length; j++) {
                batch[j].tr = trs[j] || '';
            }
        } catch (err) {
            console.warn(`Batch ${myIdx} failed: ${err.message}`);
        }
        completed++;
        if (completed % 25 === 0 || completed === batches.length) {
            console.log(`Translated ${completed}/${batches.length} batches...`);
        }
    }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

const shardCache = new Map();
function getShard(word) {
    const first = word.charAt(0);
    const key = /^[a-z]$/.test(first) ? first : 'other';
    if (!shardCache.has(key)) {
        const filePath = path.join(outDir, `${key}.json`);
        shardCache.set(key, {
            filePath,
            data: JSON.parse(fs.readFileSync(filePath, 'utf8'))
        });
    }
    return shardCache.get(key).data;
}

let added = 0;
let updatedWords = 0;
for (const item of items) {
    if (!item.tr) continue;
    const shard = getShard(item.word);
    const entry = shard[item.word];
    if (!entry) continue;
    const existing = Array.isArray(entry.e) ? entry.e : [];
    const exKey = normKey(item.ex);
    if (existing.some(p => normKey(p[0]) === exKey)) continue;

    // Prepend Oxford 3000 clean example and keep up to 4 examples per word.
    const next = [[item.ex, item.tr], ...existing].slice(0, 4);
    entry.e = next;
    added++;
    updatedWords++;
}

for (const { filePath, data } of shardCache.values()) {
    fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
}

console.log(`Added ${added} Oxford 3000 EN-TR examples across ${updatedWords} entries.`);
