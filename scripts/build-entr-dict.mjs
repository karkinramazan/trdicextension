import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const srcDir = '/tmp/odh-dict-src';
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');

const teiPath = path.join(srcDir, 'eng-tur.tei');
const enSentPath = path.join(srcDir, 'Tatoeba.en-tr.en');
const trSentPath = path.join(srcDir, 'Tatoeba.en-tr.tr');

if (!fs.existsSync(teiPath)) {
    console.error(`Missing ${teiPath}. Download FreeDict eng-tur.tei first.`);
    process.exit(1);
}

const posMap = {
    n: 'isim',
    v: 'fiil',
    adj: 'sıfat',
    adv: 'zarf',
    prep: 'edat',
    conj: 'bağlaç',
    pron: 'zamir',
    interj: 'ünlem',
    num: 'sayı',
    art: 'tanımlık'
};

function decodeEntities(str) {
    return str
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripTags(str) {
    return decodeEntities(str.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

const dict = new Map();

console.log('Parsing FreeDict eng-tur.tei...');
const tei = fs.readFileSync(teiPath, 'utf8');
const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
let match;
let teiCount = 0;

while ((match = entryRegex.exec(tei)) !== null) {
    const block = match[1];
    const orthMatch = /<orth[^>]*>([\s\S]*?)<\/orth>/.exec(block);
    if (!orthMatch) continue;
    const headword = stripTags(orthMatch[1]).toLowerCase();
    if (!headword) continue;

    const pronMatch = /<pron[^>]*>([\s\S]*?)<\/pron>/.exec(block);
    const reading = pronMatch ? stripTags(pronMatch[1]) : '';

    const posMatch = /<pos[^>]*>([\s\S]*?)<\/pos>/.exec(block);
    const rawPos = posMatch ? stripTags(posMatch[1]).toLowerCase() : '';
    const pos = posMap[rawPos] || rawPos;

    const translations = [];
    const quoteRegex = /<quote[^>]*>([\s\S]*?)<\/quote>/g;
    let qm;
    while ((qm = quoteRegex.exec(block)) !== null) {
        const t = stripTags(qm[1]);
        if (t && !translations.includes(t)) translations.push(t);
    }

    if (translations.length === 0) continue;

    let entry = dict.get(headword);
    if (!entry) {
        entry = { r: reading, d: [], e: [] };
        dict.set(headword, entry);
        teiCount++;
    } else if (!entry.r && reading) {
        entry.r = reading;
    }

    const existingGroup = entry.d.find(g => g.p === pos);
    if (existingGroup) {
        for (const t of translations) {
            if (!existingGroup.t.includes(t) && existingGroup.t.length < 8) {
                existingGroup.t.push(t);
            }
        }
    } else {
        entry.d.push({ p: pos, t: translations.slice(0, 8) });
    }
}

console.log(`Loaded ${teiCount} headwords from FreeDict.`);

if (fs.existsSync(enSentPath) && fs.existsSync(trSentPath)) {
    console.log('Indexing OPUS Tatoeba English-Turkish example sentences...');
    const enLines = fs.readFileSync(enSentPath, 'utf8').split(/\r?\n/);
    const trLines = fs.readFileSync(trSentPath, 'utf8').split(/\r?\n/);
    const count = Math.min(enLines.length, trLines.length);
    let linkedCount = 0;

    for (let i = 0; i < count; i++) {
        const en = enLines[i].trim();
        const tr = trLines[i].trim();
        if (!en || !tr || en.length < 15 || en.length > 95) continue;

        const tokens = en.toLowerCase().match(/[a-z]{2,}/g);
        if (!tokens) continue;

        const uniqueTokens = new Set(tokens);
        for (const token of uniqueTokens) {
            const entry = dict.get(token);
            if (!entry || entry.e.length >= 3) continue;
            if (!entry.e.some(pair => pair[0] === en)) {
                entry.e.push([en, tr]);
                linkedCount++;
            }
        }
    }
    console.log(`Attached ${linkedCount} example sentence links from ${count} sentence pairs.`);
} else {
    console.warn('Optional Tatoeba sentence files not found; skipping examples.');
}

fs.mkdirSync(outDir, { recursive: true });
const shards = new Map();
for (const [word, entry] of dict.entries()) {
    const first = word.charAt(0);
    const shardKey = /^[a-z]$/.test(first) ? first : 'other';
    if (!shards.has(shardKey)) shards.set(shardKey, {});
    const compact = {};
    if (entry.r) compact.r = entry.r;
    compact.d = entry.d;
    if (entry.e.length > 0) compact.e = entry.e;
    shards.get(shardKey)[word] = compact;
}

let totalBytes = 0;
for (const [key, data] of shards.entries()) {
    const outPath = path.join(outDir, `${key}.json`);
    const json = JSON.stringify(data);
    fs.writeFileSync(outPath, json, 'utf8');
    totalBytes += Buffer.byteLength(json, 'utf8');
}

console.log(`Wrote ${shards.size} shards to ${outDir} (${(totalBytes / (1024 * 1024)).toFixed(2)} MB total).`);
