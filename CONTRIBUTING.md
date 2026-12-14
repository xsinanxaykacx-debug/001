# Katkı Rehberi

Bu belge EXOR deposunda güvenli ve gözden geçirilebilir değişiklik yapmak için asgari iş akışını tanımlar.

## Branch stratejisi

- `main`: kararlı ve birleştirilmiş çalışma dalı.
- Her görev için `feat/kisa-aciklama`, `fix/kisa-aciklama`, `test/kisa-aciklama` veya `docs/kisa-aciklama` biçiminde ayrı branch açın.
- Doğrudan `main` üzerine commit/push yapmayın.
- Yeni branch'i güncel `origin/main` üzerinden oluşturun.

```powershell
git checkout main
git pull --ff-only origin main
git checkout -b docs/ornek-degisiklik
```

## Değişiklik kuralları

1. İstenen kapsam dışındaki dosyaları değiştirmeyin.
2. Çalışan davranışı koruyun; refactor ile özellik değişikliğini aynı PR'da birleştirmeyin.
3. Analiz/iş kurallarını ilgili `dist/js/` katmanında tutun; arayüz sunumunu `ui/` katmanında bırakın.
4. CSV, skor, tarih ve oran işlemlerinde Türkçe biçimleri (ondalık virgül, Türkçe karakterler, farklı skor ayraçları) dikkate alın.
5. Test veya dokümantasyon eklerken mevcut dosyaları ve kullanıcı verilerini silmeyin.
6. Gizli anahtar, kişisel veri veya büyük yerel kayıt/yedek dosyalarını commit etmeyin.

## Test yazma kuralları

- Mevcut test runner'ı kullanın: `node:test` ve `node:assert/strict`.
- Yeni test için yeni bağımlılık eklemeyin.
- Testleri deterministik ve hızlı tutun; ağ, gerçek API, rastgele veri veya gerçek kullanıcı arşivine bağımlı yapmayın.
- Normal durumun yanında boş, hatalı ve sınır girdilerini de test edin.
- Test dosyalarını `tests/<konu>.test.mjs` biçiminde adlandırın.
- PR öncesi tüm testleri çalıştırın:

```powershell
node --test "tests/*.test.mjs"
```

## Pull request süreci

1. Branch'i `origin/main` üzerinden oluşturun.
2. Değişiklikleri küçük ve tek amaca odaklı tutun.
3. Test komutunu çalıştırın; sonuçları PR açıklamasına yazın.
4. Değişen dosyaları, davranış etkisini ve bilinen sınırlamaları açıklayın.
5. PR açın; inceleme ve açık onay olmadan merge etmeyin.
6. Merge öncesinde hedef branch'in güncel olduğunu ve testlerin geçtiğini doğrulayın.

## PR kontrol listesi

- [ ] Değişiklik istenen kapsamla sınırlı.
- [ ] Uygulama davranışı değiştiyse ilgili testler eklendi/güncellendi.
- [ ] `node --test "tests/*.test.mjs"` başarılı.
- [ ] Kullanıcı verileri, yedekler ve `KAYITLAR/` yanlışlıkla eklenmedi.
- [ ] Dokümantasyon güncellendi.
- [ ] PR açıklamasında test sonucu ve riskler belirtildi.