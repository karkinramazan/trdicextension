# CHANGELOG

## [1.0.1] - 2026-12-06

### Added
- `exampleSource` (`auto`, `offline-first`, `offline-only`) ve `englishOnlyFallback` seçenekleri eklendi.
- `src/bg/data/wordforms.json` (140.006 çekim eşlemesi, `3.27 MB`) üretildi.
- `tools/` altında sıfır-API-anahtarlı veri hattı (`build_queue.py`, `fetch_tatoeba_examples.py`, `validate.py`, `merge.py`, `repair_defs.py`, `check_schema.py`, `build_wordforms.py`, `package.sh`) eklendi.
- OPUS Tatoeba EN-TR arşivinden **+19.072** kaliteli örnek cümle eklendi (`14.927` kelime).
- Ses butonlarına klavye erişilebilirliği (`role="button"`, `tabindex="0"`, `Enter`/`Space`) eklendi.
- `PRIVACY.md`, `ARCHITECTURE.md`, `DATA.md` ve `BASELINE.md` eklendi.

### Fixed
- `maxexample=0` seçildiğinde örneklerin gizlenmemesi hatası (`entr_Google.js`, `builtin_entr_Local.js`) düzeltildi.
- `entr_Google.js` içinde ham örnek sayısı yerine filtreden/çeviriden geçen örnek sayısına göre doldurma ve paralel yerleşik arama eklendi.
- `entr_Tureng.js` ayrıştırıcısı (`textContent`), 100 girişlik LRU ve 3 hatada 60 sn devre kesici ile sağlamlaştırıldı.
- `src/fg/js/range.js` içindeki `isAlpha` regex hatası (`|` ve `\u00A0` kapsaması) düzeltildi.
- `tools/repair_defs.py` ile **832** girişteki **1.059** parçalanmış parantezli tanım birleştirildi.

### Security & Cleanup
- `src/bg/sandbox/sandbox.js` içindeki uzak `lib://` betik yükleme yolu kaldırıldı; yalnızca paketlenmiş 3 sözlük beyaz listeyle yükleniyor.
- `manifest.json` içine açık `content_security_policy` eklendi; kullanılmayan `spell.js`, `spell.css`, `spell-icons.*`, `sign.js` ve iframe `allow-modals` kaldırıldı.
