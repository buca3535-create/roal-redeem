# RoAl Redeem

## Yerel çalıştırma
1. Bilgisayarına Node.js LTS kur: https://nodejs.org/
2. Bu klasörde terminal/CMD aç.
3. Yönetici şifresi belirleyerek sunucuyu başlat:

Windows PowerShell:
```powershell
$env:ADMIN_PASSWORD="BURAYA_UZUN_BIR_SIFRE_YAZ"
node server.js
```

macOS/Linux:
```bash
ADMIN_PASSWORD="BURAYA_UZUN_BIR_SIFRE_YAZ" node server.js
```

4. Site: http://localhost:3000
5. Yönetici paneli: http://localhost:3000/admin

## Nasıl kullanılır?
- Admin paneline yönetici şifrenle giriş yap.
- Ödül açıklamasını yazıp KEY oluştur.
- Oluşan KEY'i kazanana gönder.
- KEY yalnızca ilk başarılı kullanımda ödülü verir.
- Kullanılmış KEY'leri panelden görebilir veya silebilirsin.

## Önemli yayınlama notları
Bu proje gerçek sunucu mantığıyla çalışır; tarayıcı localStorage'ına güvenmez. İnternete açmadan önce:
- HTTPS kullanan bir Node.js hosting sağlayıcısına dağıt.
- `ADMIN_PASSWORD` değerini hosting panelinin gizli environment variable bölümüne ekle; koda yazma.
- `data.json` dosyasının kalıcı diskte tutulduğunu doğrula. Geçici dosya sistemli hostingde veriler yeniden başlatmada silinebilir; o durumda kalıcı veritabanı (ör. PostgreSQL) bağla.
- Herkese açık kullanımdan önce giriş denemesi sınırı, CSRF koruması ve yedekleme ekle.
- Yönetici şifreni kimseyle paylaşma.

Bu başlangıç sürümü tek sunuculu küçük projeler içindir; yüksek trafik veya birden fazla sunucu örneği için veritabanı ve merkezi oturum deposu kullanılmalıdır.
