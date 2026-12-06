/* global Agent, odhOk, odhFail, odhSendMessage, odhPostMessage, TO_WORKER, TO_OFFSCREEN, ODH_SANDBOX_LOOKUP_TIMEOUT_MS */
// Actions the worker may ask the offscreen document to hand to the sandbox. playAudio is
// deliberately absent: the offscreen plays it locally and never forwards it.
const ODH_SANDBOX_ACTIONS = ['loadScript', 'setScriptsOptions', 'findTerm'];
class ODHOffscreen {
    constructor() {
        this.audios = new Map();
        this.sandboxWindow = document.getElementById('sandbox').contentWindow;
        this.agent = new Agent(this.sandboxWindow);
        // add listener
        chrome.runtime.onMessage.addListener(this.onServiceMessage.bind(this));
        window.addEventListener('message', e => this.onSandboxMessage(e));
    }

    // Resolves true when playback started, false when it could not (decode failure, or a host
    // that refuses requests without a Referer). The caller needs the outcome to fall back to
    // speech synthesis; reporting success unconditionally hid every failed audio request.
    async playAudio(url) {
        for (const audio of this.audios.values()) {
            audio.pause();
        }

        const audio = this.audios.get(url) || new Audio(url);
        audio.currentTime = 0;
        this.audios.set(url, audio);
        try {
            await audio.play();
            return true;
        } catch (error) {
            console.warn('Audio playback failed:', url, error && error.name);
            this.audios.delete(url);
            return false;
        }
    }
    // message exchange for both servicework and sandbox start from here ...

    // message from service worker to sandbox
    onServiceMessage(request, sender, callback) {
        // Only this extension may command the sandbox side; the browser supplies sender.id.
        if (!sender || sender.id !== chrome.runtime.id)
            return;

        const { action, params, target } = request;
        if (target != TO_OFFSCREEN)
            return;

        if (!params)
            return;

        // playAudio ends here: the offscreen document plays it itself, so it is not part of
        // the set that may be forwarded to the sandbox. Checked before that set so the two
        // concerns stay independent.
        if (action == 'playAudio') {
            let { url } = params;
            this.playAudio(url).then(played => callback(
                played ? odhOk(url) : odhFail('handler-error', `Audio playback failed: ${url}`)));
            return true;
        }

        // Everything below is handed to the sandbox, so it must be one of the known actions.
        if (!ODH_SANDBOX_ACTIONS.includes(action))
            return;

        // The listener must return true synchronously to keep the reply channel open, so the
        // answer is delivered from a continuation rather than from an await inside the handler.
        // odhPostMessage always hands back a settled-safe promise: it catches a synchronous
        // throw from the agent and rejects with it, so nothing escapes this chain.
        odhPostMessage(this.agent, action, params,
            action === 'findTerm' ? ODH_SANDBOX_LOOKUP_TIMEOUT_MS : undefined)
            .then(result => callback(odhOk(result)))
            .catch(error => callback(odhFail(error && error.kind ? error.kind : 'network', error)));
        return true;
    }

    // message from sandbox to service worker
    async onSandboxMessage(e) {
        // Trust boundary: everything below this line was posted by the sandbox, whose
        // dictionary scripts are untrusted. Only the pinned window is checked here;
        // authority is decided entirely by the worker's source_action routing, so this
        // relay holds no action list and no state of its own.
        if (e.source !== this.sandboxWindow) return;
        const { action, params } = e.data || {};
        if (!params) return;

        // Replies are Agent business, not bridge traffic: agent.onMessage registered
        // first and already resolved the pending request.
        if (action === 'callback') return;

        try {
            // Only the value crosses this relay: a failed reply becomes a thrown error.
            const result = await odhSendMessage(TO_WORKER, { action, params });
            this.replyToSandbox(odhOk(result), params.callbackId);
        } catch (error) {
            this.replyToSandbox(odhFail(error && error.kind ? error.kind : 'network', error), params.callbackId);
        }
    }

    // Send an RPC reply back to a sandbox-originated request. The id belongs to the
    // sandbox's Agent (it registered it before sending), so no callback is
    // registered here: Agent.postMessage only does that for action != 'callback'.
    replyToSandbox(data, callbackId) {
        this.agent.postMessage('callback', { data, callbackId });
    }
}

window.odhoffscreen = new ODHOffscreen();