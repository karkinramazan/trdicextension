/* global Popup, rangeFromPoint, TextSourceRange, selectedText, isEmpty, getSentence, isValidElement, sanitizeNote */
// Actions the popup frame may ask the content script to perform.
const ODH_FRAME_ACTIONS = ['playAudio', 'playSound', 'closePopup'];

class ODHFrontend {

    constructor() {
        this.options = null;
        this.point = null;
        this.notes = null;
        this.sentence = null;
        this.audio = new Map();
        this.enabled = true;
        this.mouseselection = true;
        this.activateKey = 16; // shift 16, ctl 17, alt 18
        this.exitKey = 27; // esc 27
        this.maxContext = 1; //max context sentence #
        this.popup = new Popup();
        this.timeout = null;
        this.mousemoved = false;

        window.addEventListener('mousemove', e => this.onMouseMove(e));
        window.addEventListener('mousedown', e => this.onMouseDown(e));
        window.addEventListener('dblclick', e => this.onDoubleClick(e));
        window.addEventListener('keydown', e => this.onKeyDown(e));

        chrome.runtime.onMessage.addListener(this.onMessage.bind(this));
        window.addEventListener('message', e => this.onFrameMessage(e));
        document.addEventListener('selectionchange', e => this.userSelectionChanged(e));
        //window.addEventListener('selectionend', e => this.onSelectionEnd(e));
    }

    onKeyDown(e) {
        if (!this.activateKey)
            return;

        if (!isValidElement())
            return;

        if (this.enabled && this.point !== null && (e.keyCode === this.activateKey || e.charCode === this.activateKey)) {
            const range = rangeFromPoint(this.point);
            if (range == null) return;
            let textSource = new TextSourceRange(range);
            textSource.selectText();
            this.mousemoved = false;
            this.onSelectionEnd(e);
        }

        if (e.keyCode === this.exitKey || e.charCode === this.exitKey)
            this.popup.hide();
    }

    onDoubleClick(e) {
        if (!this.mouseselection)
            return;

        if (!isValidElement())
            return;

        if (this.timeout)
            clearTimeout(this.timeout);
        this.mousemoved = false;
        this.onSelectionEnd(e);
    }

    onMouseDown(_e) {
        this.popup.hide();
    }

    onMouseMove(e) {
        this.mousemoved = true;
        this.point = {
            x: e.clientX,
            y: e.clientY,
        };
    }

    userSelectionChanged(e) {

        if (!this.enabled || !this.mousemoved || !this.mouseselection) return;

        if (this.timeout) {
            clearTimeout(this.timeout);
        }

        // wait 500 ms after the last selection change event
        this.timeout = setTimeout(() => {
            this.onSelectionEnd(e);
        }, 500);
    }

    async onSelectionEnd(_e) {

        if (!this.enabled)
            return;

        if (!isValidElement())
            return;

        // reset selection timeout
        this.timeout = null;
        const expression = selectedText();
        if (isEmpty(expression)) return;

        let result = await frontend_api.getTranslation(expression);
        if (result == null || result.length == 0) return;
        this.notes = this.buildNote(result);
        // WHY: point stays null when the lookup starts before any mouse move.
        const point = this.point || { x: 0, y: 0 };
        this.popup.showNextTo({ x: point.x, y: point.y, }, await this.renderPopup(this.notes));

    }

    onMessage(request, sender, callback) {
        const { action, params, target } = request;
        if (target != TO_FRONTEND)
            return;

        const method = this['api_' + action];

        if (typeof(method) === 'function') {
            params.callback = callback;
            method.call(this, params);
            return true;
        }
    }

    api_setFrontendOptions(params) {
        let { options, callback } = params;
        this.options = options;
        this.enabled = options.enabled;
        this.mouseselection = options.mouseselection;
        this.activateKey = Number(this.options.hotkey);
        this.maxContext = Number(this.options.maxcontext || 1);
        callback();
    }

    onFrameMessage(e) {
        // Accept a message only when it is a browser-dispatched event, it came from the
        // pinned popup frame, and it names an action we expose. isTrusted separates the
        // cases that source and origin cannot: postMessage carries the flag, an event a
        // script dispatches on its own window does not, so requiring it keeps the action
        // list reachable from the frame's own postMessage calls.
        const iframe = this.popup.popup;
        if (!iframe || !e.isTrusted || e.source !== iframe.contentWindow || !ODH_FRAME_ACTIONS.includes(e.data?.action))
            return;

        const { action, params } = e.data;
        const method = this['api_' + action];
        if (typeof(method) === 'function') {
            method.call(this, params);
        }
    }

    api_closePopup() {
        if (this.popup && typeof this.popup.hide === 'function') {
            this.popup.hide();
        }
    }

    speakText(text) {
        if (!text || typeof window.speechSynthesis === 'undefined') return;
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        window.speechSynthesis.speak(utter);
    }

    async api_playAudio(params) {
        let { nindex, dindex } = params;
        let note = this.notes && this.notes[nindex];
        let url = note && note.audios ? note.audios[dindex] : '';
        if (!url) {
            this.speakText(note && note.expression);
            return;
        }
        try {
            const res = await frontend_api.playAudio(url);
            // null = the remote audio (or tts) failed: fall back to the browser's voice.
            if (res === null) {
                this.speakText(url.startsWith('tts://')
                    ? decodeURIComponent(url.slice(6))
                    : (note && note.expression));
            }
        } catch {
            this.speakText(note && note.expression);
        }
    }

    api_playSound(params) {
        let url = params.sound;

        for (const audio of this.audio.values()) {
            audio.pause();
        }

        const audio = this.audio.get(url) || new Audio(url);
        audio.currentTime = 0;
        // WHY: play() returns a promise that rejects when the source cannot be played — an
        // undecodable file, or a host that only answers requests carrying a Referer, which
        // scripts cannot set. Report the URL instead of leaving the rejection unhandled.
        audio.play().catch((error) => console.warn('Sound playback failed:', url, error && error.name));

        this.audio.set(url, audio);
    }

    buildNote(result) {
        //get 1 sentence around the expression.
        const expression = selectedText();
        const sentence = getSentence(this.maxContext);
        this.sentence = sentence;
        let tmpl = {
            css: '',
            expression,
            reading: '',
            extrainfo: '',
            definitions: '',
            sentence,
            url: '',
            audios: [],
        };

        //if 'result' is array with notes.
        if (Array.isArray(result)) {
            for (const item of result) {
                // NOTE: every falsy value falls back to the template; do not switch to ??.
                for (const key of Object.keys(tmpl)) {
                    item[key] = item[key] ? item[key] : tmpl[key];
                }
                sanitizeNote(item);
            }
            return result;
        } else { // if 'result' is simple string, then return standard template.
            tmpl['definitions'] = [].concat(result);
            return [sanitizeNote(tmpl)];
        }

    }

    async renderPopup(notes) {
        let content = '';

        for (const [nindex, note] of notes.entries()) {
            content += note.css + '<div class="odh-note">';
            let audiosegment = '';
            if (note.audios) {
                for (const [dindex, audio] of note.audios.entries()) {
                    if (audio) {
                        audiosegment += `<button type="button" class="odh-playaudio" aria-label="Telaffuzu dinle" title="Telaffuzu dinle" data-odh-control="audio" data-nindex="${nindex}" data-dindex="${dindex}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg></button>`;
                    }
                }
            }
            const closeBtn = nindex === 0 ? '<button type="button" class="odh-close" aria-label="Kapat" title="Kapat">×</button>' : '';
            content += `
                <div class="odh-headsection">
                    <span class="odh-audios">${audiosegment}${closeBtn}</span>
                    <span class="odh-expression">${note.expression}</span>
                    <span class="odh-reading">${note.reading}</span>
                    <span class="odh-extra">${note.extrainfo}</span>
                </div>`;
            for (const definition of note.definitions) {
                content += `<div class="odh-definition">${definition}</div>`;
            }
            content += '</div>';
        }
        return this.popupHeader() + content + this.popupFooter();
    }

    popupHeader() {
        let root = chrome.runtime.getURL('/');
        return `
        <html lang="en">
            <head><meta charset="UTF-8"><title></title>
                <link rel="stylesheet" href="${root+'fg/css/frame.css'}">
            </head>
            <body>
            <div class="odh-notes">`;
    }

    popupFooter() {
        let root = chrome.runtime.getURL('/');
        let monolingual = this.options ? (this.options.monolingual == '1' ? 1 : 0) : 0;

        return `
            </div>
            <div class="icons hidden">
                <img id="play" src="${root+'fg/img/play.png'}"/>
                <div id="context">${this.sentence}</div>
                <div id="monolingual">${monolingual}</div>
            </div>
            <script src="${root+'fg/js/frame_style.js'}"></script>
            <script src="${root+'fg/js/frame.js'}"></script>
            </body>
        </html>`;
    }
}

window.odh_frontend = new ODHFrontend();
window.frontend_api = new FrontendAPI();
// Pull the settings once on load; the worker's broadcast can miss this tab.
window.frontend_api.getOptions().then((options) => {
    if (options) window.odh_frontend.api_setFrontendOptions({ options, callback() {} });
});