/* global api */
class entr_Tureng {
    constructor(options) {
        this.options = options;
        this.maxexample = 2;
        this.word = '';
    }

    async displayName() {
        let locale = await api.locale();
        if (locale.indexOf('tr') != -1) return 'Tureng İngilizce<->Türkçe Sözlük';
        if (locale.indexOf('CN') != -1) return 'Tureng 英土词典';
        if (locale.indexOf('TW') != -1) return 'Tureng 英土詞典';
        return 'Tureng EN<->TR Dictionary';
    }

    setOptions(options) {
        this.options = options;
        this.maxexample = options.maxexample;
    }

    async findTerm(word) {
        this.word = word;
        let results = await this.findTureng(word);
        if (results.length > 0) return results;

        let stems = await api.deinflect(word) || [];
        for (const stem of stems) {
            if (stem && stem !== word) {
                results = await this.findTureng(stem);
                if (results.length > 0) return results;
            }
        }
        return [];
    }

    async findTureng(word) {
        if (!word) return [];

        function T(node) {
            return node ? node.innerText.trim() : '';
        }

        let url = 'https://tureng.com/tr/turkce-ingilizce/' + encodeURIComponent(word);
        let doc = '';
        try {
            let data = await api.fetch(url);
            let parser = new DOMParser();
            doc = parser.parseFromString(data, 'text/html');
        } catch {
            return [];
        }

        let rows = doc.querySelectorAll('#englishResultsTable tr, .searchResultsTable tr');
        if (!rows || rows.length === 0) return [];

        let definitions = [];
        let seen = new Set();
        let maxItems = 15;

        for (const row of rows) {
            let cells = row.querySelectorAll('td');
            if (!cells || cells.length < 4) continue;

            let category = T(cells[1]);
            let sourceLink = cells[2].querySelector('a');
            let targetLink = cells[3].querySelector('a');
            let sourceText = T(sourceLink || cells[2]);
            let targetText = T(targetLink || cells[3]);
            if (!targetText) continue;

            let posNode = cells[2].querySelector('i') || cells[3].querySelector('i');
            let pos = T(posNode);

            let key = `${category}|${targetText}`;
            if (seen.has(key)) continue;
            seen.add(key);

            let posHtml = pos ? `<span class='pos'>${pos}</span>` : '';
            let catHtml = category ? `<span class='cat'>[${category}]</span> ` : '';
            let srcHtml = sourceText ? `<span class='src'>${sourceText}</span> → ` : '';
            definitions.push(`${posHtml}${catHtml}${srcHtml}<span class='tr_tran'>${targetText}</span>`);

            if (definitions.length >= maxItems) break;
        }

        if (definitions.length === 0) return [];

        return [{
            css: this.renderCSS(),
            expression: word,
            reading: '',
            definitions,
            audios: []
        }];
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
