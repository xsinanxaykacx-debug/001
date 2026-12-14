# EXOR — Mimari

Bu belge, EXOR'un tarayıcı tarafındaki modüllerini, veri akışını ve test sınırlarını açıklar. Uygulama ES modüllerinden oluşur; tarayıcıya sunulan çalışma dosyaları `dist/` altındadır. `proxy.py` yerel HTTP sunucusunu ve üçüncü taraf API proxy uçlarını sağlar.

## Katmanlar

### `core/` — Temel yardımcılar

- `dom.js`: DOM elemanı bulma, metin yazma, temizleme ve güvenli eleman oluşturma yardımcıları.
- `score.js`: Türkçe metin normalizasyonu, skor ayrıştırma/normalizasyonu, maç sonucu ve gol bilgisi hesapları.
- `stats.js`: Wilson alt sınırı/aralığı ve sayısal yuvarlama yardımcıları.
- `storage.js`: tarayıcı depolama ve JSON okuma/yazma yardımcıları.

Bu katman uygulamanın iş kurallarından bağımsız, birden fazla modülün kullandığı temel işlevleri barındırır.

### `data/` — Veri alma ve arşiv

- `csv-parser.js`: CSV metnini, tırnaklı alanları, ayraçları ve satır sonlarını ayrıştırır; futbol başlıklarını tanımlar.
- `csv-loader.js`: CSV verisini yükler, futbol kayıtlarını ayıklar, sütun/meta bilgisini yönetir ve indeks kurulumunu başlatır.
- `indexes.js`: satır numaralarını tarih, lig, ev/deplasman takımı ve skor indekslerinde tutar; sorgu kriterlerini kesiştirerek aday kümesi üretir.
- `archive.js`: arşiv tablosu, sıralama, filtreleme ve dışa aktarma işlemleri.
- `archive-import.js`: içe alınan arşivi denetler, mevcut arşivle birleştirir ve indirme işlemlerini yönetir.

CSV satırları asıl veri kaynağıdır. İndeksler satırların kopyası değildir; orijinal satır dizisindeki konumları tutarak aramayı hızlandırır.

### `filters/` — Filtreleme

- `matrix.js`: CSV başlıklarını market kategorilerine ve standart market anahtarlarına eşler; market seçim matrisini yönetir.
- `saved.js`: kullanıcı filtrelerini okur, kaydeder, uygular ve siler.
- `bulk-selection.js`: toplu analizdeki elle seçilmiş market/maç seçim durumunu geri yükler.

Filtre katmanı kullanıcı seçimlerini analiz motorunun anlayacağı market ve kriterlere dönüştürür.

### `mackolik/` — Referans maç ve bülten

- `scraper.js`: referans maç sayfasından takım adları, maç özeti ve ilgili verileri ayrıştırır; proxy üzerinden istek gönderir.
- `bulletin.js`: maç listesi ve seçim durumunu yönetir, toplu analiz akışını çalıştırır ve Excel çıktısı üretir.

Bu modülün adı tarihsel entegrasyondan gelir. Güncel bülten sağlayıcısı ile referans maç ayrıştırma akışları birbirinden ayrıdır.

### `iddaa/` — Güncel veri sağlayıcısı

- `provider.js`: İddaa API isteklerini yapar, ligleri/etkinlikleri ve marketleri uygulamanın kullandığı maç biçimine normalleştirir; bülten ve etkinlik detaylarını sağlar.

İstekler tarayıcıdan doğrudan üçüncü taraf servise gitmek yerine yerel sunucudaki `/iddaa-api` proxy uç noktasına yönlendirilir.

### `analysis/` — Analiz motorları

- `eslestir.js`: tekli analiz akışını koordine eder; arşiv adaylarını, eşleşmeleri, sonuçları ve önerileri bir araya getirir.
- `matcher.js`: oran/maç normalizasyonu, temel filtre kontrolleri, ortak oran analizi ve marjsız olasılık yardımcıları.
- `recommendations.js`: tekil market eşleşmeleri ve gerçekleşme yüzdesine dayalı öneri kayıtları.
- `groups.js`: market anahtarları, sütun eşlemeleri ve market grupları.
- `stepped.js`: seçili oranların birebir veya toleranslı ortak alt kümelerini kademeli olarak tarar.
- `backtest.js`: geçmiş sonuçlar üzerinden bahis sayısı, kazanç, ROI, Kelly ve maksimum drawdown ölçümleri.
- `forward-validation.js`: kronolojik walk-forward benzerlik değerlendirmesi; geçmiş/test ayrımını tarih ve maç kimliği üzerinden korur.
- `forward-validation-ui.js`: forward-validation sonuçlarını arayüzde gösterir.

### `ui/` — Sunum katmanı

- `render-cards.js`: analiz sonuç kartlarını üretir.
- `render-dashboard.js`: özet istatistikler, frekanslar, skor ısı haritası ve performans raporu.
- `render-table.js`: eşleşen maç tablosu, sıralama, sayfalama ve CSV indirme.
- `render-history.js`: analiz geçmişini kaydetme, listeleme, yeniden çalıştırma ve silme.
- `charts.js`: skor matrisi, ısı haritası, çizgi grafik ve histogram üretimi.
- `progress.js`: ilerleme ve yükleme iskeleti göstergeleri.
- `theme.js`: koyu/açık tema yönetimi.

UI katmanı veriyi hesaplamaz; analiz ve veri katmanlarının ürettiği sonuçları kullanıcıya sunar.

## Veri Akışı

### Tek maç analizi

1. Kullanıcı `oran.html` üzerinde maç bilgisi, filtre ve oranları girer.
2. `filters/matrix.js` seçili market başlıklarını standart anahtarlara dönüştürür.
3. `data/csv-loader.js` arşivi yükler; `data/csv-parser.js` CSV metnini satırlara ayırır.
4. `data/indexes.js` arşiv satırlarının indekslerini oluşturur. `queryCandidates()` tarih/lig/takım/skor kriterlerine göre aday satır numaralarını kesiştirir.
5. `analysis/eslestir.js` akışı `analysis/matcher.js` ve `analysis/recommendations.js` ile birlikte eşleşmeleri hesaplar. Önce seçili oranların ortak birebir eşleşmeleri değerlendirilir; ortak birebir sonuç yoksa toleranslı ve tekil market eşleşmeleri kullanılır.
6. `analysis/stepped.js` seçili oranların anlamlı alt kombinasyonlarını tarar; her alt kümenin kendi örneklemi ve gerçekleşme oranı bulunur.
7. `core/stats.js` güven aralığı yardımcılarını, `ui/` modülleri kart/tablo/grafik sunumunu sağlar.

### Toplu analiz

1. Kullanıcı `oran-merkezi.html` üzerinden güncel bülteni yükler ve maçları seçer.
2. `iddaa/provider.js` bülten ve market verisini alır; `mackolik/bulletin.js` maç seçimi ve toplu analiz akışını yönetir.
3. Seçilen her maç için oranlar ortak analiz motoruna aktarılır. Her maçın eşleşme grupları ve örneklemleri birbirinden bağımsız hesaplanır.
4. Sonuçlar gerçekleşme yüzdesi ve örneklem bilgileriyle sıralanır; özet ve ilk öneriler arayüzde gösterilir.
5. Kullanıcı sonuçları Excel'e aktarabilir veya analiz geçmişine kaydedebilir.

## İndeksleme

`data/indexes.js` iki temel dışa açık fonksiyon sağlar:

### `buildIndexes(rows, cols)`

Arşiv satır dizisini ve kullanılacak sütunları alır. Tarih, lig, ev sahibi, deplasman, maç skoru ve ilk yarı skoru gibi alanlar için indeks haritaları kurar. Haritalar, eşleşen değerleri orijinal `rows` dizisindeki satır indekslerine bağlar.

### `queryCandidates(criteria = {})`

Kurulmuş indeksleri kullanarak sorgu koşullarını uygular. Tarih aralığı, lig, takım ve skor koşulları gibi kriterlerin sonuç kümeleri kesiştirilir. Sonuç, orijinal arşiv satırlarının indekslerinden oluşan bir `Set` olur. İndeksler henüz kurulmamışsa `null` döner; bilinmeyen değer eşleşmesi boş küme üretir.

Bu yapı, tüm CSV satırlarını her filtre için tekrar taramak yerine küçük aday kümeleri üzerinden analiz yapılmasını sağlar. İndeksler yeniden kurulursa önceki arşivle ilişkili satır konumları geçersiz kabul edilmelidir.

## Test

Test altyapısı Node.js'in yerleşik `node:test` ve `node:assert/strict` modüllerini kullanır. Harici test bağımlılığı yoktur.

- **Mevcut toplam:** 88 test.
- **Test dosyası:** 16 adet `tests/*.test.mjs` dosyası.
- **Çalıştırma:** `node --test "tests/*.test.mjs"`
- **Faz 17:** dokuz yeni test dosyası eklendi; toplam test sayısı 43'ten 88'e çıktı.

Başlıca test alanları: erişilebilirlik işaretlemeleri, analiz doğruluğu, arşiv içe aktarma, backtest, toplu seçim, grafik veri üretimi, Wilson/skor yardımcıları, CSV ayrıştırma/yükleme, eşleştirme motoru, forward-validation, indeksler, filtre matrisi, kayıtlı filtreler ve kademeli subset analizi.

Testler uygulama kaynak kodunu değiştirmez. Yeni iş kuralı eklendiğinde ilgili modülün normal, sınır ve hatalı girdi senaryoları test edilmelidir.

## Yerel sunucu ve depolama

`proxy.py`, Python standart kütüphanesiyle `127.0.0.1:8000` adresinde çok iş parçacıklı HTTP sunucusu açar. Depo kökünden çalıştırıldığında statik dosya kökü `dist/` olur. Başlıca uçlar:

- `/proxy?url=...`: izin verilen Maçkolik kaynaklarına yönelik proxy.
- `/iddaa-api?path=...`: izin verilen İddaa sportsbook/statistics API yollarına yönelik proxy.
- Diğer yollar: `dist/` altındaki statik dosyalar.

`dist/exor-storage.js`, tarayıcıdan kullanıcının seçtiği EXOR klasörüne kayıt yazılmasını sağlayan depolama köprüsüdür. Analiz geçmişi, kupon ve Excel çıktıları bu kullanıcı tarafından seçilen klasör yapısında saklanabilir.

## Tasarım sınırları

- İş kuralları `analysis/`, `core/`, `data/` ve `filters/` altında tutulmalı; UI dosyalarına analiz mantığı eklenmemelidir.
- `dist/` dağıtım alanıdır. Bir değişiklik yapmadan önce ilgili dosyanın kaynak/çalışma dosyası olduğundan emin olun; kullanıcı tarafından istenmedikçe kapsam dışı dosyaları değiştirmeyin.
- Üçüncü taraf API erişimi `proxy.py` ve sağlayıcı modülleri üzerinden yapılmalıdır.
- Arşiv satır kimliği ve tarih sırası; eşleşme, mükerrer kontrolü ve walk-forward veri sızıntısını önleme açısından önemlidir.