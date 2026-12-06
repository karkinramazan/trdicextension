# BASELINE — trdicextension

Tarih: 2026-12-06

## Sözdizimi ve Sözleşme Testleri
- `src/**/*.js` (`node --check`): **Tüm dosyalar temiz**
- `npm run test:contracts`: **24/24** test geçti (`json.test.cjs` 6/6, `manifest.test.cjs` 16/16, `data-i18n-keys.test.cjs` 2/2)

## Yüklenen Sözlük Betikleri (`src/dict/`)
- `entr_Google.js` (Google Translate + DictionaryAPI + Tatoeba + yerleşik yedek)
- `builtin_entr_Local.js` (Yerleşik çevrimdışı EN↔TR sözlük)
- `entr_Tureng.js` (Tureng EN↔TR sözlük)

## Yerleşik Çevrimdışı Sözlük (`src/bg/data/entr/{a..z,other}.json`)
- **Toplam madde başı:** `208.333`
- **IPA telaffuzu olan:** `28.944`
- **Örnek cümlesi olan:** `43.301` (`%20.8`)
- **Toplam örnek cümle:** `87.783`
- **Örnek dağılımı:** `0` örnek: `165.032` | `1` örnek: `15.218` | `2` örnek: `11.684` | `3` örnek: `16.399` | `4` örnek: `0`
- **Dengesiz parantez içeren tanım parçası:** `2.331`
- **120 karakterden uzun tanım parçası:** `1.464`
- **Toplam boyut:** `36.43 MB`
- **`src/bg/data/wordforms.json`:** Yok
