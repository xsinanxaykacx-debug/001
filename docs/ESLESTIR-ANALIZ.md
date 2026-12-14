# FAZ 35 â€” eslestir.js BaÄŸÄ±mlÄ±lÄ±k Analizi

- Ä°ncelenen dosya: `dist/js/analysis/eslestir.js`
- Ä°nceleme tÃ¼rÃ¼: Salt-okunur statik kaynak analizi
- Dosya boyutu: 785 satÄ±r / 58.335 bayt
- Ä°ncelenen ana fonksiyon: `eslestir(matchContext)`, satÄ±r 42â€“648 (**607 satÄ±r**)
- DiÄŸer dÄ±ÅŸa aktarÄ±lan fonksiyon: `onerileriOlustur(context)`, satÄ±r 649â€“785 (**137 satÄ±r**)
- YardÄ±mcÄ±: `arsivSatiriniNesneyeCevir(row)`, satÄ±r 24â€“41 (**18 satÄ±r**)
- Kod deÄŸiÅŸikliÄŸi: YapÄ±lmadÄ±. Bu belge dÄ±ÅŸÄ±nda uygulama kaynaklarÄ±na dokunulmadÄ±.

## 1. YÃ¶netici Ã¶zeti

`eslestir.js` yalnÄ±zca bir eÅŸleÅŸtirme fonksiyonu deÄŸildir. Tek bir akÄ±ÅŸ iÃ§inde kullanÄ±cÄ± girdisini okur, arÅŸivi yÃ¼kler, AI modelini hazÄ±rlar/Ã§alÄ±ÅŸtÄ±rÄ±r, adaylarÄ± indeksle daraltÄ±r, market eÅŸleÅŸmelerini Ã¼retir, tekil maÃ§larÄ± birleÅŸtirir, kademeli kombinasyonlarÄ± tarar, sonuÃ§larÄ± localStorage'a kaydeder ve Ã§ok sayÄ±da DOM panelini oluÅŸturup gÃ¼nceller.

Ã–nemli mimari ayrÄ±m: temel eÅŸleÅŸtirme ve kademeli kombinasyon hesaplarÄ±nÄ±n Ã¶nemli bÃ¶lÃ¼mÃ¼ zaten `matcher.js`, `stepped.js` ve `recommendations.js` modÃ¼llerine taÅŸÄ±nmÄ±ÅŸ. Buna karÅŸÄ±n akÄ±ÅŸ kontrolÃ¼, UI Ã¼retimi, tarayÄ±cÄ± kalÄ±cÄ±lÄ±ÄŸÄ± ve modÃ¼ller arasÄ± koordinasyon hÃ¢lÃ¢ `eslestir()` iÃ§inde yoÄŸunlaÅŸmÄ±ÅŸ durumda.

**Genel refactor riski: YÃœKSEK.** Risk algoritmalarÄ±n tamamÄ±nÄ±n tek dosyada olmasÄ±ndan deÄŸil; 607 satÄ±rlÄ±k orkestratÃ¶rÃ¼n DOM, global state, veri yÃ¼kleme, AI, analiz servisleri ve localStorage arasÄ±nda gÃ¼Ã§lÃ¼ baÄŸ kurmasÄ±ndan kaynaklanÄ±yor.

## 2. Fonksiyon envanteri

### 2.1 DÄ±ÅŸa aktarÄ±lan / Ã¼st seviye fonksiyonlar

| Fonksiyon | SatÄ±r / boyut | Girdiler | Ã‡Ä±ktÄ± | Durum / yan etki |
|---|---:|---|---|---|
| `arsivSatiriniNesneyeCevir(row)` | 24â€“41 / 18 | ArÅŸiv satÄ±rÄ±; `__exorCompact` iÅŸareti varsa kompakt satÄ±r | Normal nesne kopyasÄ± | Saf dÃ¶nÃ¼ÅŸÃ¼m; kompakt satÄ±rda `CSV_COLS` Ã¼zerinden alanlarÄ± aÃ§ar. |
| `eslestir(matchContext = null)` | 42â€“648 / 607 | Opsiyonel maÃ§ baÄŸlamÄ±: id, date, time, league, home, away. Filtre/oran girdilerinin Ã§oÄŸunu DOM'dan okur. | `Promise<void>`; erken dÃ¶nÃ¼ÅŸler ve hata yakalama nedeniyle sonuÃ§ nesnesi dÃ¶ndÃ¼rmez | DOM'u sÄ±fÄ±rlar/oluÅŸturur; arÅŸiv ve AI yÃ¼kler; localStorage'a kademeli kayÄ±t yazar; modÃ¼l state'ini gÃ¼nceller. |
| `onerileriOlustur(context)` | 649â€“785 / 137 | Panel, gruplar, eÅŸleÅŸmeler, marketler, hedef oranlar, adaylar, kolonlar, gÃ¼ncel oran okuyucu ve kart tonu fonksiyonu | AÃ§Ä±k bir return deÄŸeri yok; panel ve panel Ã¼zerindeki `_bulkOneriGruplari` / `_bulkOneriler` alanlarÄ±nÄ± deÄŸiÅŸtirir | DOM oluÅŸturur; global analiz/istatistik API'lerini Ã§aÄŸÄ±rÄ±r; aÄŸ isteÄŸi yapmaz. |

### 2.2 `eslestir()` iÃ§indeki lokal yardÄ±mcÄ±lar ve callback'ler

| Lokal fonksiyon / closure | YaklaÅŸÄ±k satÄ±r | Girdi â†’ Ã§Ä±ktÄ± | BaÄŸÄ±mlÄ±lÄ±k / yan etki |
|---|---:|---|---|
| `getVal(id)` | 68â€“71 | DOM id â†’ trim edilmiÅŸ, virgÃ¼lÃ¼ noktaya Ã§evrilmiÅŸ metin | `document.getElementById`; saflaÅŸtÄ±rÄ±lmÄ±ÅŸ input okuma. |
| `oranFarki(row, keys)` | 158 | SatÄ±r + market anahtarlarÄ± â†’ ortalama oran farkÄ± | `window.EXOR.analysisMatcher.oranFarki`; `cols` ve `targets` closure'larÄ±. |
| `marjdanArindirilmisOlasiliklar(group)` | 159 | Market grubu â†’ Map veya null | Matcher servisi; `targets` closure'Ä±. |
| `temelUygun(row)` | 163 | ArÅŸiv satÄ±rÄ± â†’ boolean | Matcher servisi ve filtre baÄŸlamÄ±; `satirSutunDegeriAl`, dinamik oranlar, filtreler. |
| `ortakOranAnalizi()` | 196 | Parametresiz â†’ ortak eÅŸleÅŸme Ã¶zeti veya null | Matcher servisi; adaylar, marketler, hedefler. |
| `sampleLevel(n)` | 274 | Ã–rneklem sayÄ±sÄ± â†’ sÄ±nÄ±f metni | Saf yardÄ±mcÄ±; kalite panelinde kullanÄ±lÄ±r. |
| `altKombinasyonlariTara(...)` | 361 | Kombinasyon baÅŸlangÄ±cÄ±/kÃ¼meleri â†’ void | `window.EXOR.analysisStepped`; sonuÃ§ state'ini dolaylÄ± deÄŸiÅŸtirir. |
| `taraMarketKombinasyonlari(...)` | 374 | Market kombinasyonu â†’ sonuÃ§ dizisi | Stepped servisi; market anahtarlarÄ± ve sonuÃ§ dizisi closure'dadÄ±r. |
| `selectKdo(event)` | 438â€“456 | DOM olayÄ± â†’ void | DOM, kart renderer, tablo state'i; click/keyboard etkileÅŸimi. |
| `tekilMarketEslestirmeleri(market,key)` | 719 | Market + oran anahtarÄ± â†’ eÅŸleÅŸme nesnesi | `window.EXOR.analysisRecommendations`; hedefler, adaylar ve kolonlar closure'dadÄ±r. |
| `onerileriHavuzaEkle(...)` | 720 | Market, satÄ±rlar, yÃ¶ntem, opsiyonel sonuÃ§ â†’ Ã¶neri dizisi | Recommendations ve matcher servisleri; `oneriler` dizisini mutasyona uÄŸratÄ±r. |

Bunlara ek olarak `map`, `filter`, `forEach`, `reduce`, `sort` ve DOM event listener callback'leri bulunur. Bunlar ayrÄ±, yeniden kullanÄ±labilir iÅŸ fonksiyonlarÄ± deÄŸil; mevcut akÄ±ÅŸa baÄŸlÄ± kÄ±sa callback'lerdir.

### 2.3 Ana fonksiyonun ana sorumluluk bloklarÄ±

| SatÄ±r aralÄ±ÄŸÄ± | Sorumluluk |
|---|---|
| 43â€“66 | Ä°lk DOM temizliÄŸi, panel ve sÄ±ralama state'inin sÄ±fÄ±rlanmasÄ± |
| 68â€“130 | Form/filtre/oran deÄŸerlerinin okunmasÄ± ve hedef marketlerin kurulmasÄ± |
| 132â€“154 | CSV yÃ¼kleme, AI modelinin hazÄ±rlanmasÄ± ve tahmin/backtest paneli |
| 157â€“190 | Temel filtre baÄŸlamÄ±, indeksli aday sorgusu ve ilk kullanÄ±m doÄŸruluk karÅŸÄ±laÅŸtÄ±rmasÄ± |
| 192â€“251 | Market bazlÄ± tam/yakÄ±n eÅŸleÅŸme, tanÄ±lama ve tekil maÃ§ birleÅŸtirme |
| 252â€“310 | Market kartlarÄ± ve eÅŸleÅŸme kalitesi paneli |
| 312â€“350 | Ortak market eÅŸleÅŸmesi Ã¶zeti |
| 353â€“390 | Kademeli analiz indekslerinin ve tarama stratejisinin hazÄ±rlanmasÄ± |
| 391â€“588 | Kademeli sonuÃ§larÄ±n localStorage kaydÄ±, kart/panel DOM'u ve KDO etkileÅŸimleri |
| 590â€“648 | Ã–neriler, tablo baÅŸlÄ±klarÄ±, istatistik/backtest, sayfalama state'i ve hata/ilerleme yÃ¶netimi |

## 3. ModÃ¼l baÄŸÄ±mlÄ±lÄ±klarÄ±

### 3.1 DoÄŸrudan import edilen modÃ¼ller

| Import | KullanÄ±m amacÄ± |
|---|---|
| `../ui/progress.js` | `showProgress`, `updateProgress`, `hideProgress` |
| `../data/indexes.js` | `queryCandidates` ile aday havuzunu daraltma |
| `../data/csv-loader.js` | ArÅŸiv satÄ±rlarÄ±/kolonlarÄ±, CSV yÃ¼kleme ve satÄ±r alanÄ± okuma |
| `./groups.js` | Market gruplarÄ±, kolon eÅŸlemesi, aktif grup Ã¼retimi |
| `../ui/render-cards.js` | Market kartlarÄ± ve market renk tonu |
| `../ui/render-table.js` | SonuÃ§ sayfasÄ±nÄ± Ã§izme |
| `../ui/render-dashboard.js` | Ä°statistik, dashboard, oran frekansÄ± ve skor Ä±sÄ± haritasÄ± |
| `../ui/render-history.js` | Analiz geÃ§miÅŸine kayÄ±t ekleme |
| `../mackolik/scraper.js` | Durum mesajÄ± gÃ¶sterme |
| `../core/dom.js` | GÃ¼venli DOM helper'Ä± `h` |
| `./backtest.js` | Backtest panelini sonuÃ§larla Ã§alÄ±ÅŸtÄ±rma |
| `./ml-model.js` | Model hazÄ±rlama, tahmin, AI paneli ve AI backtest gÃ¶rÃ¼nÃ¼mÃ¼ |

Not: Bu tablo statik import listesidir. KullanÄ±lmayan import/dead-code doÄŸrulamasÄ± bu fazÄ±n kapsamÄ±na dahil edilmedi.

### 3.2 Global namespace Ã¼zerinden kullanÄ±lan modÃ¼ller

`main.js`, aÅŸaÄŸÄ±daki modÃ¼lleri `window.EXOR` Ã¼zerinde yayÄ±nlÄ±yor:

- `window.EXOR.score`: `trLower`, `skorNormalize`
- `window.EXOR.stats`: `wilsonInterval`, `wilsonLower`
- `window.EXOR.analysisMatcher`: oran karÅŸÄ±laÅŸtÄ±rma, filtre, maÃ§ kimliÄŸi, ortak oran ve marj hesaplarÄ±
- `window.EXOR.analysisStepped`: arÅŸiv tekilleÅŸtirme, indeks hazÄ±rlama, kombinasyon tarama ve kademeli sonuÃ§ state'i
- `window.EXOR.analysisRecommendations`: tekil market eÅŸleÅŸmesi ve Ã¶neri havuzu oluÅŸturma

Bu servisler ayrÄ±ca `main.js` iÃ§inde klasik global API uyumluluÄŸu iÃ§in tek tek `window.*` alanlarÄ±na da baÄŸlanÄ±yor. Refactor sÄ±rasÄ±nda yalnÄ±zca ES module import'larÄ±nÄ± deÄŸiÅŸtirmek yeterli olmayabilir; inline onclick ve eski global tÃ¼keticiler de korunmalÄ±.

## 4. Global state envanteri

### 4.1 DosyanÄ±n doÄŸrudan okuduÄŸu/yazdÄ±ÄŸÄ± `window.*` alanlarÄ±

Statik taramada 10 farklÄ± Ã¼st seviye alan gÃ¶rÃ¼ldÃ¼:

| Global | KullanÄ±m |
|---|---|
| `window.EXOR` | Score, stats, matcher, stepped ve recommendations servisleri |
| `window.aktifCsvKutulariniAl` | Dinamik CSV filtre kutularÄ±nÄ± okuma |
| `window.EXOR_MACKOLIK_DYNAMIC_ODDS` | Mackolik dinamik oranlarÄ±nÄ± filtreye dahil etme |
| `window.FIRO_TOPLU_ANALIZ_AKTIF` | Toplu/tekli analiz davranÄ±ÅŸÄ±nÄ± seÃ§me |
| `window.FIRO_TOPLU_FILTR_KEYS` | Toplu analizde etkin market anahtarlarÄ±nÄ± sÄ±nÄ±rlama |
| `window.__FIRO_INDEX_CORRECTNESS_CHECKED` | Ä°ndeksli sorgu ile tam taramayÄ± bir kez karÅŸÄ±laÅŸtÄ±rma bayraÄŸÄ± |
| `window.gruplar` | Kart renderer'a market gruplarÄ±nÄ± aktarma |
| `window.kartlariGoster` | KartlarÄ± Ã§izme ve KDO seÃ§imi sonrasÄ± gÃ¼ncelleme |
| `window.mackolikTopluOranOku` | Ã–neri kartÄ±na mevcut bÃ¼lten oranÄ±nÄ± ekleme |
| `window.sutunSirala` | Tablo baÅŸlÄ±ÄŸÄ± tÄ±klamasÄ±nda sÄ±ralama |

### 4.2 DosyanÄ±n kendi module state'i ve window kÃ¶prÃ¼leri

Dosya Ã¼st seviyede ÅŸu export state'lerini tutar ve `Object.defineProperties(window, ...)` ile eski global API'ye aÃ§ar:

- `TUM_ESLESENLER`
- `GORUNEN_ESLESENLER`
- `SON_ARAMA_ORAN_ESLESTIRMESI`
- `AKTIF_KART_FILTRE`
- `SIRALAMA_SUTUN`
- `SIRALAMA_YON`
- `GUNCEL_SAYFA`
- `SAYFA_BASI`

Ä°lk yedi alanÄ±n getter/setter kÃ¶prÃ¼sÃ¼ vardÄ±r; `SAYFA_BASI` salt okunur getter olarak tanÄ±mlanmÄ±ÅŸtÄ±r. AyrÄ±ca `eslestir()` iÃ§inde `targets`, `aktifGruplar`, `marketSonuclari`, `tekilMap`, `adaylar`, `kademeliSonuclar` gibi Ã§ok sayÄ±da closure state'i oluÅŸur. Bunlar doÄŸrudan global deÄŸildir ama UI callback'leri tarafÄ±ndan yakalandÄ±klarÄ± iÃ§in fonksiyonlarÄ± dosya dÄ±ÅŸÄ±na taÅŸÄ±rken aÃ§Ä±kÃ§a parametreye dÃ¶nÃ¼ÅŸtÃ¼rÃ¼lmeleri gerekir.

## 5. Yan etkiler ve I/O

| Ä°ÅŸlem | Nerede | SÄ±nÄ±f |
|---|---|---|
| `document.getElementById/querySelector/querySelectorAll` | Her iki ana fonksiyon | DOM okuma |
| `replaceChildren`, `appendChild`, `insertBefore`, `remove`, `style`, `classList`, event listener | `eslestir`, `onerileriOlustur`, KDO callback'leri | DOM mutasyonu |
| `localStorage.getItem/setItem` | Kademeli analiz kaydÄ± ve geÃ§miÅŸ sayÄ±sÄ± | KalÄ±cÄ±lÄ±k; key: `firo_kademeli_oran_analizleri_v1`, en fazla 100 kayÄ±t |
| `csvYukle()` | `eslestir` | Veri yÃ¼kleme/depodan okuma; bu dosyada doÄŸrudan HTTP Ã§aÄŸrÄ±sÄ± gÃ¶rÃ¼nmÃ¼yor |
| `ensureMLModel/predictMatch` | `eslestir` | Model hazÄ±rlama ve yerel hesaplama |
| `exorAnalizGecmisineEkle()` | `eslestir` | GeÃ§miÅŸ modÃ¼lÃ¼ne dolaylÄ± kayÄ±t |
| `showProgress/updateProgress/hideProgress` | `eslestir` | Ä°lerleme UI'si |
| `console.info/warn/error` | `eslestir`, Ã¶neri hazÄ±rlÄ±ÄŸÄ± | TanÄ±lama/log |
| `fetch`, `XMLHttpRequest`, `indexedDB` doÄŸrudan kullanÄ±mÄ± | Dosya genelinde | Statik taramada bulunmadÄ± |

AÄŸ isteÄŸi bu dosyada doÄŸrudan yapÄ±lmÄ±yor. Ancak `csvYukle`, model hazÄ±rlama veya Ã§aÄŸrÄ±lan alt modÃ¼llerin kendi iÃ§ I/O davranÄ±ÅŸlarÄ± bu dosyanÄ±n statik kapsamÄ± dÄ±ÅŸÄ±ndadÄ±r; dolayÄ±sÄ±yla â€œtÃ¼m Ã§aÄŸrÄ± zincirinde aÄŸ yokâ€ sonucu Ã§Ä±karÄ±lmamalÄ±dÄ±r.

## 6. BaÄŸÄ±mlÄ±lÄ±k grafiÄŸi

```mermaid
graph TD
  MAIN[main.js] --> E[eslestir.js]
  BUL[ Mackolik bulletin.js ] --> E
  HIST[render-history.js] --> E

  E --> ROW[arsivSatiriniNesneyeCevir]
  E --> CSV[csv-loader.js]
  E --> IDX[indexes.js]
  E --> GR[groups.js]
  E --> MAT[matcher.js via window.EXOR]
  E --> STEP[stepped.js via window.EXOR]
  E --> REC[recommendations.js via window.EXOR]
  E --> ML[ml-model.js]
  E --> UI[UI render modules]
  E --> STORE[localStorage + render-history]
  E --> SCR[scraper.js status]

  E --> O[onerileriOlustur]
  O --> REC
  O --> MAT
  O --> STATS[core/stats.js via window.EXOR]
  O --> DOM[document / DOM events]

  STEP --> MAT
  REC --> MAT
  GR --> SCORE[core/score.js]
  MAT --> SCORE
  MAT --> CSV
  UI --> DOM
```

## 7. Kritik baÄŸÄ±mlÄ±lÄ±klar ve taÅŸÄ±nabilirlik

### GÃ¼venle ayrÄ±ÅŸtÄ±rÄ±labilecek adaylar

1. **SatÄ±r adaptÃ¶rÃ¼:** `arsivSatiriniNesneyeCevir` saf dÃ¶nÃ¼ÅŸÃ¼mdÃ¼r. `CSV_COLS` baÄŸÄ±mlÄ±lÄ±ÄŸÄ± aÃ§Ä±k parametreye Ã§evrilerek `data/row-adapter.js` veya benzeri bir veri katmanÄ±na taÅŸÄ±nabilir.
2. **Filtre okuma:** `getVal` ve 90â€“115 aralÄ±ÄŸÄ±ndaki DOM input okuma bloÄŸu, tek bir `readMatchFilters(document)` adaptÃ¶rÃ¼ne alÄ±nabilir. DOM baÄŸÄ±mlÄ±lÄ±ÄŸÄ± sÄ±nÄ±rlandÄ±rÄ±lÄ±r.
3. **Saf eÅŸleÅŸme koordinasyonu:** `marketSonuclari`, `tekilMap`, tam/yakÄ±n eÅŸleÅŸme ve tanÄ±lama hesaplarÄ± DOM'dan ayrÄ±lÄ±p `analysis/match-service.js` iÃ§inde test edilebilir. Mevcut matcher fonksiyonlarÄ± tekrar yazÄ±lmamalÄ±; servis bunlarÄ± Ã§aÄŸÄ±rmalÄ±.
4. **Ã–neri veri modeli:** `onerileriOlustur` iki parÃ§aya ayrÄ±lmalÄ±: saf `buildRecommendations(context)` ve DOM tabanlÄ± `renderRecommendations(panel, viewModel)`. Mevcut `recommendations.js` hesaplama iÅŸlevleri yeniden kullanÄ±lmalÄ±.
5. **Kademeli analiz gÃ¶rÃ¼nÃ¼mÃ¼:** SatÄ±r 391â€“588 civarÄ±ndaki geÃ§miÅŸ kayÄ±t ve KDO kart DOM'u, `ui/render-stepped-analysis.js` gibi ayrÄ± renderer'a alÄ±nabilir. Renderer'a aÃ§Ä±k veri ve callback parametreleri verilmeli.
6. **Kalite/ortaklÄ±k panelleri:** EÅŸleÅŸme kalitesi ve ortak market Ã¶zeti ayrÄ± UI renderer fonksiyonlarÄ±na taÅŸÄ±nabilir.

### DoÄŸrudan taÅŸÄ±nmamasÄ± gereken / Ã¶nce sÃ¶zleÅŸmesi netleÅŸtirilmesi gerekenler

- `eslestir()` orkestratÃ¶rÃ¼ bir anda baÅŸka dosyaya taÅŸÄ±nmamalÄ±. Ã–nce input, service, view-model ve renderer sÄ±nÄ±rlarÄ± tanÄ±mlanmalÄ±.
- `selectKdo` callback'i yalnÄ±zca kendi satÄ±rÄ±nda gÃ¶rÃ¼nse de `marketSonuclari`, `targets`, `aktifKeys`, `TUM_ESLESENLER`, sayfalama state'i ve global kart renderer'Ä±nÄ± yakalar. AÃ§Ä±k bir `KdoSelectionContext` olmadan taÅŸÄ±nmasÄ± risklidir.
- `onerileriOlustur` toplu ve tekli analiz iÃ§in iki ayrÄ± davranÄ±ÅŸ koluna sahip. Toplu analiz `_bulkOneriGruplari` ve `_bulkOneriler` panel alanlarÄ±nÄ± tÃ¼keten baÅŸka modÃ¼llerle sÃ¶zleÅŸmelidir; bunlar kontrol edilmeden API deÄŸiÅŸmemeli.
- `TUM_ESLESENLER` ve diÄŸer export state'leri klasik global getter/setter kÃ¶prÃ¼sÃ¼ne baÄŸlÄ±. Ä°sim veya mutasyon semantiÄŸi deÄŸiÅŸirse tablo, sayfalama, filtre ve inline handler tÃ¼keticileri etkilenebilir.
- `matcher.js`, `stepped.js`, `recommendations.js` zaten ayrÄ± modÃ¼ller. Refactor adÄ± altÄ±nda bunlarÄ±n algoritmalarÄ±nÄ± yeniden yazmak yerine mevcut API'leri koruyup orkestratÃ¶rden Ã§aÄŸÄ±rmak daha gÃ¼venli.

## 8. Test edilebilirlik planÄ±

| AyrÄ±ÅŸtÄ±rÄ±lacak parÃ§a | Ã–nerilen test |
|---|---|
| `arsivSatiriniNesneyeCevir` | Normal satÄ±r kopyasÄ±, kompakt satÄ±r kolon aÃ§Ä±lÄ±mÄ±, eksik/null alan |
| Filtre input adaptÃ¶rÃ¼ | BoÅŸ input, virgÃ¼llÃ¼ oran, tarih/score normalizasyonu, eksik DOM elemanÄ± |
| Market eÅŸleÅŸme servisi | Birebir Ã¶nceliÄŸi, Â±0,05 fallback, farklÄ± marketlerin baÄŸÄ±msÄ±zlÄ±ÄŸÄ±, tekil maÃ§ kimliÄŸiyle deduplikasyon |
| Ortak market view-model | Ã‡akÄ±ÅŸan market seÃ§imleri, 0 eÅŸleÅŸme, eksik skor ve daÄŸÄ±lÄ±m toplamÄ± |
| Kademeli analiz | 1..N kombinasyonlarÄ±, 10 oran sÄ±nÄ±rÄ±, aynÄ± market ve farklÄ± market ayrÄ±mÄ±, kayÄ±t imzasÄ± |
| Ã–neri hesaplama | Tekli/toplu mod, Wilson sÄ±ralamasÄ±, market baÅŸÄ±na tek tercih, marjsÄ±z olasÄ±lÄ±k yokluÄŸu |
| UI renderer'larÄ± | jsdom ile doÄŸru panel, boÅŸ durum, KDO click/keyboard, tablo state'i |
| OrkestratÃ¶r | BaÅŸarÄ±lÄ± akÄ±ÅŸ, CSV hatasÄ±, AI hatasÄ±, matcher hatasÄ±, finally iÃ§inde progress kapanmasÄ± |

Ã–zellikle mevcut `eslestir()` catch bloÄŸu hatayÄ± kullanÄ±cÄ±ya gÃ¶steriyor fakat yeniden fÄ±rlatmÄ±yor. Yeni servis/orkestratÃ¶r sÃ¶zleÅŸmesi tasarlanÄ±rken bu davranÄ±ÅŸÄ±n korunup korunmayacaÄŸÄ± aÃ§Ä±kÃ§a kararlaÅŸtÄ±rÄ±lmalÄ±.

## 9. Risk deÄŸerlendirmesi

<badge>YÃœKSEK</badge>

| Risk alanÄ± | Seviye | GerekÃ§e |
|---|---|---|
| OrkestratÃ¶r boyutu | YÃ¼ksek | 607 satÄ±r; veri, analiz, AI, UI, kalÄ±cÄ±lÄ±k ve hata akÄ±ÅŸÄ± aynÄ± fonksiyonda |
| Global state | YÃ¼ksek | 10 doÄŸrudan window anahtarÄ± + 8 dÄ±ÅŸa aÃ§Ä±lan modÃ¼l state'i; `window.EXOR` altÄ±nda servis namespace'leri |
| DOM/iÅŸ mantÄ±ÄŸÄ± karÄ±ÅŸÄ±mÄ± | YÃ¼ksek | EÅŸleÅŸme algoritmasÄ± ile panel Ã¼retimi ve event handler'lar iÃ§ iÃ§e |
| Closure yakalamalarÄ± | YÃ¼ksek | KDO callback'leri Ã§ok sayÄ±da yerel state'i yakalÄ±yor |
| ModÃ¼l sÄ±nÄ±rlarÄ± | Orta | Matcher/stepped/recommendations ayrÄ±lmÄ±ÅŸ; fakat global kÃ¶prÃ¼ler Ã¼zerinden kullanÄ±lÄ±yor |
| Saf yardÄ±mcÄ± testleri | DÃ¼ÅŸÃ¼k | SatÄ±r dÃ¶nÃ¼ÅŸtÃ¼rÃ¼cÃ¼ ve bazÄ± hesap closure'larÄ± kolay izole edilebilir |
| AÄŸ baÄŸÄ±mlÄ±lÄ±ÄŸÄ± | DÃ¼ÅŸÃ¼k (bu dosyada) | DoÄŸrudan fetch/XHR yok; dolaylÄ± yÃ¼kleme zinciri ayrÄ±ca incelenmeli |

## 10. Ã–nerilen refactor sÄ±rasÄ±

1. **Ã–nce karakterizasyon testleri:** Mevcut Ã§Ä±ktÄ±, global state geÃ§iÅŸi, localStorage kayÄ±t formatÄ± ve KDO davranÄ±ÅŸÄ± testlerle sabitlenmeli.
2. **Saf satÄ±r adaptÃ¶rÃ¼ ve filtre okuma:** En dÃ¼ÅŸÃ¼k riskli sÄ±nÄ±rlarÄ± ayÄ±r.
3. **EÅŸleÅŸme servis katmanÄ±:** Aday filtreleme, market eÅŸleÅŸmesi, deduplikasyon ve tanÄ±lama iÃ§in aÃ§Ä±k input/output sÃ¶zleÅŸmesi kur.
4. **Kademeli analiz renderer'Ä±:** HesaplamayÄ± `stepped.js`'de tut; DOM Ã¼retimini UI modÃ¼lÃ¼ne taÅŸÄ±.
5. **Ã–neri view-model + renderer:** Tekli/toplu mod ayrÄ±mÄ±nÄ± ve panel Ã¼zerindeki mevcut alan sÃ¶zleÅŸmesini koru.
6. **OrkestratÃ¶rÃ¼ incelt:** En son `eslestir()` yalnÄ±zca input â†’ service â†’ render â†’ state akÄ±ÅŸÄ±nÄ± yÃ¶netsin.
7. Her adÄ±mda testleri Ã§alÄ±ÅŸtÄ±r ve mevcut performans Ã¶lÃ§Ã¼mÃ¼nÃ¼ karÅŸÄ±laÅŸtÄ±r; tek seferde bÃ¼yÃ¼k dosya taÅŸÄ±masÄ± yapma.

## 11. SÄ±nÄ±rlar ve doÄŸrulama notu

Bu rapor mevcut Ã§alÄ±ÅŸma aÄŸacÄ±ndaki `dist/js/analysis/eslestir.js`, iliÅŸkili analiz modÃ¼lleri ve `main.js` kÃ¶prÃ¼lerinin statik incelenmesine dayanÄ±r. Uygulama Ã§alÄ±ÅŸtÄ±rÄ±lmadÄ±; davranÄ±ÅŸsal test, coverage Ã¶lÃ§Ã¼mÃ¼, tÃ¼m Ã§aÄŸrÄ± zincirinde I/O takibi veya performans benchmark'Ä± yapÄ±lmadÄ±. Ã‡alÄ±ÅŸma aÄŸacÄ±nda Ã¶nceden var olan deÄŸiÅŸiklikler bulunduÄŸu iÃ§in bu fazda kaynak dosyalara mÃ¼dahale edilmedi.

**Faz 35 sonucu:** Refactor teknik olarak mÃ¼mkÃ¼n; ancak doÄŸrudan parÃ§alama yerine Ã¶nce mevcut davranÄ±ÅŸÄ±n testlerle sabitlenmesi ve DOM/state sÄ±nÄ±rlarÄ±nÄ±n aÃ§Ä±k API'lere dÃ¶nÃ¼ÅŸtÃ¼rÃ¼lmesi gerekiyor. Onay gelmeden refactor'a geÃ§ilmemeli.
