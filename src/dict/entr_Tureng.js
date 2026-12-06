/* global api */
class entr_Tureng {
    constructor(options) {
        this.options = options || {};
        this.maxexample = 2;
        this.word = '';
        this.cache = new Map();
        this.failures = 0;
        this.circuitOpenUntil = 0;
        this.selectors = {
            rows: '#englishResultsTable tr, .searchResultsTable tr',
            cells: 'td',
            link: 'a',
            pos: 'i'
        };
    }

    async displayName() {
        let locale = await api.locale();
        if (locale.indexOf('tr') != -1) return 'Tureng İngilizce<->Türkçe Sözlük';
        return 'Tureng EN<->TR Dictionary';
    }

    setOptions(options) {
        this.options = options || {};
        this.maxexample = this.options.maxexample;
    }

    normalizeWord(word) {
        return String(word || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 100);
    }

    cacheSet(key, value) {
        if (this.cache.has(key)) this.cache.delete(key);
        else if (this.cache.size >= 100) {
            const oldest = this.cache.keys().next().value;
            this.cache.delete(oldest);
        }
        this.cache.set(key, value);
    }

    parseTureng(html, expression) {
        if (!html || typeof html !== 'string') return [];
        let doc;
        try {
            const parser = new DOMParser();
            doc = parser.parseFromString(html, 'text/html');
        } catch {
            return [];
        }

        const rows = doc.querySelectorAll(this.selectors.rows);
        if (!rows || rows.length === 0) return [];

        const T = (node) => (node && node.textContent ? node.textContent.trim() : '');
        const definitions = [];
        const seen = new Set();
        const maxItems = 15;

        for (const row of rows) {
            const cells = row.querySelectorAll(this.selectors.cells);
            if (!cells || cells.length < 4) continue;

            const category = T(cells[1]);
            const sourceLink = cells[2].querySelector(this.selectors.link);
            const targetLink = cells[3].querySelector(this.selectors.link);
            const sourceText = T(sourceLink || cells[2]);
            const targetText = T(targetLink || cells[3]);
            if (!targetText) continue;

            const posNode = cells[2].querySelector(this.selectors.pos) || cells[3].querySelector(this.selectors.pos);
            const pos = T(posNode);

            const key = `${category}|${targetText}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const posHtml = pos ? `<span class='pos'>${pos}</span>` : '';
            const catHtml = category ? `<span class='cat'>[${category}]</span> ` : '';
            const srcHtml = sourceText ? `<span class='src'>${sourceText}</span> → ` : '';
            definitions.push(`${posHtml}${catHtml}${srcHtml}<span class='tr_tran'>${targetText}</span>`);

            if (definitions.length >= maxItems) break;
        }

        if (definitions.length === 0) return [];
        return [{
            css: this.renderCSS(),
            expression: expression || '',
            reading: '',
            definitions,
            audios: []
        }];
    }

    async findTerm(word) {
        this.word = word;
        const normalized = this.normalizeWord(word);
        if (!normalized) return [];

        let results = await this.findTureng(normalized);
        if (results.length > 0) return results;

        const stems = await api.deinflect(normalized) || [];
        for (const stem of stems) {
            const normStem = this.normalizeWord(stem);
            if (normStem && normStem !== normalized) {
                results = await this.findTureng(normStem);
                if (results.length > 0) return results;
            }
        }
        return [];
    }

    async findTureng(word) {
        const normalized = this.normalizeWord(word);
        if (!normalized) return [];

        if (this.cache.has(normalized)) {
            const cached = this.cache.get(normalized);
            this.cacheSet(normalized, cached);
            return cached;
        }

        if (Date.now() < this.circuitOpenUntil) {
            return [];
        }

        const url = 'https://tureng.com/tr/turkce-ingilizce/' + encodeURIComponent(normalized);
        let html = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                html = await api.fetch(url);
                if (html) break;
            } catch {
                html = null;
            }
        }

        if (!html) {
            this.failures++;
            if (this.failures >= 3) {
                this.circuitOpenUntil = Date.now() + 60000;
            }
            return [];
        }

        this.failures = 0;
        const results = this.parseTureng(html, normalized);
        if (results.length > 0) {
            this.cacheSet(normalized, results);
        }
        return results;
    }

    renderCSS() {
        return `
            <style>
                span.pos {text-transform:lowercase; font-size:0.85em; margin-right:5px; padding:1px 4px; color:white; background-color:#0d47a1; border-radius:3px;}
                span.cat {font-size:0.85em; color:#666; margin-right:4px;}
                span.src {color:#444;}
                span.tr_tran {color:#0d47a1; font-weight:500;}
            </style>`;
    }
}
