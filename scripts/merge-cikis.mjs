import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isQualityPair, scorePair, normKey } from './example-quality.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');
const inputPath = process.argv[2] || path.join(projectRoot, 'cikis_v2.json');

const POS_MAP = {
    noun: 'isim',
    verb: 'fiil',
    adjective: 'sıfat',
    adverb: 'zarf',
    pronoun: 'zamir',
    preposition: 'edat',
    conjunction: 'bağlaç',
    interjection: 'ünlem',
    idiom: 'deyim',
    'phrasal verb': 'fiil',
    'indefinite article': 'belirsiz tanımlık',
    'definite article': 'belirli tanımlık'
};

function cleanPron(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const first = raw.split(',')[0].trim();
    return first.replace(/^\/|\/$/g, '').trim();
}

function cleanSentence(s) {
    if (!s || typeof s !== 'string') return '';
    return s
        .replace(/^[‘'"]+|[’'"]+$/g, '')
        .replace(/\s*\(=[^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

console.log(`Loading ${inputPath}...`);
const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const entries = Array.isArray(raw.entries) ? raw.entries : [];
console.log(`Loaded ${entries.length} entries from cikis_v2.json.`);

// Load existing shards
const dict = new Map();
for (const file of fs.readdirSync(outDir)) {
    if (!file.endsWith('.json')) continue;
    const data = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8'));
    for (const [word, entry] of Object.entries(data)) {
        dict.set(word, entry);
    }
}
const wordsBefore = dict.size;

// Group cikis_v2 entries by headword
const grouped = new Map();
for (const item of entries) {
    const word = typeof item.entry === 'string' ? item.entry.trim().toLowerCase() : '';
    if (!word) continue;
    if (!grouped.has(word)) grouped.set(word, []);
    grouped.get(word).push(item);
}

let newWords = 0;
let addedPron = 0;
let addedExamples = 0;
let wordsWithNewExamples = 0;

for (const [word, items] of grouped.entries()) {
    let target = dict.get(word);
    const isNew = !target;

    if (isNew) {
        // Build definitions from translations.tr.meaning grouped by POS
        const posBuckets = new Map();
        let ipa = '';
        for (const item of items) {
            if (!ipa && item.pronunciation) ipa = cleanPron(item.pronunciation);
            const trMean = item.translations?.tr?.meaning?.trim();
            if (!trMean) continue;
            const posRaw = (item.part_of_speech || '').trim().toLowerCase();
            const pos = POS_MAP[posRaw] || posRaw || '';
            if (!posBuckets.has(pos)) posBuckets.set(pos, []);
            const list = posBuckets.get(pos);
            if (!list.includes(trMean) && list.length < 3) {
                list.push(trMean);
            }
        }
        const defs = [];
        for (const [p, t] of posBuckets.entries()) {
            defs.push(p ? { p, t } : { t });
        }
        if (defs.length === 0) continue;
        target = {};
        if (ipa) target.r = ipa;
        target.d = defs.slice(0, 4);
        dict.set(word, target);
        newWords++;
    } else if (!target.r) {
        const firstIpa = items.map(x => cleanPron(x.pronunciation)).find(Boolean);
        if (firstIpa) {
            target.r = firstIpa;
            addedPron++;
        }
    }

    const existing = Array.isArray(target.e) ? target.e : [];
    const seen = new Set(existing.map(p => normKey(p[0])));
    const candidates = [];

    for (const item of items) {
        const en = cleanSentence(item.example?.sentence || '');
        const tr = cleanSentence(item.translations?.tr?.sentence || '');
        if (!isQualityPair(en, tr, word)) continue;
        const key = normKey(en);
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({ pair: [en, tr], score: scorePair(en, tr, word) });
    }

    if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        // Keep existing Oxford 3000 / clean examples and top up to 4 examples per word
        const merged = [...existing];
        let addedForWord = 0;
        for (const c of candidates) {
            if (merged.length >= 4) break;
            merged.push(c.pair);
            addedExamples++;
            addedForWord++;
        }
        if (addedForWord > 0) {
            target.e = merged;
            wordsWithNewExamples++;
        }
    }
}

// Write shards back
const shards = new Map();
let totalExamples = 0;
let wordsWithExamples = 0;

for (const [word, entry] of dict.entries()) {
    const first = word.charAt(0);
    const shardKey = /^[a-z]$/.test(first) ? first : 'other';
    if (!shards.has(shardKey)) shards.set(shardKey, {});
    const compact = {};
    if (entry.r) compact.r = entry.r;
    compact.d = entry.d;
    if (Array.isArray(entry.e) && entry.e.length > 0) {
        compact.e = entry.e;
        wordsWithExamples++;
        totalExamples += entry.e.length;
    }
    shards.get(shardKey)[word] = compact;
}

let totalBytes = 0;
for (const [key, data] of shards.entries()) {
    const json = JSON.stringify(data);
    fs.writeFileSync(path.join(outDir, `${key}.json`), json, 'utf8');
    totalBytes += Buffer.byteLength(json, 'utf8');
}

console.log(`Words: ${wordsBefore} -> ${dict.size} (+${newWords} new headwords, +${addedPron} IPA).`);
console.log(`Added +${addedExamples} examples across ${wordsWithNewExamples} words.`);
console.log(`Total words with examples: ${wordsWithExamples} (${totalExamples} total examples).`);
console.log(`Total shard size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB.`);
