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


---

# İkinci Denetim — Kullanıcı Bulgularıyla Karşılaştırma

**Karşılaştırılan ref:** `main` (statik kaynak incelemesi)  
**Amaç:** Kullanıcı tarafından sağlanan 14 kod bulgusunun güncel dosya ve satırlarıyla doğrulanması.  
**Önemli:** Aşağıdaki öncelikler yeniden kalibre edilmiştir. P0 yalnızca uygulamanın temel kullanımını veya kritik erişilebilirlik akışını engelleyen doğrulanmış sorunlar için kullanılmalıdır. Bu turda P0 seviyesinde doğrulanmış bir engelleyici bulunmadı.

## Bulguların doğrulama özeti

| # | Sonuç | Güncel konum | Yeniden değerlendirilen öncelik |
|---:|---|---|---|
| 1 | Doğrulandı | `dist/js/main.js:38-45, 161-162` | P2 |
| 2 | Mesaj mevcut; encoding bozuk değil | `dist/js/ui/animations.js:105` | P3 / bilgi |
| 3 | Düzeltilmiş | `dist/js/mackolik/bulletin.js:1-2` | Kapandı |
| 4 | Doğrulandı | `dist/oran.html:169` | P1 |
| 5 | Kısmen tamam | `dist/css/bulletin.css:331-345` | P3 |
| 6 | Palet tekilleştirilmemiş | `dist/css/odds-explorer.css:1,46-60`; `dist/css/oran-kesif-embed.css:1-2,47-61` | P2 |
| 7 | Çakışma kanıtlanmadı | `dist/css/mobile.css:50` | Doğrulama gerekli |
| 8 | Güncel kaynakta çakışma görünmüyor | `dist/css/base.css:152`; `components.css` içinde r39 yok | Kapandı / tekrar kontrol |
| 9 | Güncel kaynakta çakışma görünmüyor | `dist/css/dashboard.css:157-165`; `market-cards.css` içinde r193-r195 yok | Kapandı |
| 10 | Doğrulandı | `dist/js/ui/animations.js:11-15` | P2 |
| 11 | Doğrulandı | `dist/js/ui/animations.js:11` | İyi uygulama |
| 12 | Doğrulandı | `dist/js/ui/progress.js:82-98` | İyi uygulama |
| 13 | Doğrulandı | `dist/js/data/rust-archive.js:294-350` | İyi uygulama |
| 14 | Doğrulandı | `dist/js/ui/charts.js:7`; `dist/css/charts.css:14` | İyi uygulama |

## Ayrıntılı bulgular — 7 maddelik şablon

### 1. Merkezi `window.EXOR` global köprüsü

- **Dosya/kod:** `dist/js/main.js:38-45` ve `161-165`; ayrıca `dist/js/mackolik/bulletin.js:575, 599, 652`.
- **Mevcut durum:** `window.EXOR` birden fazla aşamada oluşturuluyor ve modüller bu global nesne üzerinden `stats` ve `mlModel` gibi bağımlılıklara erişiyor. Örneğin toplu analiz Wilson fonksiyonunu `window.EXOR.stats` üzerinden çağırıyor.
- **Kullanıcı etkisi:** Doğrudan ekranda hata oluşturduğu doğrulanmadı. Ancak modül yükleme sırası veya global nesnenin eksik kurulması halinde toplu analiz gibi akışlarda hata riski var.
- **Önerilen çözüm:** Tek PR'da tüm global köprüyü kaldırma. Önce `stats`, `mlModel` ve diğer bağımlılıkları kullanan modüllere açık ES import'ları ekle; klasik inline handler'lar için kalan global fonksiyonları ayrı bir uyumluluk katmanında tut.
- **Öncelik:** P2 — mimari bakım ve test izolasyonu.
- **Regresyon riski:** Yüksek — çok sayıda modül ve HTML handler etkilenebilir.
- **Doğrulama:** Toplu analiz, tekli analiz, tema değiştirme, arşiv yükleme ve modül import testleri; `window.EXOR` referanslarının kademeli azaltıldığını gösteren statik tarama.

### 2. Animasyon başlangıç mesajı ve encoding

- **Dosya/kod:** `dist/js/ui/animations.js:105`.
- **Mevcut durum:** `console.info("[EXOR] Animasyon katmanı hazır", ...)` mesajı mevcut ve kaynak çıktısında Türkçe karakterler düzgün. Bu satır için bozuk encoding bulgusu doğrulanmadı.
- **Kullanıcı etkisi:** Konsol mesajı kullanıcı arayüzüne yansımıyor; işlevsel etki yok.
- **Önerilen çözüm:** Mesajı değiştirmek gerekmiyor. İstenirse production log seviyesi politikası kapsamında bilgi logları ayrıca değerlendirilebilir.
- **Öncelik:** P3 / bilgi.
- **Regresyon riski:** Düşük.
- **Doğrulama:** Dosyanın UTF-8 kaydedildiğini ve tarayıcı konsolunda mesajın tek sefer yazıldığını kontrol et.

### 3. Bülten modülünde eksik import iddiası

- **Dosya/kod:** `dist/js/mackolik/bulletin.js:1-2`.
- **Mevcut durum:** `exorAnalizTopluGecmisineEkle`, `render-history.js` dosyasından; `firoMarketTone` ve `firoProbabilityTone`, `render-cards.js` dosyasından açıkça import ediliyor. Verilen eksik-import iddiası güncel `main` için geçerli değil.
- **Kullanıcı etkisi:** Bu iki sembol açısından global scope kaynaklı hata beklenmiyor.
- **Önerilen çözüm:** Değişiklik yapma; import'ları koru.
- **Öncelik:** Kapandı.
- **Regresyon riski:** Değişiklik yapılmadığı için yok.
- **Doğrulama:** Bülten toplu analiz ve öneri kartı testleri.

### 4. Tema düğmesindeki inline handler

- **Dosya/kod:** `dist/oran.html:169`; `dist/js/main.js:44-45` tema fonksiyonu global olarak dışa açılıyor.
- **Mevcut durum:** `#themeToggle` hâlâ `onclick="temaDegistir()"` kullanıyor.
- **Kullanıcı etkisi:** Katı Content Security Policy altında inline event handler engellenebilir; ayrıca davranış HTML ile JS arasında dağılmış durumda.
- **Önerilen çözüm:** `main.js` içinde DOM hazır olduğunda `document.getElementById("themeToggle")?.addEventListener("click", uiTheme.temaDegistir)` bağla; HTML'den `onclick` kaldır. Tema fonksiyonunun başka klasik handler'lar tarafından kullanılıp kullanılmadığını ayrıca kontrol et.
- **Öncelik:** P1 — CSP ve olay bağlama tutarlılığı.
- **Regresyon riski:** Orta — tema değiştirme ve ilk yükleme davranışı etkilenebilir.
- **Doğrulama:** Açık/koyu tema geçişi, klavye ile Enter/Space, sayfa yenileme sonrası tema kalıcılığı ve CSP inline-script engel testi.

### 5. Bülten duraklatıldı rozeti

- **Dosya/kod:** `dist/css/bulletin.css:331-345`.
- **Mevcut durum:** `.is-paused` durumunda yazı ve kenarlık `--danger` rengine geçiyor; içteki nokta da kırmızıya dönüyor. Yani renk geri bildirimi mevcut, ancak ayrı ikon veya daha açıklayıcı durum metni bulunup bulunmadığı JS/HTML durumu ile birlikte kontrol edilmeli.
- **Kullanıcı etkisi:** Renkleri ayırt etmekte zorlanan kullanıcılar duraklatılmış durumu yalnızca renkten anlamayabilir.
- **Önerilen çözüm:** Rozet metnini duruma göre açıkça “Güncelleme duraklatıldı” yap; noktanın yanına küçük duraklatma simgesi veya metin tabanlı durum ekle. Yalnızca renk eklemekle yetinme.
- **Öncelik:** P3 — durum anlaşılabilirliği.
- **Regresyon riski:** Düşük-orta.
- **Doğrulama:** Canlı/duraklatılmış geçişi, ekran okuyucu metni, renk körlüğü simülasyonu ve dar ekran.

### 6. Oran Keşfi palet tutarlılığı

- **Dosya/kod:** `dist/css/odds-explorer.css:1, 46-60`; `dist/css/oran-kesif-embed.css:1-2, 47-61`.
- **Mevcut durum:** Bağımsız ve gömülü görünümde benzer renk değişkenleri tekrar tanımlanıyor. İlk tanımlarda koyu arka plan `#0D0D0D` ve panel `#121212`; dosyaların ilerleyen bölümlerinde ek `:root` blokları da bulunuyor. Gömülü görünüm ayrıca kendi kapsamlı değişken setini tanımlıyor. “Palet birleştirildi” iddiası tek kaynaklı token mimarisi anlamına gelmiyor.
- **Kullanıcı etkisi:** Bir görünümde yapılan renk/kontrast iyileştirmesi diğerine yansımayabilir.
- **Önerilen çözüm:** Ortak token dosyasını her iki sayfada da yükle; bağımsız sayfa için `:root`, gömülü görünüm için yalnızca kapsamlı tema eşlemesi kullan. Önce değişken eşleşme tablosu çıkar, ardından sabit renkleri tokenlara taşı.
- **Öncelik:** P2 — görsel tutarlılık ve bakım.
- **Regresyon riski:** Orta-yüksek — iki görünümün mevcut kontrastı farklılaşabilir.
- **Doğrulama:** Bağımsız ve gömülü Oran Keşfi'ni yan yana; tüm kartlar, seçili oran, boş durum ve mobil breakpoint'lerde karşılaştır.

### 7. Mobil sayfalama hizalaması

- **Dosya/kod:** `dist/css/mobile.css:50`.
- **Mevcut durum:** Mobil kuralı `#sayfalama` için `justify-content: center` tanımlıyor. Bu tek başına çakışma kanıtı değildir; `base.css` içinde aynı seçiciye ait karşıt bir `space-between` kuralı bu turda bulunamadı.
- **Kullanıcı etkisi:** Sayfalama kontrolleri mobilde ortalanır; ancak HTML çocuklarının sayısı ve gizlenen butonlar nedeniyle gerçek yerleşim tarayıcıda kontrol edilmelidir.
- **Önerilen çözüm:** Kod değişikliği yapmadan önce 320/375/640 px ekranlarda computed style ve gerçek buton yerleşimini ölç. Bir çakışma görülürse yalnızca ilgili breakpoint kuralını düzelt.
- **Öncelik:** P3 — görsel doğrulama.
- **Regresyon riski:** Düşük.
- **Doğrulama:** Mobil sonuç kartları, sayfalama metni, önceki/sonraki butonlarının görünürlüğü ve yatay taşma.

### 8. CSS r39 katman çakışması

- **Dosya/kod:** `dist/css/base.css:152`; `dist/css/components.css`.
- **Mevcut durum:** `base.css` içinde `@layer r39` mevcut; güncel `components.css` içinde `@layer r39` bulunmadı. Dolayısıyla aynı isimli katman çakışması iddiası güncel kaynakta doğrulanmadı.
- **Kullanıcı etkisi:** Şu anki dosya çiftinde belirtilen çakışmadan kaynaklanan görünür sorun beklenmiyor.
- **Önerilen çözüm:** Değişiklik yapma; katman envanteri kontrolünü CI veya statik denetim olarak eklemeyi değerlendir.
- **Öncelik:** Kapandı / tekrar kontrol.
- **Regresyon riski:** Düşük.
- **Doğrulama:** CSS kaynaklarında katman isimleri taraması ve select computed-style kontrolü.

### 9. dashboard.css / market-cards.css r193-r195 katman çakışması

- **Dosya/kod:** `dist/css/dashboard.css:157-165`; `dist/css/market-cards.css`.
- **Mevcut durum:** `dashboard.css` r193, r194 ve r195 katmanlarını kullanıyor; güncel `market-cards.css` içinde bu katman numaraları bulunmadı. Verilen çakışma güncel kaynakta doğrulanmadı.
- **Kullanıcı etkisi:** İki dosya arasında belirtilen katman adı çakışması görünmüyor.
- **Önerilen çözüm:** Değişiklik yapma; gereksiz katman numarası çakışmalarını otomatik taramayla önle.
- **Öncelik:** Kapandı.
- **Regresyon riski:** Düşük.
- **Doğrulama:** Katman isimlerinin dosyalar arası benzersizliği ve analiz kartı renkleri.

### 10. Animasyon CDN bağımlılığı

- **Dosya/kod:** `dist/js/ui/animations.js:11-15`, ayrıca Motion ve Anime kullanımları yaklaşık 32, 57 ve 92. satırlarda.
- **Mevcut durum:** Motion ve Anime.js ESM modülleri jsDelivr CDN üzerinden dinamik import ediliyor. Offline veya CDN erişimi olmayan kurulumda bu animasyonlar yüklenemeyebilir; uygulamanın ana analiz işlevlerinin bu kütüphanelere bağlı olduğu gösterilmedi.
- **Kullanıcı etkisi:** İnternet/CDN erişimi olmayan yerel kullanımda animasyon geri bildirimleri devre dışı kalabilir; temel arşiv işlevinin etkilenmesi beklenmemeli.
- **Önerilen çözüm:** Önce gerçek kullanım yüzeyini belirle. Basit opacity/transform efektlerini CSS'e taşı; kalan karmaşık animasyon için tek kütüphaneyi yerel vendor dosyası olarak paketlemeyi değerlendir. İki kütüphaneyi birden vendor'lamak gereksiz yük oluşturabilir.
- **Öncelik:** P2 — offline tutarlılığı ve ilk yükleme maliyeti.
- **Regresyon riski:** Orta.
- **Doğrulama:** Ağ bağlantısı kapalıyken sayfa, satır ekleme, oran vurgusu, reduced-motion ve soğuk önbellek testi.

### 11. Reduced-motion kontrolü

- **Dosya/kod:** `dist/js/ui/animations.js:11`.
- **Mevcut durum:** `window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches` kontrolü animasyon başlatılmadan önce yapılıyor.
- **Kullanıcı etkisi:** Hareket hassasiyeti olan kullanıcılar için animasyon yükü azaltılıyor.
- **Önerilen çözüm:** Mevcut kontrolü koru; CSS animasyonlarında da reduced-motion desteğini sürdür.
- **Öncelik:** İyi uygulama.
- **Regresyon riski:** Değişiklik yapılmazsa yok.
- **Doğrulama:** İşletim sistemi hareket azaltma ayarı açıkken animasyonların başlamadığını doğrula.

### 12. Progress sekme görünürlüğü ve zamanlama

- **Dosya/kod:** `dist/js/ui/progress.js:82-98`.
- **Mevcut durum:** `visibilitychange` listener kaldırılıp yeniden kuruluyor; gizlenen sekme için requestAnimationFrame kuyruğu ve fallback akışı ele alınıyor.
- **Kullanıcı etkisi:** Sekme arka plana alındığında ilerleme göstergesinin takılı kalma riski azaltılıyor.
- **Önerilen çözüm:** Mevcut akışı koru; listener temizliğinin tüm tamamlanma ve iptal yollarında yapıldığını test et.
- **Öncelik:** İyi uygulama.
- **Regresyon riski:** Değişiklik yapılmazsa yok.
- **Doğrulama:** İşlem sürerken sekmeyi gizle/göster; tamamlanma ve iptal sonrası listener sayısını kontrol et.

### 13. Sanal arşivde DocumentFragment kullanımı

- **Dosya/kod:** `dist/js/data/rust-archive.js:294-350`; eski fallback `renderRows` yaklaşık 976-996.
- **Mevcut durum:** Sanal grid görünür satırları DocumentFragment ile biriktiriyor ve `canvas.replaceChildren(fragment)` ile tek seferde yerleştiriyor. Eski `renderRows` fonksiyonu da dosyada hâlâ mevcut.
- **Kullanıcı etkisi:** Görünür grid'in DOM ekleme işlemleri toplu yapılıyor; büyük arşivde gereksiz tekrar layout maliyeti azaltılıyor.
- **Önerilen çözüm:** Fragment yaklaşımını koru. `renderRows` fonksiyonunu kaldırmadan önce tüm çağrı noktalarını ve fallback koşullarını tara; hâlâ çağrıldığı bir yol mevcut.
- **Öncelik:** İyi uygulama; fallback temizliği P3.
- **Regresyon riski:** Fallback kaldırılırsa orta-yüksek.
- **Doğrulama:** Sanal grid açıkken ve fallback yolunda 25/100/500 satır, sıralama, filtre, scroll ve veri yenileme testleri.

### 14. SVG grafik responsive davranışı

- **Dosya/kod:** `dist/js/ui/charts.js:7`; `dist/css/charts.css:14).
- **Mevcut durum:** SVG `viewBox` kullanıyor; `.exor-chart-svg` için `display:block; width:100%; height:auto` tanımlı.
- **Kullanıcı etkisi:** Grafikler kapsayıcı genişliğine uyum sağlayabiliyor.
- **Önerilen çözüm:** Mevcut yaklaşımı koru; çok dar kapsayıcıda etiket ve minimum genişlik davranışını ayrıca kontrol et.
- **Öncelik:** İyi uygulama.
- **Regresyon riski:** Değişiklik yapılmazsa yok.
- **Doğrulama:** 320, 375, 768 ve 1440 px genişliklerde heatmap, line chart ve histogram kontrolü.

## Ek ekran bulguları

### Ana Arşiv

- `dist/css/archive.css:64` — `.archive-filter` genişliği `132px`, minimumu `100px`. Uzun lig/takım değerlerinde taşma veya kullanılabilir alan kaybı riski var.
- **Kullanıcı etkisi:** Dar kolonlarda filtre alanı tabloyu yatayda gereğinden fazla genişletebilir; uzun metin görünürlüğü kısıtlanabilir.
- **Önerilen çözüm:** Sabit genişliği doğrudan kaldırmadan `width: min(132px, 100%)`, `min-width: 0` ve kapsayıcı sınırlarıyla test et. Gerekirse tooltip ile tam değeri göster.
- **Öncelik:** P3.
- **Regresyon riski:** Orta.
- **Doğrulama:** 394 kolonlu tablo, uzun takım/lig isimleri, 320–1440 px yatay scroll.

### Bülten

- `dist/js/mackolik/bulletin.js:1-2` import'ları doğru.
- Toplu analizde bazı global bağımlılıklar sürüyor: `window.EXOR.stats` ve `window.EXOR.mlModel` kullanımları yaklaşık 575, 599 ve 652. satırlarda.
- Toplu seçim için 25 maç sınırı UI durumuyla birlikte test edilmeli; bu turda sınırın kullanıcıya gösterildiği DOM akışı baştan sona çalıştırılmadı.

### Filtreler

- `matrix.js` güncel konumu `dist/js/filters/matrix.js`. Bu turda `.fcell-market-check` üretim kodunun ilgili satırları tam olarak eşleştirilmedi; çift `title` + `aria-label` bulgusu **doğrulanmadı**.
- Bir kontrolün `aria-label` değeri erişilebilir adı sağlar; `title` ise bazı ekran okuyucularda yinelenen bilgiye dönüşebilir. Ancak kaldırma kararı DOM üretimi incelendikten sonra verilmeli.

### Analiz

- `dist/js/ui/render-dashboard.js:5` doğrudan `wilsonInterval` import ediyor; dashboard tarafındaki eski global bağımlılık giderilmiş.
- Bülten toplu analiz kodunda ise `window.EXOR.stats.wilsonInterval` kullanımı hâlâ mevcut. Bu iki alan ayrı değerlendirilmelidir.

### Analiz Geçmişi

- `dist/js/ui/render-history.js:72` içinde `host.replaceChildren()` ile mevcut içerik temizleniyor; geçmiş öğeleri yeniden oluşturuluyor.
- Mevcut geçmiş limiti 20 kayıt olarak tasarlandığından bu işlem tek başına yüksek öncelikli performans sorunu değildir. DocumentFragment kullanımı okunabilirliği artırabilir ancak ölçüm olmadan anlamlı hız kazanımı iddia edilmemeli.

### Oran Keşfi

- Gömülü CSS mobilde `selector-panel` için `position: static` kullanıyor; bu doğru.
- Bağımsız ve gömülü tema dosyaları aynı token değerlerini tekrar tanımlıyor; tek kaynaklı palet doğrulanmadı.
- Odds listesi 590 px ile sınırlı, ancak sanal liste değil. Liste uzunluğu ve gerçek DOM satır sayısı ölçülmeden sanallaştırma gerekliliği kararlaştırılmamalı.

## Etki × kolaylık sıralı ilk 10

| Sıra | İyileştirme | Öncelik | Etki | Kolaylık | Risk |
|---:|---|---|---|---|---|
| 1 | Tema düğmesinin inline handler'ını addEventListener'a taşı | P1 | Orta-yüksek | Yüksek | Orta |
| 2 | Oran Keşfi ortak palet/token kaynağı | P2 | Orta | Orta | Orta-yüksek |
| 3 | Animasyon CDN yükünü ölç, tek/yerel çözüme indir | P2 | Orta | Orta | Orta |
| 4 | Bülten toplu analizindeki kalan window.EXOR erişimlerini import'a taşı | P2 | Orta | Orta | Orta |
| 5 | Ana window.EXOR köprüsünü modül bazında kademeli azalt | P2 | Yüksek | Düşük | Yüksek |
| 6 | Arşiv filtre input genişliğini kapsayıcıya duyarlı yap | P3 | Düşük-orta | Yüksek | Orta |
| 7 | Duraklatılmış bülten durumuna metinsel/ikonik açıklık ekle | P3 | Düşük | Yüksek | Düşük |
| 8 | Filtre checkbox title/aria-label tekrarını DOM üretiminde doğrula | P3 | Düşük | Orta | Düşük |
| 9 | Analiz geçmişi render'ında fragment kullanımını yalnızca ölçümle değerlendir | P3 | Düşük | Orta | Düşük |
| 10 | Mobil sayfalama ve Oran Keşfi için gerçek tarayıcı görsel testi ekle | P2 | Orta-yüksek | Orta | Düşük |

## Etki × kolaylık yöntemi

- **Etki:** Kullanıcıya görünür bozulma, erişilebilirlik/CSP uyumsuzluğu, offline davranış ve bakım maliyetinin toplam etkisi.
- **Kolaylık:** Değişiklik kapsamı, bağımlılık sayısı ve mevcut test altyapısıyla doğrulanabilirlik.
- Bu sıralama ölçülmüş süre tahmini değil; göreli önceliklendirmedir.

## Bu turda uygulanmaması gerekenler

- `window.EXOR` köprüsünü tek seferde kaldırma.
- Animasyon kütüphanelerini kullanım haritası ve offline testi olmadan silme.
- `renderRows` fallback'ini çağrı noktaları incelenmeden kaldırma.
- Mobil sayfalama kuralını tarayıcıda sorun görülmeden değiştirme.
- Oran Keşfi CSS paletini iki görünümün ekran karşılaştırması olmadan tek dosyaya taşıma.

**Denetim sınırı:** Bu doğrulama GitHub kaynak kodu ve satır içerikleri üzerinden yapıldı. Gerçek tarayıcıda computed style, klavye akışı, mobil görünüm, offline davranış ve performans profili bu turda çalıştırılmadı.
