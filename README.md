# English ↔ Turkish Dictionary Extension

Chrome Manifest V3 tabanlı, sadeleştirilmiş **İngilizce ↔ Türkçe** tarayıcı sözlük uzantısı.

## Özellikler

- **Çift yönlü çeviri (EN ↔ TR):** Web sayfalarında kelime seçerek veya çift tıklayarak anında anlam, telaffuz ve örnek cümle görüntüleme.
- **Sözlük kaynakları:**
  - `entr_Google`: Google Translate + örnek cümleler ve telaffuz
  - `builtin_entr_Local`: 200.000+ kelimelik çevrimdışı yerel EN ↔ TR sözlük
  - `entr_Tureng`: Tureng İngilizce ↔ Türkçe sözlük
- **Sesli telaffuz:** Başlık kelimesi için çevrimiçi TTS ses oynatma ve çevrimdışı `chrome.tts` / `speechSynthesis` desteği.
- **Türkçe ve İngilizce arayüz:** Tarayıcı diline göre otomatik TR/EN yerelleştirme.

## Kurulum (Geliştirici Modu)

1. Chrome'da `chrome://extensions` adresini açın.
2. Sağ üstten **Geliştirici modu**nu açın.
3. **Paketlenmemiş öğe yükle** butonuna tıklayıp bu projedeki `src/` klasörünü seçin.

## Geliştirme ve Test

```bash
npm run test:contracts
```
