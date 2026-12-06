/* global localizeHtmlPage, loadOptions */

function readSelectValue(el) {
    return el.selectedIndex < 0 ? null : el.value;
}

function setSelectValue(el, value) {
    el.value = value === null ? '' : value;
}

function hideAllGifs() {
    for (const gif of document.querySelectorAll('.gif')) gif.hidden = true;
}

function populateDictionary(dicts) {
    const dict = document.getElementById('dict');
    dict.replaceChildren();
    dicts.forEach(item => dict.append(new Option(item.displayname, item.objectname)));
}

async function onSaveClicked(e) {
    const buttonId = e.currentTarget.id;

    hideAllGifs();
    document.getElementById('gif-load').hidden = false;
    try {
        let optionsOld = await loadOptions();
        let options = structuredClone(optionsOld);

        options.enabled = document.getElementById('enabled').checked;
        options.mouseselection = document.getElementById('mouseselection').checked;
        options.hotkey = readSelectValue(document.getElementById('hotkey'));

        options.dictSelected = readSelectValue(document.getElementById('dict'));
        options.monolingual = readSelectValue(document.getElementById('monolingual'));
        options.maxexample = readSelectValue(document.getElementById('maxexample'));
        const exSourceEl = document.getElementById('example-source');
        if (exSourceEl) options.exampleSource = readSelectValue(exSourceEl);
        const enFallbackEl = document.getElementById('english-only-fallback');
        if (enFallbackEl) options.englishOnlyFallback = enFallbackEl.checked;

        let newOptions = await options_api.optionsChanged(options);
        if (!newOptions) {
            throw new Error('Settings were not confirmed.');
        }

        populateDictionary(newOptions.dictNamelist);
        setSelectValue(document.getElementById('dict'), newOptions.dictSelected);

        const good = document.getElementById('gif-good');
        good.hidden = false;
        good.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 })
            .finished.then(hideAllGifs, hideAllGifs);

        if (buttonId == 'saveclose')
            window.close();
    } catch {
        document.getElementById('gif-fail').hidden = false;
    } finally {
        document.getElementById('gif-load').hidden = true;
    }
}

function onCloseClicked() {
    window.close();
}

async function onReady() {
    localizeHtmlPage();
    let options = await loadOptions();
    document.getElementById('enabled').checked = options.enabled;
    document.getElementById('mouseselection').checked = options.mouseselection;
    setSelectValue(document.getElementById('hotkey'), options.hotkey);

    populateDictionary(options.dictNamelist);
    setSelectValue(document.getElementById('dict'), options.dictSelected);

    setSelectValue(document.getElementById('monolingual'), options.monolingual);
    setSelectValue(document.getElementById('maxexample'), options.maxexample);
    const exSourceEl = document.getElementById('example-source');
    if (exSourceEl) setSelectValue(exSourceEl, options.exampleSource || 'auto');
    const enFallbackEl = document.getElementById('english-only-fallback');
    if (enFallbackEl) enFallbackEl.checked = Boolean(options.englishOnlyFallback);

    document.getElementById('saveload').addEventListener('click', onSaveClicked);
    document.getElementById('saveclose').addEventListener('click', onSaveClicked);
    document.getElementById('close').addEventListener('click', onCloseClicked);
    hideAllGifs();
}

document.addEventListener('DOMContentLoaded', () => onReady());
const options_api = new OptionsAPI();
