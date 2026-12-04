/* global api */
class entr_Wiktionary {
    constructor(options) {
        this.options = options;
        this.maxexample = 2;
        this.word = '';
    }

    async displayName() {
        let locale = await api.locale();
        if (locale.indexOf('tr') != -1) return 'Wiktionary İngilizce->Türkçe Sözlük';
        if (locale.indexOf('CN') != -1) return '维基词典 英土词典';
        if (locale.indexOf('TW') != -1) return '維基詞典 英土詞典';
        return 'Wiktionary EN->TR Dictionary';
    }

    setOptions(options) {
        this.options = options;
        this.maxexample = options.maxexample;
    }

    async findTerm(word) {
        this.word = word;
        if (!word) return [];

        const candidates = [word.trim(), word.trim().toLowerCase()];
        const stems = await api.deinflect(word.trim()) || [];
        for (const stem of stems) {
            if (stem && !candidates.includes(stem)) candidates.push(stem);
        }

        for (const candidate of candidates) {
            if (!candidate) continue;
            const results = await this.fetchWiktionary(candidate);
            if (results.length > 0) return results;
        }
        return [];
    }

    async fetchWiktionary(word) {
        const url = `https://tr.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(word)}&prop=text&format=json&redirects=1`;
        let data;
        try {
            const raw = await api.fetch(url);
            data = JSON.parse(raw);
        } catch {
            return [];
        }

        const html = data && data.parse && data.parse.text && data.parse.text['*'];
        if (!html) return [];

        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const root = doc.querySelector('.mw-parser-output') || doc.body;
        if (!root) return [];

        // Locate the English ("İngilizce") section if present, otherwise read top-level definitions.
        const definitions = [];
        let inEnglishSection = false;
        let hasLanguageHeadings = false;
        let currentPos = '';

        for (const el of root.children) {
            const text = (el.textContent || '').trim();
            if (el.tagName === 'H2' || (el.classList && el.classList.contains('mw-heading2'))) {
                hasLanguageHeadings = true;
                if (/İngilizce/i.test(text)) {
                    inEnglishSection = true;
                    continue;
                }
                if (inEnglishSection) break;
                continue;
            }

            if (hasLanguageHeadings && !inEnglishSection) continue;

            if (/^H[34]$/.test(el.tagName) || (el.classList && /mw-heading[34]/.test(el.className))) {
                const cleaned = text.replace(/\[.*?\]/g, '').trim();
                if (/^(Ad|İsim|Fiil|Eylem|Sıfat|Zarf|Belirteç|Edat|İlgeç|Bağlaç|Ünlem|Zamir|Adıl|Özel ad|Kısaltma|Deyim)/i.test(cleaned)) {
                    currentPos = cleaned;
                }
                continue;
            }

            if (el.tagName === 'OL') {
                for (const li of el.querySelectorAll(':scope > li')) {
                    const clone = li.cloneNode(true);
                    for (const nested of clone.querySelectorAll('ul, ol, .nyms, .citation-whole')) {
                        nested.remove();
                    }
                    const defText = clone.textContent.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim();
                    if (!defText) continue;
                    const posHtml = currentPos ? `<span class='pos'>${currentPos}</span>` : '';
                    definitions.push(`${posHtml}<span class='tr_tran'>${defText}</span>`);
                    if (definitions.length >= 12) break;
                }
            }

            if (definitions.length >= 12) break;
        }

        if (definitions.length === 0) return [];

        return [{
            css: this.renderCSS(),
            expression: (data.parse && data.parse.title) ? data.parse.title : word,
            reading: '',
            definitions,
            audios: []
        }];
    }

    renderCSS() {
        return `
            <style>
                span.pos {text-transform:lowercase; font-size:0.85em; margin-right:5px; padding:2px 4px; color:white; background-color:#0d47a1; border-radius:3px;}
                span.tr_tran {color:#0d47a1;}
            </style>`;
    }
}
