import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normKey } from './example-quality.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');

const POS_TR = {
    noun: 'isim',
    verb: 'fiil',
    adjective: 'sıfat',
    adverb: 'zarf',
    pronoun: 'zamir',
    preposition: 'edat',
    conjunction: 'bağlaç',
    interjection: 'ünlem',
    abbreviation: 'kısaltma',
    exclamation: 'ünlem',
    article: 'tanımlık',
    auxiliary: 'yardımcı fiil'
};

function cleanSentence(s) {
    if (!s || typeof s !== 'string') return '';
    return s
        .replace(/^[‘'"]+|[’'"]+$/g, '')
        .replace(/\s*\(=[^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

async function fetchJsonWithRetry(url, retries = 3) {
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await fetch(url);
            if (res.status === 429 || res.status >= 500) {
                await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
                continue;
            }
            if (!res.ok) return null;
            return await res.json();
        } catch {
            if (attempt === retries) return null;
            await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
        }
    }
    return null;
}

async function translateWordDict(word) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&dt=bd&q=${encodeURIComponent(word)}`;
    const data = await fetchJsonWithRetry(url);
    if (!data) return null;

    const defs = [];
    if (Array.isArray(data[1])) {
        for (const group of data[1]) {
            if (!Array.isArray(group) || !Array.isArray(group[1])) continue;
            const posRaw = typeof group[0] === 'string' ? group[0].toLowerCase() : '';
            const p = POS_TR[posRaw] || posRaw;
            const terms = group[1].filter(t => typeof t === 'string' && t.trim()).slice(0, 6);
            if (terms.length > 0) {
                defs.push(p ? { p, t: terms } : { t: terms });
            }
        }
    }

    if (defs.length === 0 && Array.isArray(data[0])) {
        const trans = data[0].map(seg => seg?.[0] || '').join('').trim();
        if (trans && trans.toLowerCase() !== word.toLowerCase()) {
            defs.push({ t: [trans] });
        }
    }
    return defs.length > 0 ? defs : null;
}

async function translateSentenceBatch(sentences) {
    if (sentences.length === 0) return [];
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(sentences.join('\n'))}`;
    const data = await fetchJsonWithRetry(url);
    const full = Array.isArray(data?.[0]) ? data[0].map(seg => seg?.[0] || '').join('') : '';
    const lines = full.split(/\n/).map(s => s.trim());
    if (lines.length === sentences.length && lines.every(Boolean)) {
        return lines;
    }
    // Fallback per sentence when batch line count drifts
    const out = [];
    for (const s of sentences) {
        const singleUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(s)}`;
        const d = await fetchJsonWithRetry(singleUrl);
        out.push(Array.isArray(d?.[0]) ? d[0].map(seg => seg?.[0] || '').join('').trim() : '');
    }
    return out;
}

// 1. Load pre-merge (f1e34ba) word & example keys so we only touch newly added cikis_v2 items.
const baseWords = new Set();
const baseExampleKeys = new Set();
const shardFiles = fs.readdirSync(outDir).filter(f => f.endsWith('.json')).sort();

for (const file of shardFiles) {
    const rawBase = execFileSync('git', ['show', `f1e34ba:src/bg/data/entr/${file}`], {
        cwd: projectRoot,
        maxBuffer: 64 * 1024 * 1024
    }).toString('utf8');
    const baseData = JSON.parse(rawBase);
    for (const [w, e] of Object.entries(baseData)) {
        baseWords.add(w);
        if (Array.isArray(e.e)) {
            for (const p of e.e) {
                if (p?.[0]) baseExampleKeys.add(`${w}::${normKey(p[0])}`);
            }
        }
    }
}

// Load Oxford 3000 keys (already translated via Google Translate)
const oxfordKeys = new Set();
const oxfordCsv = '/tmp/oxford3000.csv';
if (fs.existsSync(oxfordCsv)) {
    const lines = fs.readFileSync(oxfordCsv, 'utf8').split(/\r?\n/).filter(Boolean);
    for (let i = 1; i < lines.length; i++) {
        const m = lines[i].match(/^([^,]+),/);
        if (m) oxfordKeys.add(m[1].trim().toLowerCase());
    }
}

// Also build set of cikis_v2 Turkish sentences so we catch exact cikis_v2 pairs even if word was in Oxford 3000
const cikisRaw = JSON.parse(fs.readFileSync(path.join(projectRoot, 'cikis_v2.json'), 'utf8'));
const cikisTrSentences = new Set();
for (const item of cikisRaw.entries || []) {
    const trS = cleanSentence(item.translations?.tr?.sentence || '');
    if (trS) cikisTrSentences.add(trS);
}

// 2. Scan current shards
const shards = new Map();
const wordsToFix = [];
const sentencesToFix = new Map(); // en -> new tr

for (const file of shardFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8'));
    shards.set(file, data);
    for (const [word, entry] of Object.entries(data)) {
        if (!baseWords.has(word)) {
            wordsToFix.push({ file, word, entry });
        }
        if (Array.isArray(entry.e)) {
            for (const pair of entry.e) {
                if (!Array.isArray(pair) || !pair[0] || !pair[1]) continue;
                if (cikisTrSentences.has(pair[1]) && !baseExampleKeys.has(`${word}::${normKey(pair[0])}`)) {
                    sentencesToFix.set(pair[0], '');
                }
            }
        }
    }
}

const uniqueSents = Array.from(sentencesToFix.keys());
console.log(`Found ${wordsToFix.length} new cikis_v2 headwords and ${uniqueSents.length} cikis_v2 sentences to re-translate.`);

// 3. Re-translate sentences in batches of 30
const BATCH_SIZE = 30;
const sentBatches = [];
for (let i = 0; i < uniqueSents.length; i += BATCH_SIZE) {
    sentBatches.push(uniqueSents.slice(i, i + BATCH_SIZE));
}

let sDone = 0;
let sIdx = 0;
async function sentWorker() {
    while (sIdx < sentBatches.length) {
        const idx = sIdx++;
        const batch = sentBatches[idx];
        const trs = await translateSentenceBatch(batch);
        for (let j = 0; j < batch.length; j++) {
            if (trs[j]) sentencesToFix.set(batch[j], trs[j]);
        }
        sDone++;
        if (sDone % 100 === 0 || sDone === sentBatches.length) {
            console.log(`Sentences: ${sDone}/${sentBatches.length} batches translated...`);
        }
    }
}
await Promise.all(Array.from({ length: 10 }, () => sentWorker()));

// 4. Re-translate new headwords via dt=bd dictionary lookup
let wDone = 0;
let wIdx = 0;
let wUpdated = 0;
async function wordWorker() {
    while (wIdx < wordsToFix.length) {
        const item = wordsToFix[wIdx++];
        const defs = await translateWordDict(item.word);
        if (defs) {
            item.entry.d = defs;
            wUpdated++;
        }
        wDone++;
        if (wDone % 500 === 0 || wDone === wordsToFix.length) {
            console.log(`Headwords: ${wDone}/${wordsToFix.length} checked (${wUpdated} updated)...`);
        }
    }
}
await Promise.all(Array.from({ length: 12 }, () => wordWorker()));

// 5. Apply updated sentence translations and write shards
let sUpdated = 0;
for (const [file, data] of shards.entries()) {
    for (const entry of Object.values(data)) {
        if (!Array.isArray(entry.e)) continue;
        for (const pair of entry.e) {
            if (sentencesToFix.has(pair[0])) {
                const fresh = sentencesToFix.get(pair[0]);
                if (fresh) {
                    pair[1] = fresh;
                    sUpdated++;
                }
            }
        }
    }
    fs.writeFileSync(path.join(outDir, file), JSON.stringify(data), 'utf8');
}

console.log(`Done! Updated ${wUpdated}/${wordsToFix.length} headword meanings and ${sUpdated}/${uniqueSents.length} example translations.`);
