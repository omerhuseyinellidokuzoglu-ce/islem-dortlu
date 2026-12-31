# İşlem Dörtlüsü — Canlıya Alma Rehberi

Bu proje hem statik PWA arayüzünü hem de WebSocket oyun sunucusunu tek bir Node.js servisi olarak çalıştırır.

---

## 1. Ücretsiz Başlangıç: GitHub + Render (Önerilen Test Yayını)

1. Proje klasörünü (`islem-dortlu`) bir **GitHub** reposuna yükleyin (`.gitignore` hazır — `node_modules/` ve `.env` hariç tutulur).
2. [Render](https://render.com) hesabı açıp **New → Blueprint** seçeneğini tıklayın ve GitHub reponuzu seçin.
3. Kökteki `render.yaml` otomatik algılanır (`plan: free`, `healthCheckPath: /health`, `TOKEN_SECRET` otomatik üretilir).
4. **Apply** dedikten ~1–2 dakika sonra size şuna benzer bir adres verilir:
   `https://islem-dortlu.onrender.com`
5. *(Opsiyonel Güvenlik Daraltma)* Render → **Environment** sekmesine şu iki değişkeni ekleyin:
   - `ALLOWED_ORIGINS`: `https://islem-dortlu.onrender.com,https://localhost,capacitor://localhost`
   - `PUBLIC_WS_ORIGIN`: `wss://islem-dortlu.onrender.com`

> **Not:** Render'ın ücretsiz planı 15 dakika trafik olmazsa uyur; ilk açılış ~25–30 sn sürebilir. Sağlık ucu: `/health`.

---

## 2. Docker / Kendi VPS'inizde 7/24 Çalıştırma

```bash
docker build -t islem-dortlu .
docker run -d --name islem-dortlu --restart unless-stopped \
  -p 8765:8765 \
  -e NODE_ENV=production \
  -e HOST=0.0.0.0 \
  -e TRUST_PROXY=1 \
  -e TOKEN_SECRET="$(openssl rand -hex 32)" \
  -e ALLOWED_ORIGINS="https://oyun.alanadiniz.com" \
  -e PUBLIC_WS_ORIGIN="wss://oyun.alanadiniz.com" \
  islem-dortlu
```

TLS (`https://` ve `wss://`) için önüne Caddy, Nginx veya Cloudflare Tunnel koymanız yeterlidir.

---

## 3. Gerçek Telefonlarla Test (PWA)

1. Canlı `https://...` adresini **2–4 farklı telefonda** (Chrome / Safari) açın.
2. Tarayıcı menüsünden **"Ana Ekrana Ekle"** diyerek uygulama gibi tam ekran kullanın.
3. Özel oda kurup **Linki Kopyala / Paylaş** ile diğer telefonları davet edin veya **Hızlı Maç** ile eşleşin.

Canlı adres hazır olduğunda **Aşama 2B (Capacitor Android / iOS)** adımında `wss://...` adresini `<meta name="ws-url">` içine bağlayıp mağaza paketini üretebiliriz.
