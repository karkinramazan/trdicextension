/* global api */
class entr_MyMemory {
    constructor(options) {
        this.options = options;
        this.maxexample = 2;
        this.word = '';
    }

    async displayName() {
        let locale = await api.locale();
        if (locale.indexOf('tr') != -1) return 'MyMemory İngilizce->Türkçe Sözlük';
        if (locale.indexOf('CN') != -1) return 'MyMemory 英土词典';
        if (locale.indexOf('TW') != -1) return 'MyMemory 英土詞典';
        return 'MyMemory EN->TR Dictionary';
    }

    setOptions(options) {
        this.options = options;
        this.maxexample = options.maxexample;
    }

    async findTerm(word) {
        this.word = word;
        if (!word) return [];

        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|tr`;
        let data;
        try {
            const raw = await api.fetch(url);
            data = JSON.parse(raw);
        } catch {
            return [];
        }

        if (!data || !data.responseData) return [];

        const definitions = [];
        const seen = new Set();

        const mainTrans = (data.responseData.translatedText || '').trim();
        if (mainTrans) {
            seen.add(mainTrans.toLowerCase());
            definitions.push(`<span class='pos'>çeviri</span><span class='tr_tran'>${mainTrans}</span>`);
        }

        if (Array.isArray(data.matches)) {
            for (const match of data.matches) {
                const target = (match && match.translation) ? String(match.translation).trim() : '';
                const source = (match && match.segment) ? String(match.segment).trim() : '';
                if (!target || seen.has(target.toLowerCase())) continue;
                seen.add(target.toLowerCase());

                const srcHtml = (source && source.toLowerCase() !== word.toLowerCase())
                    ? `<span class='src'>${source}</span> → `
                    : '';
                definitions.push(`${srcHtml}<span class='tr_tran'>${target}</span>`);
                if (definitions.length >= 8) break;
            }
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
                span.pos {text-transform:lowercase; font-size:0.85em; margin-right:5px; padding:2px 4px; color:white; background-color:#0d47a1; border-radius:3px;}
                span.src {color:#555;}
                span.tr_tran {color:#0d47a1; font-weight:500;}
            </style>`;
    }
}
