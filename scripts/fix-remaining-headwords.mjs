import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'src', 'bg', 'data', 'entr');

const cikis = JSON.parse(fs.readFileSync(path.join(projectRoot, 'cikis_v2.json'), 'utf8'));
const cikisMeans = new Set();
for (const it of cikis.entries || []) {
    const m = it.translations?.tr?.meaning?.trim();
    if (m) cikisMeans.add(m);
}

const shards = new Map();
const targets = [];

for (const file of fs.readdirSync(outDir).filter(f => f.endsWith('.json')).sort()) {
    const base = JSON.parse(
        execFileSync('git', ['show', `f1e34ba:src/bg/data/entr/${file}`], {
            cwd: projectRoot,
            maxBuffer: 64 * 1024 * 1024
        }).toString('utf8')
    );
    const cur = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8'));
    shards.set(file, cur);
    for (const [w, e] of Object.entries(cur)) {
        if (base[w]) continue;
        const first = e.d?.[0]?.t?.[0];
        if (first && cikisMeans.has(first)) {
            targets.push({ file, word: w, entry: e });
        }
    }
}

console.log(`Found ${targets.length} remaining cikis_v2 headwords with old meaning.`);

async function translateBatchMyMemory(words) {
    const q = words.join('\n');
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en|tr`;
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.responseStatus !== 200) return null;
        const text = data?.responseData?.translatedText || '';
        const lines = text.split(/\n/).map(s => s.trim());
        if (lines.length === words.length) return lines;
        return null;
    } catch {
        return null;
    }
}

const BATCH = 20;
let updated = 0;
let removed = 0;
let stopTranslating = false;

for (let i = 0; i < targets.length; i += BATCH) {
    const batch = targets.slice(i, i + BATCH);
    let trs = null;
    if (!stopTranslating) {
        trs = await translateBatchMyMemory(batch.map(x => x.word));
        if (!trs) {
            // Quota or format mismatch: stop calling API and clean up remaining bad entries.
            stopTranslating = true;
        }
    }

    for (let j = 0; j < batch.length; j++) {
        const item = batch[j];
        const tr = trs ? trs[j] : '';
        if (tr && tr.toLowerCase() !== item.word.toLowerCase() && !tr.includes('MYMEMORY WARNING')) {
            const pos = item.entry.d?.[0]?.p || '';
            item.entry.d = [pos ? { p: pos, t: [tr] } : { t: [tr] }];
            updated++;
        } else {
            // Remove unfixed cikis_v2-only headword so no bad Turkish definition remains.
            delete shards.get(item.file)[item.word];
            removed++;
        }
    }

    if ((i / BATCH + 1) % 50 === 0 || i + BATCH >= targets.length) {
        console.log(`Processed ${Math.min(i + BATCH, targets.length)}/${targets.length} (updated: ${updated}, removed: ${removed})`);
    }
}

for (const [file, data] of shards.entries()) {
    fs.writeFileSync(path.join(outDir, file), JSON.stringify(data), 'utf8');
}
console.log(`Done! Updated ${updated}, removed ${removed} unfixed cikis_v2 headwords.`);
