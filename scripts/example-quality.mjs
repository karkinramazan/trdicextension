const TR_SPECIFIC_RE = /[ğüşöçıİĞÜŞÖÇ]/;
const SPEAKER_PREFIX_RE = /^[A-Z0-9]{1,8}:\s/;
const STAGE_DIR_RE = /\([^)]{1,30}\)|\[[^\]]{1,30}\]|\*[^*]{1,30}\*/;
const URL_OR_EMAIL_RE = /https?:\/\/|www\.|@/i;

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isQualityPair(en, tr, word = '') {
    if (typeof en !== 'string' || typeof tr !== 'string') return false;
    const e = en.trim();
    const t = tr.trim();

    if (e.length < 30 || e.length > 105) return false;
    if (t.length < 15 || t.length > 140) return false;
    if (!/^[A-Z].*[.!?]$/.test(e)) return false;
    if (!/[.!?]["'”’]?$/.test(t)) return false;

    if (TR_SPECIFIC_RE.test(e)) return false;
    if (SPEAKER_PREFIX_RE.test(e) || SPEAKER_PREFIX_RE.test(t)) return false;
    if (STAGE_DIR_RE.test(e) || STAGE_DIR_RE.test(t)) return false;
    if (URL_OR_EMAIL_RE.test(e) || URL_OR_EMAIL_RE.test(t)) return false;
    if (t.endsWith('-')) return false;

    const words = e.split(/\s+/);
    if (words.length < 6 || words.length > 16) return false;
    if (t.split(/\s+/).length < 3) return false;

    const ratio = t.length / e.length;
    if (ratio < 0.45 || ratio > 2.2) return false;

    if (word && /^[a-z]+$/i.test(word)) {
        const wordRe = new RegExp(`\\b${escapeRegex(word)}\\b`, 'i');
        if (!wordRe.test(e)) return false;
    }

    return true;
}

export function scorePair(en, tr, word = '') {
    const e = en.trim();
    const words = e.split(/\s+/);
    let score = 0;

    if (words.length >= 5 && words.length <= 11) score += 30;
    else if (words.length <= 13) score += 15;

    if (e.length >= 28 && e.length <= 75) score += 20;

    if (word && /^[a-z]+$/i.test(word)) {
        if (new RegExp(`\\b${escapeRegex(word)}\\b`).test(e)) score += 25;
        else if (new RegExp(`\\b${escapeRegex(word)}\\b`, 'i').test(e)) score += 15;
    }

    if (/\d/.test(e)) score -= 15;
    if (/[:;"“”()]/.test(e)) score -= 15;

    // Penalize sentences with many capitalized mid-sentence proper nouns.
    const midCaps = words.slice(1).filter(w => /^[A-Z][a-z]+/.test(w) && w !== 'I').length;
    if (midCaps > 1) score -= midCaps * 8;

    return score;
}

export function normKey(en) {
    return en.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
}
