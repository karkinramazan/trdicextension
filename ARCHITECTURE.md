# ARCHITECTURE — trdicextension

## Mesaj Zinciri

```mermaid
flowchart LR
    FG["İçerik Betiği (fg/js/frontend.js)"] -->|"odhSendMessage (TO_WORKER)"| SW["Service Worker (bg/js/serviceworker.js)"]
    SW -->|"odhSendMessage (TO_OFFSCREEN)"| OFF["Offscreen Belge (bg/js/offscreen.js)"]
    OFF -->|"postMessage (opaque origin)"| SB["Sandbox Iframe (bg/sandbox/sandbox.js)"]
    SB -->|"eval (yalnızca yerel /dict/*.js beyaz liste)"| DICT["Sözlük Betikleri (src/dict/*.js)"]
    FG -->|"srcdoc iframe (sandbox=allow-scripts)"| FRM["Popup Çerçevesi (fg/js/frame.js)"]
```

## Güvenlik Sınırları
- **Zarf Protokolü (`src/lib/envelope.js`):** Tüm iç mesajlar `odhOk` / `odhFail` zarfıyla taşınır.
- **Uzak Kod Yasağı (`src/bg/sandbox/sandbox.js`):** Yalnızca paketteki `entr_Google`, `builtin_entr_Local` ve `entr_Tureng` betikleri yüklenir; uzak `lib://` betikleri engellenmiştir.
- **HTML Temizleme (`src/lib/sanitize.js`):** DOMPurify ile tüm sözlük HTML çıktıları içerik sayfasına basılmadan temizlenir.
- **Zaman Aşımları (`src/lib/message.js`):** Her iç mesaj ve uzak `fetch` isteği tanımlı zaman aşımıyla sınırlıdır.
