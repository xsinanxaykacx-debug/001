const MARKET_DEFS = [["IY1","İY1"],["IYX","İYX"],["IY2","İY2"],["MS1","MS1"],["MSX","MSX"],["MS2","MS2"],["KGVar","KGV"],["KGYok","KGY"],["A05Alt","0,5A"],["A05Ust","0,5Ü"],["A15Alt","1,5A"],["A15Ust","1,5Ü"],["A25Alt","2,5A"],["A25Ust","2,5Ü"],["A35Alt","3,5A"],["A35Ust","3,5Ü"]];
export function parseArchiveMinute(value) {
  if (Number.isFinite(Number(value)) && String(value).trim() !== "") { const n=Math.floor(Number(value)); if(n<=0)return null; const base=n>120?120:n>90&&n<100?90:0; return {index:n,label:base?base+"+"+(n-base):String(n)}; }
  const m=String(value??"").trim().replace(/['’′]/g,"").match(/^(\d{1,3})(?:\s*\+\s*(\d{1,2}))?$/);
  if(!m)return null; const base=Number(m[1]),extra=Number(m[2]||0),index=base+extra;
  if(base<1||base>135||extra>15)return null; const offset=extra?base:index>120?120:index>90&&index<100?90:0;
  return {index,label:offset?offset+"+"+(index-offset):String(index)};
}
export function normalizeArchiveDate(value) {
  const s=String(value??"").trim(); let m=s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if(m)return m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");
  m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); return m?m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0"):"";
}
export function createArchiveSnapshot(match,minuteValue,selectedMarkets,interval=1,timestamp=Date.now()) {
  if(!match||match.finished||!match.live)return null;
  const minute=parseArchiveMinute(minuteValue??match.label),step=Math.max(1,Number(interval)||1);
  if(!minute||minute.index%step!==0)return null;
  const odds={}; for(const key of selectedMarkets||[]){const n=Number(String(match.odds?.[key]??"").replace(",","."));if(Number.isFinite(n)&&n>1&&n<10000)odds[key]=n;}
  if(!Object.keys(odds).length)return null;
  return {matchId:String(match.id),date:normalizeArchiveDate(match.date),time:String(match.time||""),league:[match.country,match.league].filter(Boolean).join(" · "),home:String(match.home||""),away:String(match.away||""),minuteIndex:minute.index,minuteLabel:minute.label,timestamp:Number(timestamp)||Date.now(),score:String(match.score||""),odds};
}
export function mergeArchiveSnapshot(records,snapshot) {
  const list=Array.isArray(records)?records:[]; if(!snapshot?.matchId||!snapshot.date||!Number.isInteger(snapshot.minuteIndex))return list;
  const key=snapshot.date+"::"+snapshot.matchId,index=list.findIndex(r=>r.date+"::"+r.matchId===key);
  const row=index>=0?list[index]:{matchId:snapshot.matchId,date:snapshot.date,time:snapshot.time,league:snapshot.league,home:snapshot.home,away:snapshot.away,minutes:{}};
  Object.assign(row,{time:snapshot.time||row.time,league:snapshot.league||row.league,home:snapshot.home||row.home,away:snapshot.away||row.away});
  row.minutes=Object.assign({},row.minutes,{[String(snapshot.minuteIndex)]:{minuteIndex:snapshot.minuteIndex,minuteLabel:snapshot.minuteLabel,timestamp:snapshot.timestamp,score:snapshot.score,odds:Object.assign({},snapshot.odds)}});
  if(index>=0)list[index]=row;else list.push(row); return list;
}
const esc=v=>Array.from(String(v??"")).filter(ch=>{const cp=ch.codePointAt(0);return cp===9||cp===10||cp===13||(cp>=32&&cp<=0xD7FF)||(cp>=0xE000&&cp<=0xFFFD)||(cp>=0x10000&&cp<=0x10FFFF);}).join("").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
function colName(n){let out="";while(n>0){const r=(n-1)%26;out=String.fromCharCode(65+r)+out;n=Math.floor((n-1)/26);}return out;}
function cellXml(ref,v){if(v===null||v===undefined||v==="")return "";if(typeof v==="number"&&Number.isFinite(v))return '<c r="'+ref+'"><v>'+v+'</v></c>';return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';}
function sheetXml(rows,merges=[]){const body=rows.map((row,ri)=>'<row r="'+(ri+1)+'">'+row.map((v,ci)=>cellXml(colName(ci+1)+(ri+1),v)).join("")+'</row>').join("");const mergeXml=merges.length?'<mergeCells count="'+merges.length+'">'+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join("")+'</mergeCells>':'';return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'+body+'</sheetData><autoFilter ref="A2:'+colName(Math.max(1,rows[1]?.length||1))+Math.max(2,rows.length)+'"/>'+mergeXml+'</worksheet>';}
const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(bytes){let c=0xFFFFFFFF;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0;}
function zipStore(files){
 const enc=new TextEncoder(),local=[],central=[];let offset=0;const dosDate=((2026-1980)<<9)|(1<<5)|1;
 for(const [name,content] of files){const fn=enc.encode(name),data=enc.encode(content),crc=crc32(data),h=new Uint8Array(30+fn.length),v=new DataView(h.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x0800,true);v.setUint16(8,0,true);v.setUint16(10,0,true);v.setUint16(12,dosDate,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,fn.length,true);v.setUint16(28,0,true);h.set(fn,30);local.push(h,data);
  const ch=new Uint8Array(46+fn.length),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);cv.setUint16(12,0,true);cv.setUint16(14,dosDate,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,fn.length,true);cv.setUint16(30,0,true);cv.setUint16(32,0,true);cv.setUint16(34,0,true);cv.setUint16(36,0,true);cv.setUint32(38,0,true);cv.setUint32(42,offset,true);ch.set(fn,46);central.push(ch);offset+=h.length+data.length;
 }
 const cs=central.reduce((s,p)=>s+p.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,cs,true);ev.setUint32(16,offset,true);
 const out=new Uint8Array(offset+cs+22);let at=0;for(const p of [...local,...central,end]){out.set(p,at);at+=p.length;}return out;
}
export function buildOddsArchiveXlsx(records,selectedMarkets=null){
 const present=selectedMarkets||MARKET_DEFS.map(item=>item[0]);
 const markets=MARKET_DEFS.filter(item=>present.includes(item[0]));
 const maxMinute=Math.max(127,...(records||[]).flatMap(row=>Object.keys(row.minutes||{}).map(Number).filter(Number.isFinite)));
 const firstHeader=["","","","",""],secondHeader=["Tarih","Saat","Lig","Ev","Dep"];
 for(let minute=1;minute<=maxMinute;minute++){firstHeader.push("DK"+minute,...Array(Math.max(0,markets.length-1)).fill(""));for(const market of markets)secondHeader.push(market[1]);}
 const main=[firstHeader,secondHeader];
 const sorted=[...(records||[])].sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time)||a.home.localeCompare(b.home));
 for(const row of sorted){const wide=[row.date,row.time,row.league,row.home,row.away];for(let minute=1;minute<=maxMinute;minute++){const snap=row.minutes?.[String(minute)];for(const market of markets){const value=snap?.odds?.[market[0]],number=Number(value);wide.push(value!==null&&value!==undefined&&value!==""&&Number.isFinite(number)&&number>1?number:"");}}main.push(wide);}
 const merges=[];if(markets.length){for(let minute=0;minute<maxMinute;minute++){const first=6+minute*markets.length,last=first+markets.length-1;if(last>first)merges.push(colName(first)+"1:"+colName(last)+"1");}}
 const files=[
 ["[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
 ["_rels/.rels",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
 ["xl/workbook.xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Mac Ozeti" sheetId="1" r:id="rId1"/></sheets></workbook>'],
 ["xl/_rels/workbook.xml.rels",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
 ["xl/styles.xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
 ["xl/worksheets/sheet1.xml",sheetXml(main,merges)]
 ];return zipStore(files);
}
export const ODDS_ARCHIVE_MARKETS=MARKET_DEFS.map(([key,label])=>({key,label}));




