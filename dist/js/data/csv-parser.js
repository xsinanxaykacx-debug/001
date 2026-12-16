const FUTBOL_CSV_BASLIKLARI = [
  "Maç Sonucu | 1","Maç Sonucu | X","Maç Sonucu | 2",
  "Çifte Şans | 1-X","Çifte Şans | 1-2","Çifte Şans | X-2",
  "Handikaplı Maç Sonucu (0:2) | 1","Handikaplı Maç Sonucu (0:2) | X","Handikaplı Maç Sonucu (0:2) | 2",
  "Handikaplı Maç Sonucu (0:1) | 1","Handikaplı Maç Sonucu (0:1) | X","Handikaplı Maç Sonucu (0:1) | 2",
  "Handikaplı Maç Sonucu (1:0) | 1","Handikaplı Maç Sonucu (1:0) | X","Handikaplı Maç Sonucu (1:0) | 2",
  "Handikaplı Maç Sonucu (2:0) | 1","Handikaplı Maç Sonucu (2:0) | X","Handikaplı Maç Sonucu (2:0) | 2",
  "İlk Yarı/Maç Sonucu | 1/1","İlk Yarı/Maç Sonucu | 1/X","İlk Yarı/Maç Sonucu | 1/2","İlk Yarı/Maç Sonucu | X/1","İlk Yarı/Maç Sonucu | X/X","İlk Yarı/Maç Sonucu | X/2","İlk Yarı/Maç Sonucu | 2/1","İlk Yarı/Maç Sonucu | 2/X","İlk Yarı/Maç Sonucu | 2/2",
  "Maç Sonucu ve (1,5) Alt/Üst | 1 ve Alt","Maç Sonucu ve (1,5) Alt/Üst | X ve Alt","Maç Sonucu ve (1,5) Alt/Üst | 2 ve Alt","Maç Sonucu ve (1,5) Alt/Üst | 1 ve Üst","Maç Sonucu ve (1,5) Alt/Üst | X ve Üst","Maç Sonucu ve (1,5) Alt/Üst | 2 ve Üst",
  "Maç Sonucu ve (2,5) Alt/Üst | 1 ve Alt","Maç Sonucu ve (2,5) Alt/Üst | X ve Alt","Maç Sonucu ve (2,5) Alt/Üst | 2 ve Alt","Maç Sonucu ve (2,5) Alt/Üst | 1 ve Üst","Maç Sonucu ve (2,5) Alt/Üst | X ve Üst","Maç Sonucu ve (2,5) Alt/Üst | 2 ve Üst",
  "Maç Sonucu ve (3,5) Alt/Üst | 1 ve Alt","Maç Sonucu ve (3,5) Alt/Üst | X ve Alt","Maç Sonucu ve (3,5) Alt/Üst | 2 ve Alt","Maç Sonucu ve (3,5) Alt/Üst | 1 ve Üst","Maç Sonucu ve (3,5) Alt/Üst | X ve Üst","Maç Sonucu ve (3,5) Alt/Üst | 2 ve Üst",
  "Maç Sonucu ve (4,5) Alt/Üst | 1 ve Alt","Maç Sonucu ve (4,5) Alt/Üst | X ve Alt","Maç Sonucu ve (4,5) Alt/Üst | 2 ve Alt","Maç Sonucu ve (4,5) Alt/Üst | 1 ve Üst","Maç Sonucu ve (4,5) Alt/Üst | X ve Üst","Maç Sonucu ve (4,5) Alt/Üst | 2 ve Üst",
  "İlk Gol | 1","İlk Gol | Olmaz","İlk Gol | 2",
  "0,5 Alt/Üst | Alt","1,5 Alt/Üst | Alt","1,5 Alt/Üst | Üst","2,5 Alt/Üst | Alt","2,5 Alt/Üst | Üst","3,5 Alt/Üst | Alt","3,5 Alt/Üst | Üst","4,5 Alt/Üst | Alt","4,5 Alt/Üst | Üst","5,5 Alt/Üst | Alt","5,5 Alt/Üst | Üst",
  "Karşılıklı Gol | Var","Karşılıklı Gol | Yok",
  "Toplam Gol Aralığı | 0-1 Gol","Toplam Gol Aralığı | 2-3 Gol","Toplam Gol Aralığı | 4-5 Gol","Toplam Gol Aralığı | 6+ Gol",
  "1. Yarı Sonucu | 1","1. Yarı Sonucu | X","1. Yarı Sonucu | 2",
  "1. Yarı Çifte Şans | 1-X","1. Yarı Çifte Şans | 1-2","1. Yarı Çifte Şans | X-2",
  "2. Yarı Sonucu | 1","2. Yarı Sonucu | X","2. Yarı Sonucu | 2",
  "1. Yarı 0,5 Alt/Üst | Alt","1. Yarı 0,5 Alt/Üst | Üst","1. Yarı 1,5 Alt/Üst | Alt","1. Yarı 1,5 Alt/Üst | Üst","1. Yarı 2,5 Alt/Üst | Alt","1. Yarı 2,5 Alt/Üst | Üst",
  "Evsahibi 1,5 Alt/Üst | Alt","Evsahibi 1,5 Alt/Üst | Üst",
  "Tek/Çift | Tek","Tek/Çift | Çift",
  "Maç Skoru | 1-0","Maç Skoru | 2-0","Maç Skoru | 2-1","Maç Skoru | 3-0","Maç Skoru | 3-1","Maç Skoru | 3-2","Maç Skoru | 4-0","Maç Skoru | 4-1","Maç Skoru | 4-2","Maç Skoru | 5-0","Maç Skoru | 5-1","Maç Skoru | 6-0","Maç Skoru | 0-0","Maç Skoru | 1-1","Maç Skoru | 2-2","Maç Skoru | 3-3","Maç Skoru | 0-1","Maç Skoru | 0-2","Maç Skoru | 1-2","Maç Skoru | 0-3","Maç Skoru | 1-3","Maç Skoru | 2-3","Maç Skoru | 0-4","Maç Skoru | 1-4","Maç Skoru | 2-4","Maç Skoru | 0-5","Maç Skoru | 1-5","Maç Skoru | 0-6","Maç Skoru | Diğer",
  "Gol Atacak Takımlar | Yalnız 1","Gol Atacak Takımlar | Yalnız 2","Gol Atacak Takımlar | Her İkisi","Gol Atacak Takımlar | Hiçbiri",
  "Daha Çok Gol Olacak Yarı | 1.Y","Daha Çok Gol Olacak Yarı | Eşit","Daha Çok Gol Olacak Yarı | 2.Y",
  "0,5 Alt/Üst | Üst","Deplasman 1,5 Alt/Üst | Alt","Deplasman 1,5 Alt/Üst | Üst","Deplasman 2,5 Alt/Üst | Alt","Deplasman 2,5 Alt/Üst | Üst","Evsahibi 2,5 Alt/Üst | Alt","Evsahibi 2,5 Alt/Üst | Üst","Deplasman 0,5 Alt/Üst | Alt","Deplasman 0,5 Alt/Üst | Üst","6,5 Alt/Üst | Alt","6,5 Alt/Üst | Üst",
  "Evsahibi Gol Yemez | Evet","Evsahibi Gol Yemez | Hayır","Deplasman Gol Yemez | Evet","Deplasman Gol Yemez | Hayır","Uzatma Oynanır | Evet","Uzatma Oynanır | Hayır",
  "(8,5) Korner Alt/Üst | Alt","(8,5) Korner Alt/Üst | Üst","(9,5) Korner Alt/Üst | Alt","(9,5) Korner Alt/Üst | Üst","(10,5) Korner Alt/Üst | Alt","(10,5) Korner Alt/Üst | Üst","1.Yarı (4,5) Korner Alt/Üst | Alt","1.Yarı (4,5) Korner Alt/Üst | Üst","1.Yarı (5,5) Korner Alt/Üst | Alt","1.Yarı (5,5) Korner Alt/Üst | Üst",
  "En Çok Korner | 1","En Çok Korner | X","En Çok Korner | 2","1. Yarı En Çok Korner | 1","1. Yarı En Çok Korner | X","1. Yarı En Çok Korner | 2","İlk Korner | 1","İlk Korner | Olmaz","İlk Korner | 2","Toplam Korner Aralığı | 0-8","Toplam Korner Aralığı | 9-11","Toplam Korner Aralığı | 12+",
  "(2,5) Kart Alt/Üst | Alt","(2,5) Kart Alt/Üst | Üst","(3,5) Kart Alt/Üst | Alt","(3,5) Kart Alt/Üst | Üst","Kırmızı Kart | Var","Kırmızı Kart | Yok",
  "(11,5) Korner Alt/Üst | Alt","(11,5) Korner Alt/Üst | Üst","(12,5) Korner Alt/Üst | Alt","(12,5) Korner Alt/Üst | Üst","1.Yarı (6,5) Korner Alt/Üst | Alt","1.Yarı (6,5) Korner Alt/Üst | Üst",
  "(1,5) Kart Alt/Üst | Alt","(1,5) Kart Alt/Üst | Üst","(4,5) Kart Alt/Üst | Alt","(4,5) Kart Alt/Üst | Üst","(5,5) Kart Alt/Üst | Alt","(5,5) Kart Alt/Üst | Üst","(6,5) Kart Alt/Üst | Alt","(6,5) Kart Alt/Üst | Üst","(7,5) Kart Alt/Üst | Alt","(7,5) Kart Alt/Üst | Üst",
  "Evsahibi 0,5 Alt/Üst | Alt","Evsahibi 0,5 Alt/Üst | Üst","Evsahibi 3,5 Alt/Üst | Alt","Evsahibi 3,5 Alt/Üst | Üst",
  "1. Yarı Korner Aralığı | 0-4","1. Yarı Korner Aralığı | 5-6","1. Yarı Korner Aralığı | 7+",
  "Deplasman 3,5 Alt/Üst | Alt","Deplasman 3,5 Alt/Üst | Üst","1.Yarı (3,5) Korner Alt/Üst | Alt","1.Yarı (3,5) Korner Alt/Üst | Üst","(8,5) Kart Alt/Üst | Alt","(8,5) Kart Alt/Üst | Üst",
  "Handikaplı Maç Sonucu (0:3) | 1","Handikaplı Maç Sonucu (0:3) | X","Handikaplı Maç Sonucu (0:3) | 2",
  "Evsahibi 4,5 Alt/Üst | Alt","Evsahibi 4,5 Alt/Üst | Üst",
  "Handikaplı Maç Sonucu (3:0) | 1","Handikaplı Maç Sonucu (3:0) | X","Handikaplı Maç Sonucu (3:0) | 2",
  "Deplasman 4,5 Alt/Üst | Üst",
  "Handikaplı Maç Sonucu (0:4) | 1","Handikaplı Maç Sonucu (0:4) | X","Handikaplı Maç Sonucu (0:4) | 2",
  "Handikaplı Maç Sonucu (0:5) | 1","Handikaplı Maç Sonucu (0:5) | X","Handikaplı Maç Sonucu (0:5) | 2",
  "Handikaplı Maç Sonucu (4:0) | 1","Handikaplı Maç Sonucu (4:0) | X","Handikaplı Maç Sonucu (4:0) | 2",
  "7,5 Alt/Üst | Alt","7,5 Alt/Üst | Üst",
  "1. Yarı Alt/Üst (3,5) | Alt","1. Yarı Alt/Üst (3,5) | Üst",
  "Evsahibi Gol Yemeden Kazanır | Evet","Evsahibi Gol Yemeden Kazanır | Hayır","Deplasman Gol Yemeden Kazanır | Evet","Deplasman Gol Yemeden Kazanır | Hayır",
  "(9,5) Kart Alt/Üst | Alt","(9,5) Kart Alt/Üst | Üst",
  "1. Yarı Toplam Gol Sayısı | 0 Gol","1. Yarı Toplam Gol Sayısı | 1 Gol","1. Yarı Toplam Gol Sayısı | 2+ Gol",
  "8,5 Alt/Üst | Alt","8,5 Alt/Üst | Üst",
  "(7,5) Korner Alt/Üst | Alt","(7,5) Korner Alt/Üst | Üst"
]

const HARIC_TUTULAN_SUTUNLAR = new Set([
  "tarih",
  "saat",
  "lig/sezon",
  "ev sahibi",
  "deplasman",
  "maç",
  "i̇y skor",
  "iy skor",
  "skor",
  "maç durumu",
  "maç i̇d",
  "maç id",
  "i̇ddaa kodu",
  "iddaa kodu",
  "kaynak url",
  "arşiv sayfa durumu",
  "arsiv sayfa durumu"
])

function futbolBaslikMi(baslik) {
  const b = String(baslik || "").trim();
  if (!b) return false;
  const norm = b.toLocaleLowerCase("tr-TR");
  if (HARIC_TUTULAN_SUTUNLAR.has(norm)) return false;
  if (/Periyot|Sayı|148,5|149,5|150,5|151,5|152,5|153,5|73,5|74,5|75,5|76,5|77,5|78,5|79,5|71,5|72,5|Uzt\. Dahil/i.test(b)) {
    return false;
  }
  return true;
}

function detectCSVDelimiter(source) {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (inQuotes && source[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (c === "\n" || c === "\r")) break;
    else if (!inQuotes && Object.prototype.hasOwnProperty.call(counts, c)) counts[c]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : ",";
}

function parseCSV(text) {
  const delimiter = detectCSVDelimiter(text);
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delimiter) { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function parseCSVAsync(source) {
  if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL.createObjectURL !== "function") {
    return Promise.resolve(parseCSV(source));
  }
  const workerCode = String.raw\`self.onmessage = function(event) {
    const source = event.data, rows = [];
    const counts = { ",": 0, ";": 0, "\\t": 0 };
    let quoted = false;
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (c === '"') {
        if (quoted && source[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted && (c === "\\n" || c === "\\r")) break;
      else if (!quoted && Object.prototype.hasOwnProperty.call(counts, c)) counts[c]++;
    }
    const delimiter = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
      ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ",";
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (inQuotes) {
        if (c === '"') {
          if (source[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === delimiter) { row.push(field); field = ""; }
      else if (c === "\\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\\r") field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    self.postMessage(rows);
  };\`;
  return new Promise(resolve => {
    let worker, workerUrl;
    const fallback = () => resolve(parseCSV(source));
    try {
      workerUrl = URL.createObjectURL(new Blob([workerCode], { type: "text/javascript" }));
      worker = new Worker(workerUrl);
    } catch (e) {
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      fallback();
      return;
    }
    const cleanup = () => { worker.terminate(); URL.revokeObjectURL(workerUrl); };
    worker.onmessage = event => { cleanup(); resolve(event.data); };
    worker.onerror = () => { cleanup(); fallback(); };
    try { worker.postMessage(source); }
    catch (e) { cleanup(); fallback(); }
  });
}

export { parseCSV, parseCSVAsync, parseCSVStream, futbolBaslikMi, HARIC_TUTULAN_SUTUNLAR, FUTBOL_CSV_BASLIKLARI };


// Büyük arşivleri tüm metin ve hücre dizisini bellekte tutmadan satır satır işler.
async function parseCSVStream(response, onRow) {
  if (!response?.body?.getReader || typeof TextDecoder === "undefined") {
    const source = await response.text();
    const rows = await parseCSVAsync(source);
    for (const row of rows) onRow(row);
    return rows.length;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let field = "";
  let row = [];
  let inQuotes = false;
  let quotePending = false;
  let firstCharacter = true;
  let rowCount = 0;
  let delimiter = null;
  let probe = "";

  const parseChunk = chunk => {
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (quotePending) {
        quotePending = false;
        if (c === '"') { field += '"'; continue; }
        inQuotes = false;
      }
      if (firstCharacter) {
        firstCharacter = false;
        if (c === "\uFEFF") continue;
      }
      if (inQuotes) {
        if (c === '"') {
          if (i + 1 < chunk.length) {
            if (chunk[i + 1] === '"') { field += '"'; i++; }
            else inQuotes = false;
          } else quotePending = true;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === delimiter) { row.push(field); field = ""; }
      else if (c === "\n") {
        row.push(field);
        onRow(row);
        rowCount++;
        row = [];
        field = "";
      } else if (c !== "\r") field += c;
    }
  };

  const consume = chunk => {
    if (delimiter !== null) {
      parseChunk(chunk);
      return;
    }
    probe += chunk;
    const newline = probe.indexOf("\n");
    if (newline < 0) return;
    delimiter = detectCSVDelimiter(probe.slice(0, newline));
    const buffered = probe;
    probe = "";
    parseChunk(buffered);
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value?.length) consume(decoder.decode(value, { stream: true }));
    }
    const tail = decoder.decode();
    if (tail) consume(tail);
    if (delimiter === null && probe) {
      delimiter = detectCSVDelimiter(probe);
      parseChunk(probe);
      probe = "";
    }
    if (quotePending) { quotePending = false; inQuotes = false; }
    if (field.length || row.length) {
      row.push(field);
      onRow(row);
      rowCount++;
    }
    return rowCount;
  } catch (error) {
    try { await reader.cancel(); } catch (_) {}
    throw error;
  } finally {
    reader.releaseLock?.();
  }
}
