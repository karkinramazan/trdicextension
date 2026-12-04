import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');
const fkPath = '/tmp/odh-dict-src/firatkaya/dictionary.json';

if (!fs.existsSync(fkPath)) {
    console.error(`Missing ${fkPath}`);
    process.exit(1);
}

const posMap = {
    'n.': 'isim',
    'v.': 'fiil',
    'adj.': 'sıfat',
    'adv.': 'zarf',
    'prep.': 'edat',
    'conj.': 'bağlaç',
    'pron.': 'zamir',
    'interj.': 'ünlem',
    'phr.': 'deyim',
    'expr.': 'ifade',
    'idiom': 'deyim'
};

// Load existing shards (with FreeDict IPA & Tatoeba examples)
const dict = new Map();
for (const file of fs.readdirSync(outDir)) {
    if (!file.endsWith('.json')) continue;
    const data = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8'));
    for (const [word, entry] of Object.entries(data)) {
        dict.set(word, entry);
    }
}
const initialWords = dict.size;
console.log(`Loaded ${initialWords} existing headwords from ${outDir}.`);

const rl = readline.createInterface({
    input: fs.createReadStream(fkPath, { encoding: 'utf8' }),
    crlfDelay: Infinity
});

let rows = 0;
let addedWords = 0;
let addedTranslations = 0;

for await (const rawLine of rl) {
    let line = rawLine.trim();
    if (!line || line === '[' || line === ']') continue;
    if (line.startsWith('[')) line = line.slice(1).trim();
    if (line.endsWith(',')) line = line.slice(0, -1).trim();
    if (line.endsWith(']')) line = line.slice(0, -1).trim();
    if (!line.startsWith('{')) continue;

    let item;
    try {
        item = JSON.parse(line);
    } catch {
        continue;
    }

    rows++;
    const word = (item.word || '').trim().toLowerCase();
    const tr = (item.tr || '').trim();
    if (!word || !tr || word.length > 40) continue;

    const rawType = (item.type || '').trim().toLowerCase();
    const pos = posMap[rawType] || rawType.replace(/\.$/, '');

    let entry = dict.get(word);
    if (!entry) {
        entry = { d: [] };
        dict.set(word, entry);
        addedWords++;
    }

    if (!Array.isArray(entry.d)) entry.d = [];
    let group = entry.d.find(g => g.p === pos);
    if (!group) {
        if (entry.d.length >= 6) continue;
        group = { p: pos, t: [] };
        entry.d.push(group);
    }

    if (!group.t.includes(tr) && group.t.length < 6) {
        group.t.push(tr);
        addedTranslations++;
    }
}

console.log(`Processed ${rows} rows: +${addedWords} new headwords, +${addedTranslations} translations (total ${dict.size} headwords).`);

const shards = new Map();
for (const [word, entry] of dict.entries()) {
    const first = word.charAt(0);
    const shardKey = /^[a-z]$/.test(first) ? first : 'other';
    if (!shards.has(shardKey)) shards.set(shardKey, {});
    shards.get(shardKey)[word] = entry;
}

let totalBytes = 0;
for (const [key, data] of shards.entries()) {
    const json = JSON.stringify(data);
    fs.writeFileSync(path.join(outDir, `${key}.json`), json, 'utf8');
    totalBytes += Buffer.byteLength(json, 'utf8');
}

console.log(`Updated ${shards.size} shards in ${outDir} (${(totalBytes / (1024 * 1024)).toFixed(2)} MB total).`);
