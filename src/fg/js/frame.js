/* global filterDictionaryStyles */
function registerAudioLinks() {
    for (const link of document.getElementsByClassName('odh-playaudio')) {
        const trigger = (e) => {
            e.stopPropagation();
            e.preventDefault();
            const nindex = e.currentTarget.getAttribute('data-nindex');
            const dindex = e.currentTarget.getAttribute('data-dindex');
            window.parent.postMessage({ action: 'playAudio', params: { nindex, dindex } }, '*');
        };
        link.addEventListener('click', trigger);
        link.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') trigger(e);
        });
    }
}

function registerSoundLinks() {
    for (const link of document.getElementsByClassName('odh-playsound')) {
        link.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            const sound = e.currentTarget.getAttribute('data-sound');
            if (!/^https?:/i.test(sound || '')) return;
            window.parent.postMessage({ action: 'playSound', params: { sound } }, '*');
        });
    }
}

// "Tek/Çift Dilli" ayarı: tek dilli modda Türkçe örnek çevirilerini gizler.
function registerHiddenClass() {
    const flag = document.getElementById('monolingual');
    if (!flag || flag.textContent.trim() !== '1') return;
    for (const el of document.querySelectorAll('.tr_sent')) {
        el.classList.add('hidden');
    }
}

function registerCloseLinks() {
    for (const btn of document.getElementsByClassName('odh-close')) {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            window.parent.postMessage({ action: 'closePopup', params: {} }, '*');
        });
    }
}

function onDomContentLoaded() {
    // Her adım ayrı korunur: biri hata verse bile diğerleri çalışır.
    for (const step of [filterDictionaryStyles, registerAudioLinks, registerSoundLinks, registerHiddenClass, registerCloseLinks]) {
        try {
            step();
        } catch (error) {
            console.warn('Popup frame step failed:', step.name, error && error.message);
        }
    }
}

function onMouseWheel(e) {
    document.querySelector('html').scrollTop -= e.wheelDeltaY / 3;
    document.querySelector('body').scrollTop -= e.wheelDeltaY / 3;
    e.preventDefault();
}

document.addEventListener('DOMContentLoaded', onDomContentLoaded, false);
window.addEventListener('wheel', onMouseWheel, {passive: false});