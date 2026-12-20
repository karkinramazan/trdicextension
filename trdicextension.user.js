// ==UserScript==
// @name         TR-EN Sözlük (Yerleşik + Çevrimiçi)
// @namespace    https://github.com/ramazankarkin/trdicextension
// @version      1.0.1
// @description  Yerleşik 208K+ EN-TR sözlük (IndexedDB önbellekli), çekim çözümleme ve Google/DictionaryAPI yedekli seç-çevir penceresi.
// @author       ramazankarkin
// @match        *://*/*
// @run-at       document-end
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      raw.githubusercontent.com
// @connect      127.0.0.1
// @connect      localhost
// @connect      translate.googleapis.com
// @connect      api.dictionaryapi.dev
// @connect      tatoeba.org
// ==/UserScript==

(function () {
    'use strict';

    if (window.top !== window.self) return;

    const GITHUB_DATA_BASE = 'https://raw.githubusercontent.com/ramazankarkin/trdicextension/main/src/bg/data';
    const LOCAL_DATA_BASE = 'http://127.0.0.1:8765';
    const DB_NAME = 'trdic_tm_cache_v1';
    const STORE_NAME = 'shards';
    const MAX_EXAMPLES = 4;

    const state = {
        enabled: GM_getValue('enabled', true),
        mode: GM_getValue('mode', 'hybrid'), // 'hybrid' | 'offline-only'
        source: GM_getValue('source', 'github'), // 'github' | 'local'
        memCache: new Map(),
        inflight: new Map(),
        dbPromise: null,
        host: null,
        shadow: null,
        lastWord: '',
        lastOfflineError: ''
    };

    function getDataBase() {
        return state.source === 'local' ? LOCAL_DATA_BASE : GITHUB_DATA_BASE;
    }

    // --- IndexedDB Cache ---
    function openDb() {
        if (state.dbPromise) return state.dbPromise;
        state.dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        return state.dbPromise;
    }

    async function dbGet(key) {
        try {
            const db = await openDb();
            return await new Promise((resolve) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).get(key);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
        } catch {
            return null;
        }
    }

    async function dbSet(key, value) {
        try {
            const db = await openDb();
            await new Promise((resolve) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(value, key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
        } catch {
            // ignore storage quota errors
        }
    }

    async function dbClear() {
        try {
            const db = await openDb();
            await new Promise((resolve) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).clear();
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
        } catch {
            // ignore
        }
        state.memCache.clear();
    }

    // --- Network via GM_xmlhttpRequest ---
    function gmFetchText(url, timeout = 8000) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                timeout,
                onload: (res) => {
                    if (res.status >= 200 && res.status < 300) {
                        resolve(res.responseText);
                    } else {
                        reject(new Error(`HTTP ${res.status}`));
                    }
                },
                onerror: () => reject(new Error('Network error')),
                ontimeout: () => reject(new Error('Timeout'))
            });
        });
    }

    async function loadCachedJson(cacheKey, url) {
        if (state.memCache.has(cacheKey)) return state.memCache.get(cacheKey);
        if (state.inflight.has(cacheKey)) return state.inflight.get(cacheKey);

        const job = (async () => {
            const cached = await dbGet(cacheKey);
            if (cached) {
                state.memCache.set(cacheKey, cached);
                return cached;
            }
            const raw = await gmFetchText(url, 45000);
            const parsed = JSON.parse(raw);
            state.memCache.set(cacheKey, parsed);
            dbSet(cacheKey, parsed);
            return parsed;
        })().finally(() => {
            state.inflight.delete(cacheKey);
        });

        state.inflight.set(cacheKey, job);
        return job;
    }

    async function getWordforms() {
        try {
            return await loadCachedJson(`wordforms:${state.source}`, `${getDataBase()}/wordforms.json`);
        } catch {
            return null;
        }
    }

    async function deinflect(word) {
        const wf = await getWordforms();
        if (!wf || !word) return [];
        const lower = word.toLowerCase();
        const res = wf[word] || wf[lower];
        return Array.isArray(res) ? res : [];
    }

    async function getBuiltinEntry(word) {
        if (!word) return null;
        const first = word.trim().toLowerCase().charAt(0);
        const shardKey = /^[a-z]$/.test(first) ? first : 'other';
        try {
            const shard = await loadCachedJson(`entr:${state.source}:${shardKey}`, `${getDataBase()}/entr/${shardKey}.json`);
            state.lastOfflineError = '';
            if (!shard) return null;
            return Object.prototype.hasOwnProperty.call(shard, word) ? shard[word] : null;
        } catch (err) {
            state.lastOfflineError = err && err.message ? err.message : 'Bilinmeyen hata';
            return null;
        }
    }

    async function lookupBuiltin(word) {
        const cleaned = (word || '').trim().replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
        if (!cleaned) return null;

        const candidates = [cleaned, cleaned.toLowerCase()];
        const stems = await deinflect(cleaned);
        for (const stem of stems) {
            if (stem && !candidates.includes(stem)) candidates.push(stem);
        }

        for (const cand of candidates) {
            const entry = await getBuiltinEntry(cand);
            if (entry) return { word: cand, entry };
        }
        return null;
    }

    // --- Online APIs (Hybrid Mode) ---
    async function fetchGoogleTranslate(word, sl = 'en', tl = 'tr') {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&dt=bd&dt=ex&q=${encodeURIComponent(word)}`;
        try {
            const raw = await gmFetchText(url, 3500);
            const data = JSON.parse(raw);
            if (!Array.isArray(data)) return null;
            const translation = Array.isArray(data[0])
                ? data[0].map((item) => (item && item[0]) ? item[0] : '').join('').trim()
                : '';
            const dict = [];
            if (Array.isArray(data[1])) {
                for (const entry of data[1]) {
                    if (!Array.isArray(entry)) continue;
                    const pos = entry[0] || '';
                    const terms = Array.isArray(entry[1]) ? entry[1].filter(Boolean) : [];
                    if (terms.length > 0) dict.push({ pos, terms });
                }
            }
            if (!translation && dict.length === 0) return null;
            return { translation, dict };
        } catch {
            return null;
        }
    }

    async function fetchDictionaryApi(word) {
        if (/\s/.test(word.trim())) return null;
        const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.trim())}`;
        try {
            const raw = await gmFetchText(url, 3000);
            const data = JSON.parse(raw);
            if (!Array.isArray(data) || data.length === 0) return null;
            const entry = data[0];
            let reading = entry.phonetic || '';
            if (!reading && Array.isArray(entry.phonetics)) {
                const found = entry.phonetics.find((p) => p && p.text);
                if (found) reading = found.text;
            }
            let primaryDef = null;
            if (Array.isArray(entry.meanings)) {
                for (const m of entry.meanings) {
                    if (Array.isArray(m.definitions) && m.definitions.length > 0 && m.definitions[0].definition) {
                        primaryDef = { pos: m.partOfSpeech || '', def: m.definitions[0].definition };
                        break;
                    }
                }
            }
            return { word: entry.word || word, reading, primaryDef };
        } catch {
            return null;
        }
    }

    // --- Formatting & Highlighting ---
    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function highlightWord(text, word) {
        const safe = escapeHtml(text);
        if (!safe || !word) return safe;
        const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return safe.replace(new RegExp(`\\b(${escaped})\\b`, 'gi'), '<b>$1</b>');
    }

    function highlightTurkish(text, trTerms) {
        const safe = escapeHtml(text);
        if (!safe || !Array.isArray(trTerms) || trTerms.length === 0) return safe;
        const stems = [];
        const stopWords = new Set(['bir', 'veya', 'olan', 'etmek', 'olmak', 'yapmak', 'için', 'gibi', 'kadar']);
        for (const phrase of trTerms) {
            for (const raw of String(phrase).toLowerCase().split(/[\s,;/()]+/)) {
                const w = raw.replace(/[^a-zçğıöşü]/g, '');
                if (w.length < 3 || stopWords.has(w)) continue;
                let stem = w.replace(/(mak|mek)$/, '');
                if (stem.length < 3) stem = w;
                if (stem.length > 5) stem = stem.slice(0, Math.max(4, stem.length - 1));
                if (!stems.includes(stem)) stems.push(stem);
            }
        }
        if (stems.length === 0) return safe;
        stems.sort((a, b) => b.length - a.length);
        const escaped = stems.slice(0, 12).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
        const regex = new RegExp(`(^|[^a-zA-ZçğıöşüÇĞİÖŞÜ])((?:${escaped})[a-zA-ZçğıöşüÇĞİÖŞÜ]*)`, 'gi');
        return safe.replace(regex, '$1<b>$2</b>');
    }

    function ipaToTurkish(ipa) {
        if (!ipa) return '';
        let s = ipa.replace(/^[/[\s]+|[/\]\s]+$/g, '').replace(/[ˈˌ.]/g, '');
        const rules = [
            [/tʃ/g, 'ç'], [/dʒ/g, 'c'], [/ʃ/g, 'ş'], [/ʒ/g, 'j'],
            [/θ/g, 's'], [/ð/g, 'd'], [/ŋ/g, 'ng'],
            [/aɪ/g, 'ay'], [/eɪ/g, 'ey'], [/ɔɪ/g, 'oy'], [/aʊ/g, 'av'], [/oʊ|əʊ/g, 'ov'],
            [/ɪə/g, 'iyı'], [/eə/g, 'eı'], [/ʊə/g, 'uı'],
            [/iː/g, 'i'], [/uː/g, 'u'], [/ɑː/g, 'a'], [/ɔː/g, 'o'], [/ɜː|əː/g, 'ö'],
            [/ɪ/g, 'i'], [/ɛ|æ/g, 'e'], [/ʌ/g, 'a'], [/ɒ/g, 'o'], [/ʊ/g, 'u'], [/ə/g, 'ı'],
            [/j/g, 'y'], [/w/g, 'v'], [/ɡ/g, 'g'], [/ɹ/g, 'r'], [/ː/g, '']
        ];
        for (const [pattern, replacement] of rules) {
            s = s.replace(pattern, replacement);
        }
        return s.trim();
    }

    // --- Lookup Pipeline ---
    async function lookupWord(rawWord) {
        const cleaned = (rawWord || '').trim().replace(/^[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ]+|[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ]+$/g, '');
        if (!cleaned) return null;

        const isTurkish = /[çğıöşüÇĞİÖŞÜ]/.test(cleaned);
        if (isTurkish) {
            if (state.mode === 'offline-only') return null;
            const trToEn = await fetchGoogleTranslate(cleaned, 'tr', 'en');
            if (!trToEn) return null;
            const defs = [];
            if (trToEn.dict && trToEn.dict.length > 0) {
                for (const g of trToEn.dict) {
                    const pos = g.pos ? `<span class="pos">${escapeHtml(g.pos)}</span>` : '';
                    defs.push(`${pos}<span class="tr_tran">${escapeHtml(g.terms.slice(0, 6).join(', '))}</span>`);
                }
            } else if (trToEn.translation) {
                defs.push(`<span class="tr_tran">${escapeHtml(trToEn.translation)}</span>`);
            }
            return { expression: cleaned, reading: 'TR → EN', defs, examples: [], trTerms: [], speakWord: trToEn.translation || cleaned };
        }

        const isOfflineOnly = state.mode === 'offline-only';
        const [builtinRes, trData, enData] = await Promise.all([
            lookupBuiltin(cleaned),
            isOfflineOnly ? Promise.resolve(null) : fetchGoogleTranslate(cleaned, 'en', 'tr'),
            isOfflineOnly ? Promise.resolve(null) : fetchDictionaryApi(cleaned)
        ]);

        if (!builtinRes && !trData && !enData) return null;

        const expression = (builtinRes && builtinRes.word) || (enData && enData.word) || cleaned;
        const entry = builtinRes ? builtinRes.entry : null;
        const ipa = (enData && enData.reading) || (entry && entry.r ? `[${entry.r}]` : '');
        const trPron = ipaToTurkish(ipa);
        const reading = trPron ? `okunuş: ${trPron}` : '';

        const defs = [];
        const trTerms = [];

        if (entry && Array.isArray(entry.d)) {
            for (const g of entry.d) {
                const list = Array.isArray(g.t) ? g.t : (g.t ? [g.t] : []);
                if (list.length === 0) continue;
                trTerms.push(...list);
                const pos = g.p ? `<span class="pos">${escapeHtml(g.p)}</span>` : '';
                defs.push(`${pos}<span class="tr_tran">${escapeHtml(list.join(', '))}</span>`);
            }
        } else if (trData) {
            if (trData.dict && trData.dict.length > 0) {
                for (const g of trData.dict) {
                    trTerms.push(...g.terms.slice(0, 6));
                    const pos = g.pos ? `<span class="pos">${escapeHtml(g.pos)}</span>` : '';
                    defs.push(`${pos}<span class="tr_tran">${escapeHtml(g.terms.slice(0, 6).join(', '))}</span>`);
                }
            } else if (trData.translation) {
                trTerms.push(trData.translation);
                defs.push(`<span class="tr_tran">${escapeHtml(trData.translation)}</span>`);
            }
        }

        if (entry && Array.isArray(entry.en) && entry.en.length > 0 && entry.en[0].d) {
            const item = entry.en[0];
            const pos = item.p ? `<span class="pos eng_pos">${escapeHtml(item.p)}</span>` : '';
            defs.push(`${pos}<span class="eng_tran">${highlightWord(item.d, expression)}</span>`);
        } else if (enData && enData.primaryDef) {
            const pos = enData.primaryDef.pos ? `<span class="pos eng_pos">${escapeHtml(enData.primaryDef.pos)}</span>` : '';
            defs.push(`${pos}<span class="eng_tran">${highlightWord(enData.primaryDef.def, expression)}</span>`);
        }

        const examples = (entry && Array.isArray(entry.e)) ? entry.e.slice(0, MAX_EXAMPLES) : [];
        if (defs.length === 0 && examples.length === 0) return null;

        const offlineNote = builtinRes
            ? (examples.length > 0 ? 'Yerleşik: ✓' : 'Yerleşik: ✓ (bu kelimede örnek yok)')
            : (state.lastOfflineError ? `Yerleşik hata: ${state.lastOfflineError}` : 'Yerleşik: kelimede kayıt yok');

        return { expression, reading, defs, examples, trTerms, speakWord: expression, offlineNote };
    }

    // --- Shadow DOM Popup UI ---
    function ensurePopup() {
        if (state.host && document.body.contains(state.host)) return state.shadow;
        const host = document.createElement('div');
        host.id = 'trdic-tm-host';
        host.style.cssText = 'position:fixed;z-index:2147483647;display:none;';
        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = `
            <style>
                :host { all: initial; }
                .card {
                    width: 370px;
                    max-width: calc(100vw - 24px);
                    max-height: 360px;
                    overflow-y: auto;
                    background: #ffffff;
                    color: #111827;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
                    font-size: 14.5px;
                    line-height: 1.5;
                    padding: 13px 15px 15px;
                    box-sizing: border-box;
                    scrollbar-width: thin;
                }
                .head {
                    display: flex;
                    flex-wrap: wrap;
                    align-items: center;
                    gap: 8px;
                    padding-bottom: 9px;
                    margin-bottom: 8px;
                    border-bottom: 1px solid #e5e7eb;
                }
                .expr { font-size: 19px; font-weight: 700; color: #0f172a; }
                .reading {
                    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
                    font-size: 12px;
                    color: #475569;
                    background: #f1f5f9;
                    padding: 2px 8px;
                    border-radius: 999px;
                }
                .actions { margin-left: auto; display: inline-flex; gap: 5px; }
                .btn {
                    appearance: none;
                    border: 1px solid #e2e8f0;
                    background: #f8fafc;
                    color: #0f766e;
                    width: 27px;
                    height: 27px;
                    border-radius: 8px;
                    cursor: pointer;
                    font-size: 14px;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                }
                .btn:hover { background: #f0fdfa; border-color: #99f6e4; }
                .def { padding: 6px 0; border-bottom: 1px solid #f1f5f9; }
                .def:last-child { border-bottom: none; }
                span.pos {
                    text-transform: lowercase;
                    font-size: 11.5px;
                    font-weight: 600;
                    margin-right: 6px;
                    padding: 2px 7px;
                    color: #0f766e;
                    background: #f0fdfa;
                    border: 1px solid #ccfbf1;
                    border-radius: 6px;
                    display: inline-block;
                }
                span.eng_pos { color: #1d4ed8; background: #eff6ff; border-color: #dbeafe; }
                span.tr_tran { color: #111827; font-weight: 600; font-size: 15px; }
                span.eng_tran { color: #374151; font-size: 14px; }
                span.eng_tran b { color: #c04632; }
                ul.sents {
                    font-size: 14px;
                    list-style: none;
                    margin: 8px 0 0;
                    padding: 9px 11px;
                    background: #fafaf9;
                    border-left: 3px solid #c04632;
                    border-radius: 6px;
                }
                li.sent { margin: 8px 0; padding-bottom: 7px; border-bottom: 1px solid #f0efed; }
                li.sent:first-child { margin-top: 0; }
                li.sent:last-child { margin-bottom: 0; padding-bottom: 0; border-bottom: none; }
                div.eng_sent { font-family: Georgia, serif; font-style: italic; color: #374151; }
                div.tr_sent { font-family: Georgia, serif; font-style: italic; color: #1f2937; margin-top: 3px; }
                div.eng_sent b, div.tr_sent b { color: #c04632; font-weight: 700; }
                .status { color: #64748b; font-size: 13.5px; padding: 6px 0; }
                .foot { margin-top: 8px; padding-top: 6px; border-top: 1px solid #f1f5f9; font-size: 11px; color: #94a3b8; }
            </style>
            <div class="card">
                <div class="head">
                    <span class="expr"></span>
                    <span class="reading" style="display:none"></span>
                    <div class="actions">
                        <button class="btn speak" title="Dinle">🔊</button>
                        <button class="btn close" title="Kapat">✕</button>
                    </div>
                </div>
                <div class="body"></div>
            </div>
        `;
        shadow.querySelector('.close').addEventListener('click', hidePopup);
        shadow.querySelector('.speak').addEventListener('click', () => {
            const w = shadow.querySelector('.speak').dataset.word || '';
            if (!w || !window.speechSynthesis) return;
            window.speechSynthesis.cancel();
            const utt = new SpeechSynthesisUtterance(w);
            utt.lang = 'en-US';
            window.speechSynthesis.speak(utt);
        });
        document.body.appendChild(host);
        state.host = host;
        state.shadow = shadow;
        return shadow;
    }

    function positionPopup(rect) {
        const host = state.host;
        if (!host) return;
        const margin = 10;
        const cardW = Math.min(370, window.innerWidth - 24);
        let left = rect.left;
        if (left + cardW > window.innerWidth - margin) {
            left = window.innerWidth - cardW - margin;
        }
        if (left < margin) left = margin;

        let top = rect.bottom + 8;
        if (top + 260 > window.innerHeight) {
            top = Math.max(margin, rect.top - 268);
        }
        host.style.left = `${Math.round(left)}px`;
        host.style.top = `${Math.round(top)}px`;
        host.style.display = 'block';
    }

    function hidePopup() {
        if (state.host) state.host.style.display = 'none';
        state.lastWord = '';
    }

    function renderLoading(word, rect) {
        const shadow = ensurePopup();
        shadow.querySelector('.expr').textContent = word;
        const readingEl = shadow.querySelector('.reading');
        readingEl.style.display = 'none';
        shadow.querySelector('.speak').dataset.word = word;
        shadow.querySelector('.body').innerHTML = '<div class="status">Aranıyor...</div>';
        positionPopup(rect);
    }

    function renderResult(word, result, rect) {
        const shadow = ensurePopup();
        if (!result) {
            shadow.querySelector('.expr').textContent = word;
            shadow.querySelector('.reading').style.display = 'none';
            shadow.querySelector('.body').innerHTML = '<div class="status">Sonuç bulunamadı.</div>';
            positionPopup(rect);
            return;
        }

        shadow.querySelector('.expr').textContent = result.expression;
        const readingEl = shadow.querySelector('.reading');
        if (result.reading) {
            readingEl.textContent = result.reading;
            readingEl.style.display = 'inline-block';
        } else {
            readingEl.style.display = 'none';
        }
        shadow.querySelector('.speak').dataset.word = result.speakWord || result.expression;

        let html = '';
        for (const d of result.defs) {
            html += `<div class="def">${d}</div>`;
        }
        if (result.examples.length > 0) {
            html += '<ul class="sents">';
            for (const pair of result.examples) {
                const enHtml = highlightWord(pair[0] || '', result.expression);
                const trHtml = pair[1] ? `<div class="tr_sent">${highlightTurkish(pair[1], result.trTerms)}</div>` : '';
                html += `<li class="sent"><div class="eng_sent">${enHtml}</div>${trHtml}</li>`;
            }
            html += '</ul>';
        }
        if (result.offlineNote) {
            html += `<div class="foot">${escapeHtml(result.offlineNote)}</div>`;
        }
        shadow.querySelector('.body').innerHTML = html;
        positionPopup(rect);
    }

    // --- Selection Listeners ---
    document.addEventListener('mouseup', async (e) => {
        if (!state.enabled) return;
        if (state.host && (e.target === state.host || state.host.contains(e.target))) return;

        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
            // Allow reading selection inside inputs only if non-empty, otherwise skip
        }

        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
            hidePopup();
            return;
        }
        const text = sel.toString().trim();
        if (!text || text.length > 48 || /\n/.test(text)) return;
        if (!/[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(text)) return;

        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (!rect || (rect.width === 0 && rect.height === 0)) return;

        state.lastWord = text;
        renderLoading(text, rect);
        const result = await lookupWord(text);
        if (state.lastWord !== text) return;
        renderResult(text, result, rect);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            hidePopup();
        } else if (e.altKey && (e.key === 'q' || e.key === 'Q')) {
            state.enabled = !state.enabled;
            GM_setValue('enabled', state.enabled);
            if (!state.enabled) hidePopup();
        }
    });

    // --- Tampermonkey Menu Commands ---
    async function preloadAllShards() {
        const keys = ['wordforms', ...'abcdefghijklmnopqrstuvwxyz'.split(''), 'other'];
        const base = getDataBase();
        let done = 0;
        let lastErr = '';
        for (const k of keys) {
            const cacheKey = k === 'wordforms' ? `wordforms:${state.source}` : `entr:${state.source}:${k}`;
            const url = k === 'wordforms' ? `${base}/wordforms.json` : `${base}/entr/${k}.json`;
            try {
                await loadCachedJson(cacheKey, url);
                done++;
            } catch (err) {
                lastErr = err && err.message ? err.message : 'Hata';
            }
        }
        const extra = lastErr ? `\nSon hata: ${lastErr}` : '';
        alert(`TR-EN Sözlük (${state.source}): ${done}/${keys.length} sözlük parçası önbelleğe indirildi.${extra}`);
    }

    GM_registerMenuCommand('Aç / Kapat (Alt+Q)', () => {
        state.enabled = !state.enabled;
        GM_setValue('enabled', state.enabled);
        if (!state.enabled) hidePopup();
        alert(`TR-EN Sözlük: ${state.enabled ? 'Açık' : 'Kapalı'}`);
    });

    GM_registerMenuCommand('Mod Değiştir: Yerleşik+Çevrimiçi / Sadece Yerleşik', () => {
        state.mode = state.mode === 'hybrid' ? 'offline-only' : 'hybrid';
        GM_setValue('mode', state.mode);
        alert(`TR-EN Sözlük modu: ${state.mode === 'hybrid' ? 'Yerleşik + Çevrimiçi' : 'Sadece Yerleşik'}`);
    });

    GM_registerMenuCommand('Veri Kaynağı: GitHub / Yerel Sunucu (127.0.0.1:8765)', () => {
        state.source = state.source === 'github' ? 'local' : 'github';
        GM_setValue('source', state.source);
        state.memCache.clear();
        alert(`Veri kaynağı: ${state.source === 'local' ? 'Yerel Sunucu (http://127.0.0.1:8765)' : 'GitHub (raw.githubusercontent.com)'}`);
    });

    GM_registerMenuCommand('Tüm Yerleşik Sözlüğü Önbelleğe Al (~56 MB)', preloadAllShards);
    GM_registerMenuCommand('Sözlük Önbelleğini Temizle', async () => {
        await dbClear();
        alert('TR-EN Sözlük önbelleği temizlendi.');
    });
})();
