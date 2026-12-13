# BASELINE — trdicextension

Tarih: 2026-12-13

## Sözdizimi ve Sözleşme Testleri
- `src/**/*.js` (`node --check`): **Tüm dosyalar temiz**
- `npm run test:contracts`: **24/24** test geçti (`json.test.cjs` 6/6, `manifest.test.cjs` 16/16, `data-i18n-keys.test.cjs` 2/2)
- `npm run test:unit`: **209/209** test geçti
- `python3 tools/check_schema.py`: **27** shard, **208.333** giriş, **0** hata

## Yüklenen Sözlük Betikleri (`src/dict/`)
- `entr_Google.js` (Google Translate + DictionaryAPI + Tatoeba + yerleşik yedek)
- `builtin_entr_Local.js` (Yerleşik çevrimdışı EN↔TR sözlük)
- `entr_Tureng.js` (Tureng EN↔TR sözlük)

## Yerleşik Çevrimdışı Sözlük (`src/bg/data/entr/{a..z,other}.json`)
- **Toplam madde başı:** `208.333`
- **IPA telaffuzu olan:** `28.944`
- **Örnek cümlesi olan:** `102.666` (`%49.28`)
- **Toplam örnek cümle:** `198.708`
- **Örnek dağılımı:** `0` örnek: `105.667` | `1` örnek: `57.405` | `2` örnek: `10.274` | `3` örnek: `19.193` | `4` örnek: `15.794`
- **Dengesiz parantez içeren tanım parçası:** `629`
- **120 karakterden uzun tanım parçası:** `1.474`
- **Toplam boyut:** `56.10 MB`
- **`src/bg/data/wordforms.json`:** `140.006` çekim eşlemesi (`3.27 MB`)
