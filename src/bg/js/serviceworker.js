/* global Deinflector, Builtin, loadOptions, saveOptions, ODH_DICTIONARY_FETCH_TIMEOUT_MS, ODH_LOOKUP_INNER_TIMEOUT_MS, setupOffscreenDocument, odhOk, odhFail, odhSendMessage, odhLog, TO_WORKER, TO_OFFSCREEN, TO_FRONTEND */
class ODHServiceworker {
    constructor() {

        this.options = null;
        this.initInFlight = null;
        this.termCache = new Map();
        this.backendReady = null;
        this.resolveBackendReady = null;

        //setup lemmatizer
        this.deinflector = new Deinflector();
        //Setup builtin dictionary data
        this.builtin = new Builtin();
        // NOTE: loadData settles null on failure, so this never rejects.
        this.dataReady = Promise.all([this.deinflector.loadData(), this.builtin.loadData()]);

        // WHY: loaded here, not on demand: a restarted worker must recover without
        // waiting for an announcement or a request (architecture defect 3).
        this.optionsReady = (async () => {
            try {
                let options = await loadOptions();
                // WHY: a save that landed during the read is newer — do not overwrite it.
                if (this.options) return;
                await this.setupOptions(options);
                this.options = options;
            } catch (error) {
                console.error(`Unable to load settings: ${error && error.message}`);
            }
        })();

        chrome.runtime.onMessage.addListener(this.onMessage.bind(this));
        chrome.tabs.onCreated.addListener((tab) => this.onTabReady(tab.id));
        chrome.tabs.onUpdated.addListener(this.onTabReady.bind(this));
        chrome.commands.onCommand.addListener((command) => this.onCommand(command));
    }

    // A freshly created offscreen document starts a new sandbox that announces itself with
    // initBackend; lookups must wait for that, or they hit a sandbox with no dictionaries.
    armBackendReady() {
        this.backendReady = new Promise((resolve) => { this.resolveBackendReady = resolve; });
    }

    // Chrome closes an AUDIO_PLAYBACK offscreen document after ~30s without audio. Without
    // this check every lookup after that fails until the worker itself restarts.
    async ensureBackend() {
        await setupOffscreenDocument('/bg/offscreen.html', () => this.armBackendReady());
        if (this.backendReady) {
            await Promise.race([this.backendReady, new Promise((resolve) => setTimeout(resolve, 5000))]);
        }
    }

    async onCommand(command) {
        if (command != 'enabled') return;
        // WHY: the constructor's read may still be in flight; toggling on null options
        // used to throw and leave the shortcut dead.
        if (!this.options) return;
        this.options.enabled = !this.options.enabled;
        this.setFrontendOptions(this.options);
        try {
            await saveOptions(this.options);
        } catch {
            console.error('Unable to save shortcut settings.');
        }
    }

    onTabReady(tabId) {
        // WHY: a tab can become ready before the constructor's read lands; broadcasting
        // null options used to throw inside the content script's handler. The next tab
        // event carries the configuration.
        if (!this.options) return;
        this.tabInvoke(tabId, {
            action:'setFrontendOptions',
            params: {
                options: this.options
            }
        });
    }

    setFrontendOptions(options) {

        switch (options.enabled) {
            case false:
                chrome.action.setBadgeText({ text: 'off' });
                break;
            case true:
                chrome.action.setBadgeText({ text: '' });
                break;
        }
        this.tabInvokeAll({
            action:'setFrontendOptions',
            params: {
                options
            }
        });
    }

    checkLastError(){
        // NOP
    }

    tabInvokeAll(request) {
        chrome.tabs.query({}, (tabs) => {
            for (let tab of tabs) {
                this.tabInvoke(tab.id, request);
            }
        });
    }

    tabInvoke(tabId, request) {
        const callback = () => this.checkLastError(chrome.runtime.lastError);
        request.target = TO_FRONTEND
        chrome.tabs.sendMessage(tabId, request, callback);
    }

    // Message Hub and Handler start from here ...
    onMessage(request, sender, callback) {
        // Only this extension may drive the worker; the browser supplies sender.id.
        // NOTE: this stays silent on purpose. Replying would confirm the extension's
        // presence to a foreign sender, and there is no legitimate caller to inform.
        if (!sender || sender.id !== chrome.runtime.id)
            return;

        const { action, params, target} = request;

        // Not addressed to this listener: the sender may be waiting on another one.
        if (target != TO_WORKER)
            return;

        // Everything below this line is our own code's request, so it is answered exactly
        // once and a caller can never be left waiting on a channel that will not reply.
        const fail = (kind, detail) => callback(odhFail(kind, detail));

        if (!params || typeof params !== 'object') {
            // WHY: this used to throw on `params.callback = ...`, leaving the channel open.
            fail('unknown', `Missing params for action: ${action}`);
            return true;
        }

        // initBackend is a lifecycle trigger, not part of any source's action surface;
        // it has its own entry, so it is matched before source routing.
        if (action === 'initBackend') {
            params.callback = callback;
            this.initBackend(params);
            return true;
        }

        // Route by the sender's browser-supplied source: the handler name itself is
        // the permission surface (source_action), so no separate matrix is kept.
        const source = senderSource(sender);
        const method = source ? this[source + '_' + action] : undefined;

        if (typeof(method) !== 'function') {
            // Unroutable means this source may not call this action: refuse explicitly
            // instead of leaving the channel open.
            console.warn('UNAUTHORIZED', { source: source || 'unrecognized', action, url: sender.url, tab: Boolean(sender.tab) });
            fail('handler-error', `Action not allowed for source: ${action}`);
            return true;
        }

        params.callback = callback;
        try {
            method.call(this, params);
        } catch (error) {
            console.error('Handler threw:', action, error && error.message);
            fail('handler-error', error);
        }
        return true;
    }

    // sandbox message handler
    async offscreen_Fetch(params) {
        let { url, callback } = params;

        // WHY: the script URL field and the dictionary scripts themselves accept arbitrary
        // text, so this is the first place the extension knows what a URL actually became.
        // Refusing here keeps the extension from being a fetch proxy for anything else.
        // The kind stays 'network' because the caller's situation is the same as any other
        // unusable address — the data cannot be fetched — and the reason is in the message.
        const refusal = odhFetchRefusal(url);
        if (refusal) {
            console.error('Dictionary fetch refused:', odhLog(url, refusal, 'network'));
            callback(odhFail('network', refusal));
            return;
        }

        // WHY: the caller's reply budget (ODH_DEFAULT_REQUEST_TIMEOUT_MS) bounds waiting only;
        // without this shorter, fetch-side deadline a URL that never answers would keep running
        // here long after the caller had already failed with 'timeout'.
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), ODH_DICTIONARY_FETCH_TIMEOUT_MS);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) {
                throw new Error(`Response status: ${response.status}`);
            }

            const text = await response.text();
            callback(odhOk(text));
        } catch (error) {
            // WHY: an abort is this deadline firing, not the network failing; without the
            // branch a dictionary that was merely slow would be flattened into 'network'.
            const kind = (error && error.name === 'AbortError') ? 'timeout' : (error && error.kind ? error.kind : 'network');
            // The dictionary adapter still sees null, but the reason is now classified.
            console.error('Dictionary fetch failed:', odhLog(url, error, kind));
            callback(odhFail(kind, error));
        } finally {
            clearTimeout(timer);
        }
    }

    async offscreen_Deinflect(params) {
        let { word, callback } = params;
        // WHY: a restarted worker's data load may still be running; answering now would
        // read the dataset before it exists.
        await this.dataReady;
        if (!this.deinflector) {
            callback(odhFail('missing-data', 'Deinflector is not loaded'));
            return;
        }
        callback(odhOk(this.deinflector.deinflect(word)));
    }

    async offscreen_getBuiltin(params) {
        let { dict, word, callback } = params;
        if (dict === 'entr') {
            const result = await this.builtin.findShardedTerm(dict, word);
            if (result === undefined) {
                callback(odhFail('missing-data', `Builtin dictionary shard not loaded: ${dict}`));
                return;
            }
            callback(odhOk(result));
            return;
        }
        // WHY: same pending data load as offscreen_Deinflect — the dictionaries may still
        // be parsing.
        await this.dataReady;
        if (!this.builtin || !this.builtin.dicts || !Object.hasOwn(this.builtin.dicts, dict)) {
            // WHY: a failed data load used to make findTerm throw on an undefined dict,
            // which left the request unanswered.
            callback(odhFail('missing-data', `Builtin dictionary not loaded: ${dict}`));
            return;
        }
        callback(odhOk(this.builtin.findTerm(dict, word)));
    }

    async offscreen_getLocale(params) {
        let { callback } = params;
        try {
            callback(odhOk(chrome.i18n.getUILanguage()));
        } catch (error) {
            callback(odhFail('handler-error', error));
        }
    }

    async initBackend(params) {
        // Concurrent announcements must share one initialization: without this, two
        // in-flight calls would both load every dictionary twice, then write the
        // settings twice. The slot is released in finally, so a later sandbox document
        // can still initialize.
        this.initInFlight ??= (async () => {
            try {
                let options = await loadOptions();
                // A sandbox document announces itself here, so this is the fresh-start
                // path: its dictionaries must be (re)built regardless of configuration.
                // WHY: loaded here rather than through the save path, whose reload is
                // conditional on a configuration change.
                await this.setupScripts(options);
                this.options = options;
                await this.setScriptsOptions(this.options);
                await saveOptions(this.options);
            } catch {
                console.error('Unable to initialize settings.');
            } finally {
                this.initInFlight = null;
                if (this.resolveBackendReady) this.resolveBackendReady();
            }
        })();
        await this.initInFlight;
        // The sandbox ignores this reply, but the relay that carries it still reads it, and
        // after the strict change a bare value would be a protocol error there.
        params.callback(odhOk(null));
    }

    // Frontend API
    async frontend_getTranslation(params) {
        let { expression, callback } = params;

        // WHY: a non-string used to throw before the try block and leave the channel open.
        if (typeof expression !== 'string' || !expression) {
            callback(odhFail('unknown', 'Missing expression'));
            return;
        }

        // Fix https://github.com/ninja33/ODH/issues/97
        if (expression.endsWith(".")) {
            expression = expression.slice(0, -1);
        }

        try {
            let result = await this.findTerm(expression);
            callback(odhOk(result));
        } catch (error) {
            // WHY: the action is logged, never the expression. A looked-up term is page content,
            // and a diagnostic line must not carry it.
            console.error('Translation lookup failed:', odhLog('getTranslation', error, error && error.kind));
            callback(odhFail(error && error.kind ? error.kind : 'network', error));
        }
    }

    // Content scripts pull their settings on load; the broadcast alone misses tabs whose
    // script was not injected yet, or a worker that woke up with no options in memory.
    async frontend_getOptions(params) {
        let { callback } = params;
        await this.optionsReady;
        if (!this.options) {
            callback(odhFail('not-ready', 'Options are not loaded'));
            return;
        }
        callback(odhOk(this.options));
    }

    async frontend_playAudio(params) {
        let { url, callback } = params;

        if (typeof url === 'string' && url.startsWith('tts://') && chrome.tts && typeof chrome.tts.speak === 'function') {
            try {
                const text = decodeURIComponent(url.slice(6));
                chrome.tts.stop();
                chrome.tts.speak(text, { lang: 'en-US' });
                callback(odhOk(url));
            } catch (error) {
                callback(odhFail('handler-error', error));
            }
            return;
        }

        try {
            let result = await this.playAudio(url);
            callback(odhOk(result));
        } catch (error) {
            callback(odhFail('handler-error', error));
        }
    }

    // Option page and Browser Action page requests handlers.
    // NOTE: applies only — the caller records this.options as its closing step.
    async setupOptions(options) {
        this.setFrontendOptions(options);
    }

    // NOTE: no flags — loading is the caller's condition, and the caller records
    // this.options. Fixups land in place, on the passed options.
    async setupScripts(options) {
        const ALLOWED = ['entr_Google', 'builtin_entr_Local', 'entr_Tureng'];
        let defaultscripts = ['entr_Google', 'builtin_entr_Local'];
        let newscripts = options.sysscripts || '';
        const scriptsset = Array.from(new Set(
            defaultscripts.concat(newscripts.split(',').filter(x => x).map(x => x.trim()))
        )).filter(name => ALLOWED.includes(name));
        let { loaded, failed } = await this.loadScripts(scriptsset);

        let namelist = loaded.map(x => x.result.objectname);
        if (namelist.length > 0 && !namelist.includes(options.dictSelected)) {
            let reason = failed.some(x => x.name === options.dictSelected) ? 'failed to load' : 'is no longer configured';
            console.info(`Dictionary ${options.dictSelected} ${reason}, switching to ${namelist[0]}`);
            options.dictSelected = namelist[0];
        }
        options.dictNamelist = loaded.map(x => x.result);
        this.termCache.clear();
    }

    async optionsChanged(options) {
        const scriptsChanged = !this.options
            || (this.options.sysscripts != options.sysscripts);
        await this.setupOptions(options);
        if (scriptsChanged) await this.setupScripts(options);
        this.options = options;
        await this.setScriptsOptions(this.options);
        await saveOptions(this.options);
    }

    // Option pages API
    async options_optionsChanged(params) {
        let { options, callback } = params;
        try {
            await this.optionsChanged(options);
        } catch (error) {
            console.error('Unable to save settings.');
            callback(odhFail('handler-error', error));
            return;
        }
        callback(odhOk(this.options));
    }

    // The action popup loads the same options.js/OptionsAPI as the options page.
    async popup_optionsChanged(params) {
        return await this.options_optionsChanged(params);
    }

    // Sandbox API
    async loadScripts(list) {
        const settled = await Promise.allSettled(list.map((name) => this.loadScript(name)));
        return settled.reduce((acc, result, index) => {
            if (result.status === 'fulfilled')
                acc.loaded.push(result.value);
            else
                acc.failed.push({ name: list[index], reason: result.reason });
            return acc;
        }, { loaded: [], failed: [] });
    }

    async loadScript(name) {
        return await odhSendMessage(TO_OFFSCREEN, {action:'loadScript', params:{name}});
    }

    async setScriptsOptions(options) {
        // Keep any legacy credentials out of the dictionary sandbox.
        const scriptOptions = { ...options };
        for (const field of ['id', 'password', 'ankiconnecturl']) {
            delete scriptOptions[field];
        }
        return await odhSendMessage(TO_OFFSCREEN, {action:'setScriptsOptions', params:{options: scriptOptions}});
    }

    async findTerm(expression) {
        const dictKey = (this.options && this.options.dictSelected) ? this.options.dictSelected : '';
        const cacheKey = `${dictKey}:${expression}`;
        if (this.termCache.has(cacheKey)) {
            const cached = this.termCache.get(cacheKey);
            this.termCache.delete(cacheKey);
            this.termCache.set(cacheKey, cached);
            return cached;
        }
        await this.ensureBackend();
        const result = await odhSendMessage(TO_OFFSCREEN, {action:'findTerm', params:{expression}}, ODH_LOOKUP_INNER_TIMEOUT_MS);
        if (Array.isArray(result) && result.length > 0) {
            if (this.termCache.size >= 100) {
                const oldestKey = this.termCache.keys().next().value;
                this.termCache.delete(oldestKey);
            }
            this.termCache.set(cacheKey, result);
        }
        return result;
    }

    async playAudio(url) {
        await this.ensureBackend();
        return await odhSendMessage(TO_OFFSCREEN, {action:'playAudio', params:{url}});
    }
}

// Every dictionary request for remote content passes through offscreen_Fetch, so the set of
// reachable addresses is decided here once. Built-in scripts resolve to
// chrome-extension://<this id>/dict/*.js, which is why that scheme has to stay allowed.
const ODH_FETCH_PROTOCOLS = ['http:', 'https:', 'chrome-extension:'];

// Link-local is where every major cloud publishes instance metadata (169.254.169.254, and
// Tencent Cloud on 169.254.0.23). No dictionary has a legitimate use for it. Loopback and
// private ranges stay reachable so a self-hosted dictionary service still works.
const ODH_LINK_LOCAL = /^169\.254\.\d{1,3}\.\d{1,3}$/;
const ODH_METADATA_HOSTS = ['100.100.100.200', 'metadata.google.internal', 'metadata.tencentyun.com'];

// Returns the refusal reason, or null when the URL may be fetched. Each branch names what
// was refused and why, because the caller only ever sees this message as the reason.
function odhFetchRefusal(url) {
    let parsed;
    try {
        // Resolving against the extension origin is what gives a relative dictionary path
        // ('/dict/x.js') its chrome-extension: scheme instead of failing outright.
        parsed = new URL(url, chrome.runtime.getURL(''));
    } catch (error) {
        return `Not a usable URL: ${String(url)}`;
    }

    if (!ODH_FETCH_PROTOCOLS.includes(parsed.protocol))
        return `Unsupported protocol "${parsed.protocol}": only http, https and this extension's own resources can be fetched`;

    // A built-in script is a resource this extension ships; pointing at another extension's
    // resource is not that, and '//host/x.js' resolves here as a chrome-extension: URL.
    if (parsed.protocol === 'chrome-extension:' && parsed.hostname !== chrome.runtime.id)
        return `Refused another extension's resource: ${parsed.hostname}`;

    // IPv6 is not a supported form anywhere in this project, so it is refused wholesale
    // rather than decoded; that also covers the IPv4-mapped spelling of a blocked IPv4 host.
    if (parsed.hostname.startsWith('['))
        return `Unsupported IPv6 address: ${parsed.hostname} — this extension only handles IPv4 and hostnames`;

    // A trailing dot is the same host to DNS, so strip it before comparing.
    const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
    if (ODH_LINK_LOCAL.test(host) || ODH_METADATA_HOSTS.includes(host))
        return `Refused cloud metadata endpoint: ${host} — instance credentials are never a dictionary source`;

    return null;
}

// The source comes from browser-supplied sender fields, never from message payloads.
// A content script is identified by sender.tab (its url is the host page, which varies
// per site); extension pages by their exact url.
function senderSource(sender) {
    if (!sender || sender.id !== chrome.runtime.id) return null;
    if (sender.tab) return 'frontend';
    switch (sender.url) {
        case chrome.runtime.getURL('bg/offscreen.html'): return 'offscreen';
        case chrome.runtime.getURL('bg/options.html'): return 'options';
        case chrome.runtime.getURL('bg/popup.html'): return 'popup';
        default: return null;
    }
}

importScripts('builtin.js');
importScripts('deinflector.js');
importScripts('utils.js');
importScripts('../../lib/envelope.js');
importScripts('../../lib/message.js');

// WHY: a failed creation must not become an unhandled rejection at worker startup; the
// offscreen document is recreated on demand, so only the reason is logged here.
globalThis.odh_serviceworker = new ODHServiceworker();
odh_serviceworker.ensureBackend().catch(error => {
    console.error('Unable to create the offscreen document:', error && error.message);
});

// Removing the timer was tried and measured; it stays to keep the established behaviour.
const keepAlive = () => setInterval(chrome.runtime.getPlatformInfo, 20e3);
chrome.runtime.onStartup.addListener(keepAlive);
keepAlive();
