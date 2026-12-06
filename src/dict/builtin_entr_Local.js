/* global api */
class builtin_entr_Local {
    constructor(options) {
        this.options = options;
        this.maxexample = 4;
        this.word = '';
    }

    async displayName() {
        let locale = await api.locale();
        if (locale.indexOf('tr') != -1) return 'Çevrimdışı EN->TR Sözlük (Yerleşik)';
        if (locale.indexOf('CN') != -1) return '离线英土词典 (内置)';
        if (locale.indexOf('TW') != -1) return '離線英土詞典 (內置)';
        return 'Offline EN->TR Dictionary (Builtin)';
    }

    setOptions(options) {
        this.options = options;
        this.maxexample = options.maxexample;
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

    async findTerm(word) {
        this.word = word;
        const cleaned = (word || '').trim().replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
        if (!cleaned) return [];

        const candidates = [cleaned, cleaned.toLowerCase()];
        const stems = await api.deinflect(cleaned) || [];
        for (const stem of stems) {
            if (stem && !candidates.includes(stem)) candidates.push(stem);
        }

        let entry = null;
        let matchedWord = cleaned;
        for (const candidate of candidates) {
            if (!candidate) continue;
            try {
                const raw = await api.getBuiltin('entr', candidate);
                if (raw) {
                    entry = JSON.parse(raw);
                    matchedWord = candidate;
                    break;
                }
            } catch {
                return [];
            }
        }

        if (!entry) return [];

        const ipa = entry.r ? `[${entry.r}]` : '';
        const trPron = this.ipaToTurkish(ipa);
        let reading = '';
        if (ipa && trPron) {
            reading = `${ipa} · okunuş: ${trPron}`;
        } else if (ipa) {
            reading = ipa;
        }

        const definitions = [];
        const trTerms = [];
        if (Array.isArray(entry.d)) {
            for (const def of entry.d) {
                const posHtml = def.p ? `<span class='pos'>${def.p}</span>` : '';
                const list = Array.isArray(def.t) ? def.t : (def.t ? [def.t] : []);
                trTerms.push(...list);
                if (list.length > 0) {
                    definitions.push(`${posHtml}<span class='tr_tran'>${list.join(', ')}</span>`);
                }
            }
        }

        const parsedMax = Number(this.maxexample);
        const limit = (this.maxexample !== '' && this.maxexample !== null && Number.isFinite(parsedMax) && parsedMax >= 0)
            ? Math.floor(parsedMax)
            : 4;
        if (limit > 0 && Array.isArray(entry.e) && entry.e.length > 0) {
            let exHtml = '<ul class="sents">';
            for (const ex of entry.e.slice(0, limit)) {
                const enSent = this.highlightWord(ex[0] || '', matchedWord);
                const trSent = ex[1] ? `<div class='tr_sent'>${this.highlightTurkish(ex[1], trTerms)}</div>` : '';
                exHtml += `<li class='sent'><div class='eng_sent'>${enSent}</div>${trSent}</li>`;
            }
            exHtml += '</ul>';
            definitions.push(exHtml);
        }

        if (definitions.length === 0) return [];

        return [{
            css: this.renderCSS(),
            expression: matchedWord,
            reading,
            definitions,
            audios: [`tts://${encodeURIComponent(matchedWord)}`]
        }];
    }

    renderCSS() {
        return `
            <style>
                span.pos {text-transform:lowercase; font-size:12px; font-weight:600; margin-right:6px; padding:2px 8px; color:#0f766e; background-color:#f0fdfa; border:1px solid #ccfbf1; border-radius:6px; display:inline-block;}
                span.tr_tran {color:#111827; font-weight:600; font-size:15.5px;}
                ul.sents {font-size:15px; list-style:none; margin:8px 0 0; padding:9px 12px; background:#fafaf9; border-left:3px solid #c04632; border-radius:6px;}
                li.sent {margin:9px 0; padding:0 0 8px; border-bottom:1px solid #f0efed;}
                li.sent:first-child {margin-top:0;}
                li.sent:last-child {margin-bottom:0; padding-bottom:0; border-bottom:none;}
                div.eng_sent {font-family:Georgia, "Times New Roman", serif; font-style:italic; font-size:15px; color:#374151; line-height:1.55;}
                div.tr_sent {font-family:Georgia, "Times New Roman", serif; font-style:italic; font-size:15px; color:#1f2937; margin-top:4px; line-height:1.55;}
                div.eng_sent b, div.tr_sent b {color:#c04632; font-weight:700;}
            </style>`;
    }
}
