# EXOR

[![Test](https://github.com/xsinanxaykacx-debug/firo/actions/workflows/test.yml/badge.svg)](https://github.com/xsinanxaykacx-debug/firo/actions/workflows/test.yml)
![Coverage](https://img.shields.io/badge/coverage-67.84%25-green)

EXOR, futbol maçlarının geçmiş oran ve sonuç arşiviyle karşılaştırılmasını sağlayan yerel çalışan bir analiz uygulamasıdır. Kullanıcı tek maç için oranları elle girebilir veya güncel bültenden maç seçebilir; uygulama arşivde birebir ve toleranslı eşleşmeleri bulur, gerçekleşme dağılımlarını ve performans ölçümlerini gösterir.

Uygulama tarayıcıda çalışır. Yerel Python sunucusu statik dosyaları sunar ve İddaa/Maçkolik istekleri için gerekli proxy uçlarını sağlar. Analiz ve arşiv işlemleri için ücretli bir servis zorunlu değildir.

## İçindekiler

- [Nedir?](#nedir)
- [Hızlı Başlangıç](#hızlı-başlangıç)
- [Özellikler](#özellikler)
- [Kurulum ve Gereksinimler](#kurulum-ve-gereksinimler)
- [Proje Yapısı](#proje-yapısı)
- [Test](#test)
- [Lisans](#lisans)
- [İlgili Belgeler](#ilgili-belgeler)

## Nedir?

EXOR; CSV biçimindeki futbol maç arşivini yükler, maç ve oran kriterlerine göre aday kayıtları daraltır ve seçilen oranların geçmişteki gerçekleşmelerini hesaplar. Uygulama iki ana arayüz sunar:

- `dist/oran.html`: geçmiş oranlarla tekli analiz, filtreleme, istatistik ve arşiv araçları.
- `dist/oran-merkezi.html`: güncel maç bülteni, maç seçimi ve toplu analiz akışı.

## Hızlı Başlangıç

### 1. Depoyu alın

```powershell
git clone https://github.com/xsinanxaykacx-debug/exor.git
cd exor
```

### 2. EXOR ve Rust servislerini başlatın

Windows'ta Python 3, Rust toolchain ve daha önce oluşturulmuş `dist\exor-rust-import-candidate.db` dosyası bulunmalıdır:

```powershell
.\start-exor.ps1
```

Bu komut mevcut statik/proxy sunucusunu ve Rust API'yi kontrol eder; çalışmayan servisleri ayrı PowerShell pencerelerinde başlatır. Yalnızca eski web sunucusunu çalıştırmak için `python proxy.py` kullanılabilir.

### 3. Uygulamayı açın

Tarayıcıda şu adresleri açın:

- Tekli analiz: <http://localhost:8000/oran.html>
- Maç merkezi: <http://localhost:8000/oran-merkezi.html>

Uygulamayı `file://` adresinden açmayın. Yerel sunucu, CSV erişimi ve proxy istekleri için gereklidir.

## Özellikler

- **Geçmiş oran eşleştirme:** Girilen oranları CSV arşivindeki kayıtlarla karşılaştırma.
- **Birebir ve toleranslı eşleşme:** Önce tam oran eşleşmesi; uygun sonuç yoksa ±0,05 toleranslı arama.
- **Tekli ve toplu analiz:** Tek maç analizi ve bültenden seçilen birden fazla maçın analizi.
- **Market ve maç filtreleri:** Tarih, lig/sezon, takım, skor ve market başlıkları üzerinden filtreleme.
- **İndeksli aday arama:** Tarih, lig, takım ve skor indeksleriyle aday kümesini daraltma.
- **İstatistikler ve görselleştirme:** Gerçekleşme oranları, Wilson alt sınırı, skor matrisi, ısı haritası ve oran histogramları.
- **Backtest:** Sabit birim bahis getirisi, ROI, Kelly payı ve maksimum drawdown hesapları.
- **Forward validation:** Kronolojik walk-forward değerlendirmesi; hedef maç gününden sonraki veriyi geçmiş komşu olarak kullanmama.
- **Kademeli subset analizi:** Birden fazla seçili oran için ortak eşleşmeleri ve alt kombinasyonları inceleme.
- **Arşiv araçları:** CSV içe aktarma, arşiv denetimi, birleştirme ve dışa aktarma.
- **Güncel bülten:** İddaa bülten verisini alma; Maçkolik referans maç sayfasından takım/oran bilgisi çekme.
- **Kayıt ve dışa aktarma:** Analiz geçmişi, Excel çıktısı ve kupon görseli kaydetme.
- **Arayüz tercihleri:** Koyu/açık tema, ilerleme göstergeleri ve mobil uyumlu yerleşim.

Veri kaynağının erişilebilirliği, üçüncü taraf servislerin yanıtına ve ağ koşullarına bağlıdır. Güncel bültenin alınamaması geçmiş CSV analizini ortadan kaldırmaz.

## Kurulum ve Gereksinimler

### Kullanım

| Bileşen | Gereksinim | Amaç |
|---|---|---|
| İşletim sistemi | Windows 10/11 (önerilen dağıtım ortamı) | Yerel sunucuyu çalıştırma |
| Python | Python 3.8 veya üzeri | `proxy.py` ile yerel HTTP sunucusu ve proxy |
| Tarayıcı | Güncel Chrome veya Edge | Uygulama arayüzü ve klasör erişimi |
| Arşiv | `dist/data.csv` veya proje kökündeki `data.csv` | Düzenlenmiş tarihsel maç verisi |

`proxy.py` Python standart kütüphanesini kullanır; Python paket kurulumu gerekmez. Alternatif olarak hazır `dist/firo-proxy.exe` kullanılabilir.

İlk açılışta uygulamadaki **EXOR ana klasörünü seç** adımıyla proje/EXOR klasörüne yazma izni verin. Uygulama `KAYITLAR` ve gerekli alt klasörleri oluşturur. Tarayıcı klasör erişimi izni verilmezse analiz geçmişi geçici olarak tarayıcı depolamasında kalabilir.

### Geliştirme ve test

| Bileşen | Gereksinim | Amaç |
|---|---|---|
| Node.js | Node.js 18 veya üzeri | Yerleşik `node:test` testlerini çalıştırma |
| Git | Güncel Git | Branch ve PR iş akışı |

Projede `package.json` veya npm bağımlılık kurulumu bulunmaz. Testler Node.js'in yerleşik `node:test` ve `node:assert` modüllerini kullanır.

## Proje Yapısı

```text
.
├── README.md                 # Proje tanıtımı ve başlangıç kılavuzu
├── ARCHITECTURE.md           # Katmanlar ve veri akışı
├── CONTRIBUTING.md           # Katkı ve PR kuralları
├── proxy.py                  # Yerel HTTP sunucusu ve API proxy
├── dist/
│   ├── oran.html             # Tekli analiz arayüzü
│   ├── oran-merkezi.html     # Güncel maç merkezi
│   ├── data.csv          # Tarihsel maç arşivi
│   ├── firo-proxy.exe        # Windows için hazır sunucu
│   ├── exor-storage.js       # Yerel klasör/dosya depolama köprüsü
│   ├── css/                  # Arayüz stilleri
│   └── js/
│       ├── core/             # Genel yardımcılar, skor ve istatistik
│       ├── data/             # CSV, arşiv ve indeksler
│       ├── filters/          # Market matrisi ve kayıtlı filtreler
│       ├── mackolik/         # Referans maç ve bülten işlemleri
│       ├── iddaa/            # İddaa veri sağlayıcısı
│       ├── analysis/         # Eşleştirme ve analiz motorları
│       └── ui/                # Grafikler, tablolar ve render katmanı
├── tests/                    # Node.js otomatik testleri
├── KILAVUZ_VIDEO/            # Kullanım videosu ve altyazısı
└── KAYITLAR/                 # Çalışma sırasında oluşturulan yerel kayıtlar
```

`dist/` uygulamanın tarayıcıda sunulan dağıtım alanıdır. Uygulama kodundaki değişiklikler normalde ilgili modül ve HTML/CSS dosyalarında yapılır; testler `tests/` altında tutulur.

## Test

Tüm testleri PowerShell veya CMD üzerinden depo kök dizininde çalıştırın:

```powershell
node --test "tests/*.test.mjs"
```

Bu komut mevcut Node.js test runner'ını kullanır. Harici test paketi kurulmaz. Testlerin kapsamı ve mimari ilişkileri için [ARCHITECTURE.md](ARCHITECTURE.md) belgesine bakın.

## Lisans

Depoda şu anda bir `LICENSE` dosyası veya açık kaynak lisans bildirimi bulunmamaktadır. Yeniden dağıtım ve kullanım koşulları netleştirilene kadar projeyi lisanslı bir açık kaynak paket olarak varsaymayın.

## İlgili Belgeler

- [Mimari ve veri akışı](ARCHITECTURE.md)
- [Katkı rehberi](CONTRIBUTING.md)
- [Uygulama içi kullanım kılavuzu](dist/kullanim-kilavuzu.html)
