function sanitizeOptions(options) {
    const defaults = {
        enabled: true,
        mouseselection: true,
        hotkey: '16', // 0:off , 16:shift, 17:ctrl, 18:alt
        maxexample: '4',
        monolingual: '0', // 0: bilingual 1: monolingual
        exampleSource: 'auto', // auto | offline-first | offline-only
        englishOnlyFallback: false,

        sysscripts: 'entr_Google,builtin_entr_Local,entr_Tureng',

        dictSelected: '',
        dictNamelist: [],
    };

    for (const key of Object.keys(defaults)) {
        if (!Object.hasOwn(options, key)) {
            options[key] = defaults[key];
        }
    }
    return options;
}


async function loadOptions() {
    return new Promise((resolve, reject) => {
        chrome.storage.local.get(null, (options) => {
            const error = chrome.runtime.lastError;
            if (error) {
                reject(new Error(error.message));
                return;
            }
            resolve(sanitizeOptions(options));
        });
    });
}

async function saveOptions(options) {
    return new Promise((resolve, reject) => {
        chrome.storage.local.set(sanitizeOptions(options), () => {
            const error = chrome.runtime.lastError;
            if (error) {
                reject(new Error(error.message));
                return;
            }
            resolve();
        });
    });
}

function localizeHtmlPage() {
    for (const el of document.querySelectorAll('[data-i18n]')) {
        el.textContent = chrome.i18n.getMessage(el.getAttribute('data-i18n'));
    }
}

let creating; // A global promise to avoid concurrency issues
// Returns true when this call created the document. `onCreating` runs right before creation,
// so the caller can arm a "backend ready" promise before the new sandbox announces itself.
async function setupOffscreenDocument(path, onCreating) {
    const offscreenUrl = chrome.runtime.getURL(path);
    const existingContexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl]
    });

    if (existingContexts.length > 0) {
        return false;
    }

    if (creating) {
        await creating;
        return false;
    }

    if (typeof onCreating === 'function') onCreating();
    creating = chrome.offscreen.createDocument({
        url: path,
        // AUDIO_PLAYBACK documents are closed by Chrome after ~30s without audio, so the
        // worker must re-check (ensureBackend) before every lookup instead of assuming
        // the document created at startup is still alive.
        reasons: ['AUDIO_PLAYBACK', 'IFRAME_SCRIPTING'],
        justification: 'ODH hosts its dictionary sandbox iframe and plays audio in this document.',
    });
    try {
        await creating;
    } finally {
        creating = null;
    }
    return true;
}
