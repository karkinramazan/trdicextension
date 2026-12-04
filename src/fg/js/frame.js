/* global spell, filterDictionaryStyles */
function getImageSource(id) {
    return document.querySelector(`#${id}`).src;
}

function onDomContentLoaded() {
    filterDictionaryStyles();
    registerAudioLinks();
    registerSoundLinks();
    registerHiddenClass();
    initSpellnTranslation();
}

function onMouseWheel(e) {
    document.querySelector('html').scrollTop -= e.wheelDeltaY / 3;
    document.querySelector('body').scrollTop -= e.wheelDeltaY / 3;
    e.preventDefault();
}

document.addEventListener('DOMContentLoaded', onDomContentLoaded, false);
window.addEventListener('wheel', onMouseWheel, {passive: false});