/* global localizeHtmlPage, loadOptions */

function readSelectValue(el) {
    return el.selectedIndex < 0 ? null : el.value;
}

function setSelectValue(el, value) {
    el.value = value === null ? '' : value;
}

function populateDictionary(dicts) {
    const dict = document.getElementById('dict');
    dict.replaceChildren();
    dicts.forEach(item => dict.append(new Option(item.displayname, item.objectname)));
}

function updateStatusDot(enabled) {
    const dot = document.getElementById('status-dot');
    if (dot && dot.classList) dot.classList.toggle('active', Boolean(enabled));
}

async function onOptionChanged() {
    document.getElementById('save-status').textContent = '';
    try {
        let options = await loadOptions();

        options.enabled = document.getElementById('enabled').checked;
        updateStatusDot(options.enabled);
        options.mouseselection = document.getElementById('mouseselection').checked;
        options.hotkey = readSelectValue(document.getElementById('hotkey'));
        options.dictSelected = readSelectValue(document.getElementById('dict'));

        const newOptions = await options_api.optionsChanged(options);
        if (!newOptions) {
            throw new Error('Settings were not confirmed.');
        }
    } catch {
        document.getElementById('save-status').textContent = chrome.i18n.getMessage('msgSaveFailed');
    }
}

function onMoreOptions() {
    if (chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
    } else {
        window.open(chrome.runtime.getURL('bg/options.html'));
    }
}

async function onReady() {
    localizeHtmlPage();
    let options = await loadOptions();
    document.getElementById('enabled').checked = options.enabled;
    updateStatusDot(options.enabled);
    document.getElementById('mouseselection').checked = options.mouseselection;
    setSelectValue(document.getElementById('hotkey'), options.hotkey);
    populateDictionary(options.dictNamelist);
    setSelectValue(document.getElementById('dict'), options.dictSelected);

    document.getElementById('enabled').addEventListener('change', onOptionChanged);
    document.getElementById('mouseselection').addEventListener('change', onOptionChanged);
    document.getElementById('hotkey').addEventListener('change', onOptionChanged);
    document.getElementById('dict').addEventListener('change', onOptionChanged);
    document.getElementById('more').addEventListener('click', onMoreOptions);
}

document.addEventListener('DOMContentLoaded', () => onReady());
const options_api = new OptionsAPI();
