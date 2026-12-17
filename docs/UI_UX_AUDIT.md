# EXOR UI/UX Audit — Faz 1

**İncelenen ref:** `main`  
**Denetim türü:** Kaynak kodu statik incelemesi  
**Durum:** İlk bulgular; tarayıcıda görsel/etkileşim testi henüz yapılmadı.  
**Kapsam:** `dist/oran.html`, `dist/css/*.css`, `dist/js/main.js`, `dist/js/ui/animations.js`

## Yönetici özeti

EXOR'un mevcut arayüzü modüler HTML/CSS/JS yapısında. Framework değişikliği veya yeniden yazım gerekmiyor. En yüksek bakım riski, CSS katmanlarının ve aynı bileşenleri hedefleyen tekrar tanımların zamanla birikmiş olması. İlk iyileştirme dalgası görsel tasarımı baştan değiştirmek yerine tasarım tokenlarını tekilleştirmeli, stil sahipliğini netleştirmeli ve etkileşim geri bildirimlerini ölçülü biçimde standartlaştırmalı.

**Kritik sınır:** Arşiv sorguları, Rust API, analiz/filtreleme mantığı, IndexedDB/SQLite erişimi ve veri render akışı bu UI çalışmasının kapsamı dışında tutulmalı.

## Doğrulanmış bulgular

### P1 — CSS cascade/layer yapısı aşırı parçalanmış
- Dosya: `dist/css/tokens.css`, `dist/css/base.css`, `dist/css/dashboard.css` ve diğer stil dosyaları.
- `tokens.css` içinde `@layer r0 ... r559` şeklinde 560 ayrı katman sıralanıyor.
- `base.css` aynı katman isimlendirme sistemini kullanıyor; temel bileşen tanımları daha sonraki katmanlarda yeniden tanımlanıyor.
- Etki: Stil değişikliklerinin hangi tanım tarafından kazanacağını anlamak zorlaşıyor; görsel regresyon riski ve bakım maliyeti artıyor.
- Öneri: İlk PR'da katmanları topluca birleştirme. Önce katman/selector envanteri çıkar; sonra yalnızca aynı bileşene ait ve eşdeğer kuralları küçük gruplar halinde konsolide et.
- Risk: Yüksek. Cascade sırası değişirse sayfalar arası görünüm bozulabilir.
- Test: Ana arşiv, Bülten, Filtreler, Analiz, Analiz Depo ve Oran Keşfi için açık/koyu tema ekran karşılaştırması; computed-style kontrolü.

### P1 — Tema tokenları iki yerde tanımlanıyor
- Dosyalar: `dist/css/tokens.css` ve `dist/oran.html` içindeki `style#exor-komodo-palette`.
- Koyu tema renkleri CSS tokenlarında tanımlanırken HTML içindeki inline style aynı değişkenleri ve bazı bileşen renklerini tekrar tanımlıyor.
- Etki: Tek bir renk/kontrast değişikliğinin birden fazla yerde yapılması gerekebilir; temalar arası tutarsızlık riski doğar.
- Öneri: Önce inline bloktaki her kuralın başka dosyada karşılığı olup olmadığını eşleştir. Eşdeğer kuralları merkezi tema dosyasına taşı; özel bileşen istisnalarını koru.
- Risk: Yüksek. Renk semantiği ve özgül bileşen stilleri kaybolabilir.
- Test: Açık/koyu tema; tablo oran sınıfları; aktif navigasyon; buton durumları; odak halkaları.

### P1 — Animasyon başlangıcı iki harici modülü paralel indiriyor
- Dosya: `dist/js/ui/animations.js`.
- Motion ve Anime.js CDN ESM modülleri `Promise.allSettled` ile yükleniyor. İkisi de opsiyonel olsa da başlangıçta iki ağ isteği ve iki kütüphane maliyeti oluşturuyor.
- Mevcut iyi uygulama: Arşivdeki bütün kayıtlar animasyona sokulmuyor; yalnızca sayfada eklenen görünür tablo satırları gözleniyor. Bu koruma kesinlikle sürmeli.
- Etki: CDN erişimi, ağ gecikmesi ve modül yükü ilk açılışta ek maliyet yaratabilir.
- Öneri: Önce performans ölçümü al. Sonra tek bir animasyon mekanizmasına indirgeme veya mikro etkileşimleri CSS ile çözme seçeneğini değerlendir. Sadece ölçümle gereksiz olduğu kanıtlanırsa kütüphane kaldır.
- Risk: Orta. Görsel geri bildirimlerin davranışı değişebilir.
- Test: Soğuk önbellek ağ izi, Lighthouse/Performance profili, CDN kapalıyken çalışma, reduced-motion.

### P2 — Bileşen stillerinde tekrarlanan selector tanımları var
- Dosyalar: `dashboard.css`, `archive.css`, `rust-archive.css`, `dark.css`, `bulletin.css`.
- Statik taramada örnekler: `.overview-card`, `.archive-audit-card`, `.archive-market-grid`, `.rust-archive-stat`, `.bulletin-group` ve koyu tema tablo başlıkları birden fazla kez tanımlanıyor.
- Etki: Bazı tekrarlar bilinçli breakpoint/variant olabilir; ancak aynı selector'ın tekrar tanımlanması değişikliklerin dağınık olmasına yol açıyor.
- Öneri: Otomatik birleştirme yapma. Her tekrarın medya sorgusu, tema ve durum bağlamını karşılaştır; yalnızca aynı bağlamdaki eşdeğer kuralları birleştir.
- Risk: Orta-yüksek.
- Test: İlgili bileşenlerin masaüstü/tablet/mobil ve açık/koyu tema kontrolleri.

### P2 — Navigasyon için görünür metin ve erişilebilir adlar birlikte yönetiliyor
- Dosya: `dist/oran.html`, `.main-nav`.
- Navigasyon bağlantıları ikon, metin, title, aria-label ve data-nav-label içeriyor. Kullanıcının istediği ikon-hover/metin davranışı korunmalı.
- Etki: Görsel etiket, tooltip ve erişilebilir adların birbirinden kopma riski var.
- Öneri: Görsel metni CSS ile kontrol et; erişilebilir adı DOM'da sürekli mevcut tut. Hover yanında klavye `:focus-visible` ve dokunmatik cihaz davranışını test et. Menü genişliği değişirken layout shift olmamalı.
- Risk: Orta.
- Test: Mouse hover, Tab/Shift+Tab, Enter, dokunmatik ekran, 320–1440 px.

### P2 — Mobil stiller ayrı dosyada ama ana CSS ile aynı bileşenleri yeniden hedefliyor
- Dosyalar: `mobile.css`, `base.css`, `dashboard.css`, `bulletin.css`.
- Mobil dosyası 640 px altında bülten, sonuç tablosu ve analiz kartlarının yerleşimini değiştiriyor; bazı kurallar başka dosyalardaki breakpoint kurallarıyla örtüşüyor.
- Etki: Küçük ekran düzeltmelerinde hangi dosyanın son sözü söylediğini izlemek zorlaşabilir.
- Öneri: Mobil dosyasını kaldırma. Bileşen bazlı breakpoint sahipliği belirle ve aynı breakpoint'teki tekrarları kademeli azalt.
- Risk: Yüksek; mobil tablo düzeni ve bülten toolbar'ı hassas.
- Test: 320, 375, 640, 768, 1024 ve 1440 px.

### P2 — Odak görünürlüğü birden fazla yerde tanımlanıyor
- Dosyalar: `accessibility.css`, `oran.html` inline palette ve temel CSS.
- `accessibility.css` genel `:focus-visible` kuralı tanımlıyor; inline koyu tema bloğu ayrıca buton/input/select/link odaklarını yeniden tanımlıyor.
- Etki: Odak göstergesi bazı bileşenlerde farklı kalınlık/renk/offset gösterebilir.
- Öneri: Tek bir odak sistemi belirle; koyu/açık tema kontrastını koru. `prefers-contrast: more` desteğini bozma.
- Risk: Orta.
- Test: Klavye ile bütün etkileşimli kontroller; yüksek kontrast modu; açık/koyu tema.

### P3 — Temel kontrol boyutları farklı yoğunluklarda
- Dosya: `dist/css/base.css`.
- Select ve küçük butonlar önce 26 px, sonraki katmanda 34/31 px olarak yeniden tanımlanıyor.
- Etki: Bileşenler arasında tıklanabilir alan ve dikey ritim farklılaşabiliyor.
- Öneri: Kontrol yoğunluklarını (compact/standard/touch) token veya sınıf bazında tanımla; her yeri tek ölçüye zorlamadan tutarlı hale getir.
- Risk: Düşük-orta.
- Test: Masaüstü yoğun görünüm ve mobil dokunma hedefleri.

## Ekran bazlı denetim durumu

| Ekran | Kaynakta görülen yapı | Sonraki doğrulama |
|---|---|---|
| Ana Arşiv | `#arsivTablosu`, `#sonucTablosu`, sayfalama, filtre alanları | Tablo performansı, boş/yükleniyor/hata durumları |
| Bülten | `#bulten`, `bulletin.css`, mobil toolbar | Çoklu seçim, toplu analiz ilerlemesi, dar ekran |
| Filtreler | `#filtrePaneli`, accordion/filter grid | Filtre seçimi/temizleme geri bildirimi, klavye |
| Analiz | `#macSonuclari`, dashboard/analysis kartları | Yüklenme, boş sonuç, kart hiyerarşisi |
| Analiz Depo | `#exorAnalysisHistory` | Kayıt yok, kayıt yükleniyor, silme/geri yükleme durumları |
| Oran Keşfi | `#oranKesifView`, selector/detail panel | Arama, seçili oran, sonuç yok ve arşiv hazır durumu |
| Maç Merkezi | Ayrı `.shell` yapısı ve animasyon hedefleri | Navigasyon tutarlılığı, oran butonları ve etkileşim |

## İlk 10 iyileştirme — önerilen sıra

1. Koyu tema tokenlarını tek kaynak haline getirmek.
2. Ana navigasyonun hover/focus/touch davranışını tek standarda bağlamak.
3. Buton, input, select ve kart için standard/compact/touch yoğunluk tokenları tanımlamak.
4. Loading/empty/error/success durumlarını ortak görsel dilde toplamak.
5. CSS selector ve layer envanterini otomatik çıkaran kontrol eklemek.
6. Yalnızca eşdeğer CSS tekrarlarını bileşen bazında konsolide etmek.
7. Animasyon modüllerinin gerçek maliyetini ölçmek ve gereksiz yükü azaltmak.
8. Reduced-motion ve klavye erişilebilirliğini ekran bazında doğrulamak.
9. Mobil breakpoint sahipliğini bileşen bazında netleştirmek.
10. Ekran görüntüsü ve performans regresyon kontrol listesi oluşturmak.

## Güvenli uygulama planı

- İlk uygulama PR'ı: tema tokenlarının tekilleştirilmesi ve navigasyon etkileşim standardı; veri/analiz JS dosyalarına dokunulmaz.
- İkinci PR: ortak form/button/card yoğunlukları ve durum geri bildirimleri.
- Üçüncü PR: ölçüm kanıtına dayalı animasyon ve CSS sadeleştirmesi.
- Her PR öncesi/sonrası ekran karşılaştırması ve mevcut test paketi çalıştırılır.
- Hiçbir PR otomatik olarak main'e merge edilmez.

## Sınırlamalar

Bu rapor GitHub `main` kaynak dosyalarının statik incelemesine dayanır. Tarayıcıda gerçek ekran görüntüsü, Lighthouse, klavye testi ve ağ profili alınmadı. Dolayısıyla performans kazanımı veya görsel kusur iddiaları ölçülmüş sonuç olarak sunulmamaktadır.


## Test altyapısı — ek doğrulama

- `package.json` içinde `npm test` ve `npm run test:coverage` komutları mevcut; test altyapısı Node.js `node:test` ve jsdom kullanıyor.
- `tests/accessibility.test.mjs` navigasyon, focus-visible, yüksek kontrast ve bazı ARIA durumları için kaynak-kodu kontrolleri içeriyor.
- `tests/competition-performance-ui.test.mjs` jsdom üzerinde belirli UI render davranışlarını doğruluyor.
- `.github/workflows/test.yml` Node testlerini ve coverage eşiklerini CI'da çalıştırıyor.
- Bu testler değerlidir ancak gerçek Chromium/Firefox ekran görüntüsü, CSS computed-style, responsive layout veya gerçek etkileşim performansı ölçümü yerine geçmez. Playwright yapılandırması ve browser-based visual regression akışı kökte bulunamadı.
- Sonraki güvenli adım: mevcut Node/jsdom testlerini koruyup, yalnızca ihtiyaç duyulan kritik UI akışları için hafif bir gerçek tarayıcı doğrulaması ekleme seçeneğini değerlendirmek. Yeni bağımlılık eklemeden önce CI maliyeti ve yerel EXOR kullanım şekli dikkate alınmalı.
