/* global api */
class entr_Google {
    constructor(options) {
        this.options = options || {};
        this.maxexample = 4;
        this.exampleSource = 'auto';
        this.englishOnlyFallback = false;
        this.word = '';
    }

    async displayName() {
        let locale = await api.locale();
        if (locale.indexOf('tr') != -1) return 'Google İngilizce->Türkçe Sözlük';
        if (locale.indexOf('CN') != -1) return 'Google 英土词典';
        if (locale.indexOf('TW') != -1) return 'Google 英土詞典';
        return 'Google EN->TR Dictionary';
    }

    setOptions(options) {
        this.options = options || {};
        this.maxexample = this.options.maxexample;
        this.exampleSource = this.options.exampleSource || 'auto';
        this.englishOnlyFallback = Boolean(this.options.englishOnlyFallback);
    }

    parseMaxExample() {
        const raw = this.maxexample;
        if (raw === '' || raw === null || raw === undefined) return 4;
        const n = Number(raw);
        return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 4;
    }

    normalizeSentenceKey(en) {
        return String(en || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    highlightWord(text, word) {
        if (!text || !word) return text || '';
        const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return text.replace(new RegExp(`\\b(${escaped})\\b`, 'gi'), '<b>$1</b>');
    }

    highlightTurkish(text, trTerms) {
        if (!text || !Array.isArray(trTerms) || trTerms.length === 0) return text || '';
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
        if (stems.length === 0) return text;
        stems.sort((a, b) => b.length - a.length);
        const escaped = stems.slice(0, 12).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
        const regex = new RegExp(`(^|[^a-zA-ZçğıöşüÇĞİÖŞÜ])((?:${escaped})[a-zA-ZçğıöşüÇĞİÖŞÜ]*)`, 'gi');
        return text.replace(regex, '$1<b>$2</b>');
    }

    ipaToTurkish(ipa) {
        if (!ipa) return '';
        let s = ipa.replace(/^[/[\s]+|[/\]\s]+$/g, '');
        s = s.replace(/[ˈˌ.]/g, '');

        const rules = [
            [/tʃ/g, 'ç'],
            [/dʒ/g, 'c'],
            [/ʃ/g, 'ş'],
            [/ʒ/g, 'j'],
            [/θ/g, 's'],
            [/ð/g, 'd'],
            [/ŋ/g, 'ng'],
            [/aɪ/g, 'ay'],
            [/eɪ/g, 'ey'],
            [/ɔɪ/g, 'oy'],
            [/aʊ/g, 'av'],
            [/oʊ|əʊ/g, 'ov'],
            [/ɪə/g, 'iyı'],
            [/eə/g, 'eı'],
            [/ʊə/g, 'uı'],
            [/iː/g, 'i'],
            [/uː/g, 'u'],
            [/ɑː/g, 'a'],
            [/ɔː/g, 'o'],
            [/ɜː|əː/g, 'ö'],
            [/ɪ/g, 'i'],
            [/ɛ|æ/g, 'e'],
            [/ʌ/g, 'a'],
            [/ɒ/g, 'o'],
            [/ʊ/g, 'u'],
            [/ə/g, 'ı'],
            [/j/g, 'y'],
            [/w/g, 'v'],
            [/ɡ/g, 'g'],
            [/ɹ/g, 'r'],
            [/ː/g, '']
        ];

        for (const [pattern, replacement] of rules) {
            s = s.replace(pattern, replacement);
        }
        return s.trim();
    }

    // Optional sources must never hold the core translation hostage: past `ms` they resolve
    // to `fallback`, so the popup shows what is already known instead of timing out whole.
    withDeadline(promise, ms, fallback) {
        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve(fallback), ms);
            Promise.resolve(promise).then(
                (value) => { clearTimeout(timer); resolve(value); },
                () => { clearTimeout(timer); resolve(fallback); }
            );
        });
    }

    async findTerm(word) {
        this.word = word;
        const cleaned = (word || '').trim().replace(/^[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ]+|[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ]+$/g, '');
        if (!cleaned) return [];

        const isTurkish = /[çğıöşüÇĞİÖŞÜ]/.test(cleaned);
        if (isTurkish) {
            const trToEn = await this.fetchTranslate(cleaned, 'tr', 'en');
            if (!trToEn) return [];

            const definitions = [];
            if (trToEn.dict && trToEn.dict.length > 0) {
                for (const group of trToEn.dict) {
                    const pos = group.pos ? `<span class='pos'>${group.pos}</span>` : '';
                    const terms = group.terms.slice(0, 6).join(', ');
                    definitions.push(`${pos}<span class='tr_tran'>${terms}</span>`);
                }
            } else if (trToEn.translation) {
                definitions.push(`<span class='tr_tran'>${trToEn.translation}</span>`);
            }
            if (definitions.length === 0) return [];

            const speakWord = trToEn.translation || cleaned;
            return [{
                css: this.renderCSS(),
                expression: cleaned,
                reading: 'TR → EN',
                definitions,
                audios: [`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(speakWord)}`]
            }];
        }

        const limit = this.parseMaxExample();
        const isOfflineOnly = this.exampleSource === 'offline-only';

        const builtinPromise = this.withDeadline(this.fetchBuiltinFallback(cleaned), 2000, null);
        const [trData, enData, builtinData] = isOfflineOnly
            ? [null, null, await builtinPromise]
            : await Promise.all([
                this.fetchTranslate(cleaned, 'en', 'tr'),
                this.withDeadline(this.fetchDictionaryApi(cleaned), 3000, null),
                builtinPromise
            ]);

        const expression = (enData && enData.word) ? enData.word : cleaned;
        const meanings = (enData && enData.meanings) ? enData.meanings.slice(0, 3) : [];

        if (!trData && !enData && !builtinData) return [];

        const ipa = (enData && enData.reading)
            ? enData.reading
            : (builtinData && builtinData.r ? `[${builtinData.r}]` : '');
        const trPron = this.ipaToTurkish(ipa);
        const reading = trPron ? `okunuş: ${trPron}` : '';

        const audios = isOfflineOnly
            ? [`tts://${encodeURIComponent(expression)}`]
            : [
                `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(expression)}`,
                `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(expression)}&type=1`
            ];

        const definitions = [];
        const trTerms = [];

        if (trData) {
            if (trData.dict && trData.dict.length > 0) {
                for (const group of trData.dict) {
                    trTerms.push(...group.terms.slice(0, 6));
                }
            } else if (trData.translation) {
                trTerms.push(trData.translation);
            }
        } else if (builtinData && Array.isArray(builtinData.d)) {
            for (const group of builtinData.d) {
                const list = Array.isArray(group.t) ? group.t : (group.t ? [group.t] : []);
                trTerms.push(...list);
            }
        }

        const { apiByMeaning, extraPairs } = limit > 0
            ? await this.mergePairs({
                limit,
                expression,
                meanings,
                builtinData,
                trData,
                isOfflineOnly,
                exampleSource: this.exampleSource,
                englishOnlyFallback: this.englishOnlyFallback
            })
            : { apiByMeaning: new Map(), extraPairs: [] };

        const hasLocalEn = Boolean(builtinData && Array.isArray(builtinData.en) && builtinData.en.length > 0);
        if (hasLocalEn) {
            for (const item of builtinData.en.slice(0, 1)) {
                if (!item || !item.d) continue;
                const pos = item.p ? `<span class='pos eng_pos'>${item.p}</span>` : '';
                const def = `<span class='eng_tran'>${this.highlightWord(item.d, expression)}</span>`;
                definitions.push(`${pos}${def}`);
            }
            for (const meaning of meanings) {
                for (const pair of (apiByMeaning.get(meaning) || [])) {
                    extraPairs.push(pair);
                }
            }
        } else if (meanings.length > 0) {
            const primary = meanings[0];
            const pos = primary.pos ? `<span class='pos eng_pos'>${primary.pos}</span>` : '';
            const def = `<span class='eng_tran'>${this.highlightWord(primary.definition, expression)}</span>`;
            let html = `${pos}${def}`;

            const validExamples = apiByMeaning.get(primary) || [];
            if (validExamples.length > 0) {
                html += '<ul class="sents">';
                for (const [ex, trEx] of validExamples) {
                    const trHtml = trEx ? `<div class='tr_sent'>${this.highlightTurkish(trEx, trTerms)}</div>` : '';
                    html += `<li class='sent'><div class='eng_sent'>${this.highlightWord(ex, expression)}</div>${trHtml}</li>`;
                }
                html += '</ul>';
            }
            definitions.push(html);

            for (const meaning of meanings.slice(1)) {
                for (const pair of (apiByMeaning.get(meaning) || [])) {
                    extraPairs.push(pair);
                }
            }
        }

        if (extraPairs.length > 0) {
            let exHtml = '<ul class="sents">';
            for (const pair of extraPairs.slice(0, limit)) {
                const enSent = this.highlightWord(pair[0] || '', expression);
                const trHtml = pair[1] ? `<div class='tr_sent'>${this.highlightTurkish(pair[1], trTerms)}</div>` : '';
                exHtml += `<li class='sent'><div class='eng_sent'>${enSent}</div>${trHtml}</li>`;
            }
            exHtml += '</ul>';
            definitions.push(exHtml);
        }

        if (enData) {
            const nymRows = [];
            if (enData.synonyms && enData.synonyms.length > 0) {
                nymRows.push(`<div class='nym-row'><span class='nym-label'>Eş anlamlılar:</span> <span class='nym-list'>${enData.synonyms.join(', ')}</span></div>`);
            }
            if (enData.antonyms && enData.antonyms.length > 0) {
                nymRows.push(`<div class='nym-row'><span class='nym-label'>Zıt anlamlılar:</span> <span class='nym-list'>${enData.antonyms.join(', ')}</span></div>`);
            }
            if (nymRows.length > 0) {
                definitions.push(nymRows.join(''));
            }
        }

        if (definitions.length === 0) return [];

        return [{
            css: this.renderCSS(),
            expression,
            reading,
            definitions,
            audios
        }];
    }

    async fetchBuiltinFallback(word) {
        if (!word) return null;
        const trimmed = word.trim();
        const candidates = [trimmed, trimmed.toLowerCase()];
        try {
            const stems = await api.deinflect(trimmed) || [];
            for (const stem of stems) {
                if (stem && !candidates.includes(stem)) candidates.push(stem);
            }
        } catch {
            // ignore deinflect errors
        }
        for (const candidate of candidates) {
            if (!candidate) continue;
            try {
                const raw = await api.getBuiltin('entr', candidate);
                if (raw) return JSON.parse(raw);
            } catch {
                return null;
            }
        }
        return null;
    }

    async translateBatch(texts) {
        const map = new Map();
        if (!Array.isArray(texts) || texts.length === 0) return map;

        const limited = texts.slice(0, 6);
        const results = await Promise.all(limited.map(t => this.translateSentence(t)));
        limited.forEach((text, idx) => {
            if (results[idx]) map.set(text, results[idx]);
        });
        return map;
    }

    async translateSentence(sentence) {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(sentence)}`;
        try {
            const raw = await api.fetch(url);
            const data = JSON.parse(raw);
            if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
            return data[0].map(item => (item && item[0]) ? item[0] : '').join('').trim();
        } catch {
            return '';
        }
    }

    async fetchTranslate(word, sl = 'en', tl = 'tr') {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&dt=bd&dt=ex&q=${encodeURIComponent(word)}`;
        try {
            const raw = await api.fetch(url);
            const data = JSON.parse(raw);
            if (!Array.isArray(data)) return null;

            const translation = Array.isArray(data[0])
                ? data[0].map(item => (item && item[0]) ? item[0] : '').join('').trim()
                : '';

            const dict = [];
            if (Array.isArray(data[1])) {
                for (const entry of data[1]) {
                    if (!Array.isArray(entry)) continue;
                    const pos = entry[0] || '';
                    const terms = Array.isArray(entry[1]) ? entry[1].filter(Boolean) : [];
                    if (terms.length > 0) {
                        dict.push({ pos, terms });
                    }
                }
            }

            const examples = [];
            if (Array.isArray(data[13]) && Array.isArray(data[13][0])) {
                for (const exItem of data[13][0]) {
                    if (Array.isArray(exItem) && exItem[0]) {
                        const clean = String(exItem[0]).replace(/<\/?b>/gi, '').trim();
                        if (clean) examples.push(clean);
                    }
                }
            }

            if (!translation && dict.length === 0 && examples.length === 0) return null;
            return { translation, dict, examples };
        } catch {
            return null;
        }
    }

    async fetchDictionaryApi(word) {
        if (/\s/.test(word.trim())) return null;
        const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.trim())}`;
        try {
            const raw = await api.fetch(url);
            const data = JSON.parse(raw);
            if (!Array.isArray(data) || data.length === 0) return null;

            const entry = data[0];
            let reading = entry.phonetic || '';
            const audios = [];

            if (Array.isArray(entry.phonetics)) {
                for (const p of entry.phonetics) {
                    if (!reading && p.text) reading = p.text;
                    if (p.audio) {
                        const audioUrl = p.audio.startsWith('//') ? 'https:' + p.audio : p.audio;
                        if (!audios.includes(audioUrl)) audios.push(audioUrl);
                    }
                }
            }

            const meanings = [];
            const synonyms = [];
            const antonyms = [];
            if (Array.isArray(entry.meanings)) {
                for (const m of entry.meanings) {
                    if (Array.isArray(m.synonyms)) {
                        for (const s of m.synonyms) {
                            if (s && !synonyms.includes(s) && synonyms.length < 6) synonyms.push(s);
                        }
                    }
                    if (Array.isArray(m.antonyms)) {
                        for (const a of m.antonyms) {
                            if (a && !antonyms.includes(a) && antonyms.length < 4) antonyms.push(a);
                        }
                    }
                    const pos = m.partOfSpeech || '';
                    if (!Array.isArray(m.definitions) || m.definitions.length === 0) continue;
                    const bestDef = this.pickSimpleDefinition(m.definitions);
                    const examples = [];
                    for (const d of m.definitions) {
                        if (d.example) examples.push(d.example);
                        if (Array.isArray(d.synonyms)) {
                            for (const s of d.synonyms) {
                                if (s && !synonyms.includes(s) && synonyms.length < 6) synonyms.push(s);
                            }
                        }
                        if (Array.isArray(d.antonyms)) {
                            for (const a of d.antonyms) {
                                if (a && !antonyms.includes(a) && antonyms.length < 4) antonyms.push(a);
                            }
                        }
                    }
                    meanings.push({
                        pos,
                        definition: bestDef,
                        examples
                    });
                }
            }

            return {
                word: entry.word || word,
                reading: reading ? `[${reading.replace(/^\/|\/$/g, '')}]` : '',
                audios: audios.slice(0, 2),
                meanings,
                synonyms,
                antonyms
            };
        } catch {
            return null;
        }
    }

    simplifyEnglishDef(text) {
        if (!text || typeof text !== 'string') return '';
        let s = text.replace(/\s+/g, ' ').trim();
        s = s.replace(/^(?:\[[^\]]+\]|\([^)]+\))\s*/, '').trim();
        s = s.replace(/\s*\((?:=|especially|often|used|e\.g\.|for example)[^)]*\)/gi, '').trim();
        if (s.includes(';')) {
            const first = s.split(';')[0].trim();
            if (first.length >= 18) s = first;
        }
        if (s.length > 100) {
            const cut = s.slice(0, 98).replace(/\s+\S*$/, '').replace(/[,;:]+$/, '');
            s = cut.length >= 20 ? `${cut}…` : `${s.slice(0, 97)}…`;
        }
        return s;
    }

    pickSimpleDefinition(definitions) {
        const cleaned = definitions
            .slice(0, 5)
            .map(d => this.simplifyEnglishDef(d && d.definition))
            .filter(Boolean);
        if (cleaned.length === 0) return '';
        const clear = cleaned.filter(d => d.length >= 18);
        const pool = clear.length > 0 ? clear : cleaned;
        return pool.reduce((a, b) => (a.length <= b.length ? a : b));
    }

    async collectApiPairs(meanings, remaining, seenKeys, englishOnlyFallback) {
        const apiByMeaning = new Map();
        if (remaining <= 0 || !Array.isArray(meanings) || meanings.length === 0) {
            return { apiByMeaning, count: 0 };
        }

        const candidates = [];
        for (const meaning of meanings) {
            for (const ex of meaning.examples || []) {
                if (!this.isQualityExample(ex, '', false)) continue;
                const key = this.normalizeSentenceKey(ex);
                if (!key || seenKeys.has(key)) continue;
                candidates.push({ meaning, ex, key });
            }
        }
        if (candidates.length === 0) return { apiByMeaning, count: 0 };

        const toTranslate = candidates.slice(0, Math.max(remaining * 2, remaining)).map(c => c.ex);
        const translatedMap = await this.withDeadline(this.translateBatch(toTranslate), 3500, new Map());

        let count = 0;
        const englishOnlyQueue = [];
        for (const item of candidates) {
            if (count >= remaining) break;
            if (seenKeys.has(item.key)) continue;
            const trEx = translatedMap.get(item.ex) || '';
            if (this.isQualityExample(item.ex, trEx, true)) {
                seenKeys.add(item.key);
                if (!apiByMeaning.has(item.meaning)) apiByMeaning.set(item.meaning, []);
                apiByMeaning.get(item.meaning).push([item.ex, trEx]);
                count++;
            } else if (englishOnlyFallback) {
                englishOnlyQueue.push(item);
            }
        }

        return { apiByMeaning, count, englishOnlyQueue };
    }

    collectOfflinePairs(builtinData, remaining, seenKeys) {
        const pairs = [];
        if (remaining <= 0 || !builtinData || !Array.isArray(builtinData.e)) return pairs;
        for (const pair of builtinData.e) {
            if (pairs.length >= remaining) break;
            if (!pair || !this.isQualityExample(pair[0], pair[1], true)) continue;
            const key = this.normalizeSentenceKey(pair[0]);
            if (!key || seenKeys.has(key)) continue;
            seenKeys.add(key);
            pairs.push([pair[0], pair[1]]);
        }
        return pairs;
    }

    async collectTatoebaPairs(expression, remaining, seenKeys) {
        if (remaining <= 0) return [];
        const rawPairs = await this.withDeadline(this.fetchTatoeba(expression, remaining + 2), 2500, []);
        const pairs = [];
        for (const pair of rawPairs) {
            if (pairs.length >= remaining) break;
            if (!pair || !this.isQualityExample(pair[0], pair[1], true)) continue;
            const key = this.normalizeSentenceKey(pair[0]);
            if (!key || seenKeys.has(key)) continue;
            seenKeys.add(key);
            pairs.push(pair);
        }
        return pairs;
    }

    async collectTrExamplePairs(trData, remaining, seenKeys, englishOnlyFallback) {
        const pairs = [];
        if (remaining <= 0 || !trData || !Array.isArray(trData.examples) || trData.examples.length === 0) return pairs;
        const candidates = [];
        for (const ex of trData.examples) {
            const cleanEx = typeof ex === 'string' ? ex.trim() : '';
            if (!this.isQualityExample(cleanEx, '', false)) continue;
            const key = this.normalizeSentenceKey(cleanEx);
            if (!key || seenKeys.has(key)) continue;
            candidates.push({ ex: cleanEx, key });
        }
        if (candidates.length === 0) return pairs;

        const translatedMap = await this.withDeadline(
            this.translateBatch(candidates.slice(0, remaining + 2).map(c => c.ex)),
            3500,
            new Map()
        );
        for (const item of candidates) {
            if (pairs.length >= remaining) break;
            if (seenKeys.has(item.key)) continue;
            const trEx = translatedMap.get(item.ex) || '';
            if (this.isQualityExample(item.ex, trEx, true) || englishOnlyFallback) {
                seenKeys.add(item.key);
                pairs.push([item.ex, this.isQualityExample(item.ex, trEx, true) ? trEx : '']);
            }
        }
        return pairs;
    }

    async mergePairs({ limit, expression, meanings, builtinData, trData, isOfflineOnly, exampleSource, englishOnlyFallback }) {
        const seenKeys = new Set();
        const apiByMeaning = new Map();
        const extraPairs = [];
        let total = 0;

        if (isOfflineOnly) {
            extraPairs.push(...this.collectOfflinePairs(builtinData, limit, seenKeys));
            return { apiByMeaning, extraPairs };
        }

        const order = exampleSource === 'offline-first'
            ? ['offline', 'api', 'tatoeba', 'tr']
            : ['api', 'offline', 'tatoeba', 'tr'];

        let englishOnlyQueue = [];
        for (const source of order) {
            if (total >= limit) break;
            const remaining = limit - total;
            if (source === 'api') {
                const res = await this.collectApiPairs(meanings, remaining, seenKeys, englishOnlyFallback);
                for (const [m, list] of res.apiByMeaning.entries()) {
                    apiByMeaning.set(m, list);
                }
                total += res.count;
                if (res.englishOnlyQueue) englishOnlyQueue = res.englishOnlyQueue;
            } else if (source === 'offline') {
                const list = this.collectOfflinePairs(builtinData, remaining, seenKeys);
                extraPairs.push(...list);
                total += list.length;
            } else if (source === 'tatoeba') {
                const list = await this.collectTatoebaPairs(expression, remaining, seenKeys);
                extraPairs.push(...list);
                total += list.length;
            } else if (source === 'tr') {
                const list = await this.collectTrExamplePairs(trData, remaining, seenKeys, englishOnlyFallback);
                extraPairs.push(...list);
                total += list.length;
            }
        }

        if (englishOnlyFallback && total < limit && englishOnlyQueue.length > 0) {
            for (const item of englishOnlyQueue) {
                if (total >= limit) break;
                if (seenKeys.has(item.key)) continue;
                seenKeys.add(item.key);
                if (!apiByMeaning.has(item.meaning)) apiByMeaning.set(item.meaning, []);
                apiByMeaning.get(item.meaning).push([item.ex, '']);
                total++;
            }
        }

        return { apiByMeaning, extraPairs };
    }

    isQualityExample(en, tr = '', requireTr = true) {
        if (typeof en !== 'string') return false;
        const e = en.trim();
        if (e.length < 30 || e.length > 120) return false;
        if (!/^[A-Z].*[.!?]$/.test(e)) return false;
        if (e.split(/\s+/).length < 6) return false;
        if (requireTr) {
            if (typeof tr !== 'string') return false;
            const t = tr.trim();
            if (t.length < 12 || t.split(/\s+/).length < 3) return false;
            if (t.toLowerCase() === e.toLowerCase()) return false;
        }
        return true;
    }

    async fetchTatoeba(word, limit = 4) {
        if (!word) return [];
        const url = `https://tatoeba.org/en/api_v0/search?from=eng&to=tur&query=${encodeURIComponent(word.trim())}&sort=relevance`;
        try {
            const raw = await api.fetch(url);
            if (!raw) return [];
            const data = JSON.parse(raw);
            if (!data || !Array.isArray(data.results)) return [];

            const pairs = [];
            for (const item of data.results) {
                if (pairs.length >= limit) break;
                const en = typeof item?.text === 'string' ? item.text.trim() : '';
                if (!this.isQualityExample(en, '', false)) continue;
                let tr = '';
                if (Array.isArray(item.translations)) {
                    for (const group of item.translations) {
                        if (!Array.isArray(group)) continue;
                        const match = group.find(t => t && t.lang === 'tur' && typeof t.text === 'string' && t.text.trim());
                        if (match) {
                            tr = match.text.trim();
                            break;
                        }
                    }
                }
                if (this.isQualityExample(en, tr, true) && !pairs.some(p => p[0] === en)) {
                    pairs.push([en, tr]);
                }
            }
            return pairs;
        } catch {
            return [];
        }
    }

    renderCSS() {
        return `
            <style>
                span.pos {text-transform:lowercase; font-size:12px; font-weight:600; margin-right:6px; padding:2px 8px; color:#0f766e; background-color:#f0fdfa; border:1px solid #ccfbf1; border-radius:6px; display:inline-block;}
                span.eng_pos {color:#4b5563; background-color:#f3f4f6; border-color:#e5e7eb;}
                span.tr_tran {color:#111827; font-weight:600; font-size:15.5px;}
                span.eng_tran {color:#374151; font-size:14.5px;}
                ul.sents {font-size:15px; list-style:none; margin:8px 0 0; padding:9px 12px; background:#fafaf9; border-left:3px solid #c04632; border-radius:6px;}
                li.sent {margin:9px 0; padding:0 0 8px; border-bottom:1px solid #f0efed;}
                li.sent:first-child {margin-top:0;}
                li.sent:last-child {margin-bottom:0; padding-bottom:0; border-bottom:none;}
                div.eng_sent {font-family:Georgia, "Times New Roman", serif; font-style:italic; font-size:15px; color:#374151; line-height:1.55;}
                div.tr_sent {font-family:Georgia, "Times New Roman", serif; font-style:italic; font-size:15px; color:#1f2937; margin-top:4px; line-height:1.55;}
                div.eng_sent b, div.tr_sent b {color:#c04632; font-weight:700;}
                div.nym-row {font-size:14px; line-height:1.5; margin-top:2px;}
                span.nym-label {font-weight:600; color:#0f766e;}
                span.nym-list {color:#374151;}
            </style>`;
    }
}
