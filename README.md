R2 UI (Cloudflare R2 Desktop Client)

Kısa notlar
- Electron masaüstü uygulaması
- S3 API ile Cloudflare R2 bağlantısı
- Keytar ile OS Keychain üzerinde şifreli credential saklama
- Yetkiler bucket-özel tokenlarla çalışacak şekilde tasarlandı

Özellikler
- Listeleme (klasör/dosya)
- Yükleme (çoklu seçim destekli)
- Silme
- Klasör oluşturma
- Ayarlar penceresinden hesap bilgilerini 1 kez girip kaydetme

Gereksinimler
- Node.js 18+ (Electron 32)

Çalıştırma
1. `npm install`
2. `npm start`
3. İlk açılışta sağ üst "Ayarlar" ile R2 Account ID, Access Key, Secret Key ve Bucket adını girin.

Notlar
- Endpoint otomatik: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` ve `region: auto` kullanılır.
- `forcePathStyle: true` ayarı ile bucket-özel tokenlarda uyumlu çalışır.
- Kimlik bilgileri OS keychain içinde `r2-ui` servis adı ile saklanır.

