import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');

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
    'indefinite article': 'tanımlık',
    'definite article': 'tanımlık'
};

function cleanPron(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.split(',')[0].trim().replace(/^\/|\/$/g, '').trim();
}

// 1. Load existing dictionary shards
const shards = new Map();
const existingWords = new Set();
for (const file of fs.readdirSync(outDir).filter(f => f.endsWith('.json')).sort()) {
    const data = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8'));
    shards.set(file, data);
    for (const w of Object.keys(data)) existingWords.add(w);
}

// 2. Collect missing headwords from cikis_v2.json
const cikis = JSON.parse(fs.readFileSync(path.join(projectRoot, 'cikis_v2.json'), 'utf8'));
const missingMap = new Map();

for (const item of cikis.entries || []) {
    const word = typeof item.entry === 'string' ? item.entry.trim().toLowerCase() : '';
    if (!word || existingWords.has(word)) continue;
    if (!missingMap.has(word)) {
        const posRaw = (item.part_of_speech || '').trim().toLowerCase();
        missingMap.set(word, {
            word,
            r: cleanPron(item.pronunciation),
            p: POS_MAP[posRaw] || posRaw || ''
        });
    } else {
        const cur = missingMap.get(word);
        if (!cur.r && item.pronunciation) cur.r = cleanPron(item.pronunciation);
    }
}

const missing = Array.from(missingMap.values());
console.log(`Found ${missing.length} missing cikis_v2 headwords to translate.`);

// 3. Build <= 400 char chunks separated by " ; "
const chunks = [];
let curChunk = [];
let curLen = 0;
for (const item of missing) {
    const addLen = item.word.length + (curChunk.length ? 3 : 0);
    if (curChunk.length >= 15 || (curLen + addLen > 400 && curChunk.length > 0)) {
        chunks.push(curChunk);
        curChunk = [item];
        curLen = item.word.length;
    } else {
        curChunk.push(item);
        curLen += addLen;
    }
}
if (curChunk.length > 0) chunks.push(curChunk);

console.log(`Built ${chunks.length} MyMemory batches.`);

async function translateChunk(items) {
    const q = items.map(x => x.word).join(' ; ');
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en|tr&de=trdicextension@users.noreply.github.com`;
    try {
        const res = await fetch(url);
        if (!res.ok) return { ok: false, quota: res.status === 429 };
        const data = await res.json();
        const text = data?.responseData?.translatedText || '';
        if (text.includes('MYMEMORY WARNING')) return { ok: false, quota: true };
        if (data?.responseStatus !== 200) return { ok: false, quota: false };
        const parts = text.split(/\s*;\s*/).map(s => s.trim());
        if (parts.length !== items.length) return { ok: false, quota: false };
        return { ok: true, parts };
    } catch {
        return { ok: false, quota: false };
    }
}

let added = 0;
let skipped = 0;
let quotaHit = false;
let idx = 0;

async function worker() {
    while (idx < chunks.length && !quotaHit) {
        const myIdx = idx++;
        const chunk = chunks[myIdx];
        const res = await translateChunk(chunk);
        if (res.quota) {
            quotaHit = true;
            console.warn(`Quota hit at batch ${myIdx + 1}/${chunks.length}. Stopping further requests.`);
            break;
        }
        if (res.ok) {
            for (let j = 0; j < chunk.length; j++) {
                const item = chunk[j];
                const tr = res.parts[j];
                if (!tr || tr.toLowerCase() === item.word.toLowerCase()) {
                    skipped++;
                    continue;
                }
                const first = item.word.charAt(0);
                const shardKey = /^[a-z]$/.test(first) ? `${first}.json` : 'other.json';
                const shard = shards.get(shardKey);
                if (shard && !shard[item.word]) {
                    const entry = {};
                    if (item.r) entry.r = item.r;
                    entry.d = [item.p ? { p: item.p, t: [tr] } : { t: [tr] }];
                    shard[item.word] = entry;
                    added++;
                }
            }
        } else {
            skipped += chunk.length;
        }
        await new Promise(r => setTimeout(r, 120));
        if ((myIdx + 1) % 50 === 0 || myIdx + 1 === chunks.length) {
            console.log(`Batch ${myIdx + 1}/${chunks.length} (added: ${added}, skipped: ${skipped})`);
        }
    }
}

await Promise.all(Array.from({ length: 3 }, () => worker()));

for (const [file, data] of shards.entries()) {
    fs.writeFileSync(path.join(outDir, file), JSON.stringify(data), 'utf8');
}

console.log(`Done! Added ${added} headwords (skipped: ${skipped}, quotaHit: ${quotaHit}).`);
