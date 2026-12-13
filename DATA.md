# DATA — Yerleşik Sözlük Verisi

## Shard Şeması (`src/bg/data/entr/{a..z,other}.json`)
Her dosya küçük harfli anahtarlardan oluşur:
```json
{
  "apple": {
    "r": "ˈæpl",
    "d": [{ "p": "isim", "t": ["elma"] }],
    "e": [["She picked a fresh red apple from the tall tree.", "Uzun ağaçtan taze kırmızı bir elma kopardı."]]
  }
}
```
- **Çekim Verisi (`src/bg/data/wordforms.json`):** `tools/build_wordforms.py` ile üretilen 140.006 çekim → kök eşlemesi (`3.27 MB`).

## Kalite ve Üretim Hattı (`tools/`)
1. `tools/build_queue.py`: Eksik örneği olan kelimeleri katmanlara (`A/B/C/D`) ayırarak `work/queue.jsonl` üretir.
2. `tools/fetch_tatoeba_examples.py`: OPUS Tatoeba EN-TR arşivinden insan çevirisi cümleleri eşleştirir (0 API anahtarı).
3. `tools/validate.py`: Uzunluk (`30–120` krk, `>=6` kelime), noktalama, başlık kelime eşleşmesi, Türkçe sinyal, yasaklı kelime (`tools/blocklist.txt`) ve benzerlik (`>0.8`) denetiminden geçirir.
4. `tools/merge.py`: `work/backup/` yedeği alarak `src/bg/data/entr/*.json` içine birleştirir ve `tools/check_schema.py` ile doğrular.
5. `tools/repair_defs.py`: Dengesiz parantezli tanımları deterministik olarak birleştirir.

## Elle Eklenen Örnekler
- `work/manual_examples.jsonl`: Tek tek yazılıp kontrol edilen EN-TR çiftleri; şema doğrulamasıyla şardlara uygulanır.

## Veri Kaynakları ve Atıflar
- FreeDict EN-TR, açık kaynak EN-TR sözlük verileri ve Oxford 3000 kelime listesi
- OPUS Tatoeba EN-TR paralel derlemi (CC BY 2.0 FR atfı ile)
