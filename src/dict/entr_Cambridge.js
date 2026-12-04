/* global api */
class entr_Cambridge {
    constructor(options) {
        this.options = options;
        this.maxexample = 2;
        this.word = '';
    }

    async displayName() {
        let locale = await api.locale();
        if (locale.indexOf('tr') != -1) return 'Cambridge İngilizce->Türkçe Sözlük';
        if (locale.indexOf('CN') != -1) return '剑桥英土词典';
        if (locale.indexOf('TW') != -1) return '劍橋英土詞典';
        return 'Cambridge EN->TR Dictionary';
    }

    setOptions(options) {
        this.options = options;
        this.maxexample = options.maxexample;
    }

    async findTerm(word) {
        this.word = word;
        let results = await this.findCambridge(word);
        if (results.length > 0) return results;

        let stems = await api.deinflect(word) || [];
        for (const stem of stems) {
            if (stem && stem !== word) {
                results = await this.findCambridge(stem);
                if (results.length > 0) return results;
            }
        }
        return [];
    }

    async findCambridge(word) {
        let notes = [];
        if (!word) return notes;

        function T(node) {
            if (!node)
                return '';
            else
                return node.innerText.trim();
        }

        let base = 'https://dictionary.cambridge.org/search/english-turkish/direct/?q=';
        let url = base + encodeURIComponent(word);
        let doc = '';
        try {
            let data = await api.fetch(url);
            let parser = new DOMParser();
            doc = parser.parseFromString(data, 'text/html');
        } catch {
            return [];
        }

        let entries = doc.querySelectorAll('.pr .entry-body__el') || [];
        for (const entry of entries) {
            let definitions = [];
            let audios = [];

            let expression = T(entry.querySelector('.headword'));
            if (!expression) continue;

            let reading = '';
            let readings = entry.querySelectorAll('.pron .ipa');
            if (readings && readings.length > 0) {
                let reading_uk = T(readings[0]);
                let reading_us = T(readings[1]);
                reading = (reading_uk || reading_us) ? `UK[${reading_uk}] US[${reading_us}] ` : '';
            }
            let pos = T(entry.querySelector('.posgram'));
            pos = pos ? `<span class='pos'>${pos}</span>` : '';
            let ukAudio = entry.querySelector('.uk.dpron-i source');
            audios[0] = ukAudio ? 'https://dictionary.cambridge.org' + ukAudio.getAttribute('src') : '';
            let usAudio = entry.querySelector('.us.dpron-i source');
            audios[1] = usAudio ? 'https://dictionary.cambridge.org' + usAudio.getAttribute('src') : '';

            let sensbodys = entry.querySelectorAll('.sense-body') || [];
            for (const sensbody of sensbodys) {
                let sensblocks = sensbody.childNodes || [];
                for (const sensblock of sensblocks) {
                    let phrasehead = '';
                    let defblocks = [];
                    if (sensblock.classList && sensblock.classList.contains('phrase-block')) {
                        phrasehead = T(sensblock.querySelector('.phrase-title'));
                        phrasehead = phrasehead ? `<div class="phrasehead">${phrasehead}</div>` : '';
                        defblocks = sensblock.querySelectorAll('.def-block') || [];
                    }
                    if (sensblock.classList && sensblock.classList.contains('def-block')) {
                        defblocks = [sensblock];
                    }
                    if (defblocks.length <= 0) continue;

                    for (const defblock of defblocks) {
                        let eng_tran = T(defblock.querySelector('.ddef_h .def'));
                        let tr_tran = T(defblock.querySelector('.def-body .trans'));
                        if (!eng_tran && !tr_tran) continue;
                        let definition = '';
                        let escaped = expression.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                        let pattern = new RegExp(escaped, 'gi');
                        eng_tran = eng_tran ? `<span class='eng_tran'>${eng_tran.replace(pattern, `<b>${expression}</b>`)}</span>` : '';
                        tr_tran = tr_tran ? `<span class='tr_tran'>${tr_tran}</span>` : '';
                        let tran = `<span class='tran'>${eng_tran}${tr_tran}</span>`;
                        definition += phrasehead ? `${phrasehead}${tran}` : `${pos}${tran}`;

                        let examps = defblock.querySelectorAll('.def-body .examp') || [];
                        if (examps.length > 0 && this.maxexample > 0) {
                            definition += '<ul class="sents">';
                            for (const [index, examp] of examps.entries()) {
                                if (index > this.maxexample - 1) break;
                                let eng_examp = T(examp.querySelector('.eg'));
                                let tr_examp = T(examp.querySelector('.trans'));
                                definition += `<li class='sent'><span class='eng_sent'>${eng_examp.replace(pattern, `<b>${expression}</b>`)}</span><span class='tr_sent'>${tr_examp}</span></li>`;
                            }
                            definition += '</ul>';
                        }
                        if (definition) definitions.push(definition);
                    }
                }
            }
            if (definitions.length === 0) continue;
            let css = this.renderCSS();
            notes.push({
                css,
                expression,
                reading,
                definitions,
                audios
            });
        }
        return notes;
    }

    renderCSS() {
        return `
            <style>
                div.phrasehead{margin: 2px 0;font-weight: bold;}
                span.pos  {text-transform:lowercase; font-size:0.9em; margin-right:5px; padding:2px 4px; color:white; background-color:#0d47a1; border-radius:3px;}
                span.tran {margin:0; padding:0;}
                span.eng_tran {margin-right:5px; padding:0;}
                span.tr_tran {color:#0d47a1; font-weight:500;}
                ul.sents {font-size:0.8em; list-style:square inside; margin:3px 0;padding:5px;background:rgba(13,71,161,0.1); border-radius:5px;}
                li.sent  {margin:0; padding:0;}
                span.eng_sent {margin-right:5px;}
                span.tr_sent {color:#0d47a1;}
            </style>`;
    }
}
