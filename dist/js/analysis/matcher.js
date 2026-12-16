import { aktifCsvKutulariniAl, CSV_COLS } from "../data/csv-loader.js?v=20261216-delimiter-auto2";
import { skorParcala, skorSonucKodu, skorNormalize, skorGolBilgisi, trLower } from "../core/score.js";
export { aktifCsvKutulariniAl };
const fullTimeScore=row=>row["Ms Skor"]??row["MS Skor"]??row["Skor"]??row["FT Skor"]??"";
const halfTimeScore=row=>row["1y Skor"]??row["İY Skor"]??row["1. Yarı Skor"]??row["HT Skor"]??"";
export const oranUygunMu=(v,h)=>Number.isFinite(v)&&h!==null&&Number.isFinite(h)&&Math.abs(v-h)<1e-9;
export const sayiAl=v=>{const n=Number(String(v??"").trim().replace(",","."));return String(v??"").trim()!==""&&Number.isFinite(n)?n:null;};
export function normMacKey(value){let normalized=String(value??"").normalize("NFD").toLocaleLowerCase("tr-TR").replace(/ı/g,"i"),plain="";for(const character of normalized){const code=character.charCodeAt(0);if(code<768||code>879)plain+=character;}return plain.trim().replace(/\s+/g," ");}
export function macKimligi(row){const id=String(row?.["Maç ID"]||row?.["Maç Id"]||"").trim();return id?"id:"+normMacKey(id):"match:"+[row?.["Tarih"],row?.["Saat"],row?.["Lig/Sezon"],row?.["Ev Sahibi"],row?.["Deplasman"],halfTimeScore(row),fullTimeScore(row)].map(normMacKey).join("|");}
export const skorAl=skorParcala, sonucKodu=skorSonucKodu;
export const golAraligi=t=>t<=1?"0-1":t<=3?"2-3":t<=5?"4-5":"6+";
export const altSinir=o=>Number((o-0.05).toFixed(2)),ustSinir=o=>Number((o+0.05).toFixed(2));
export function alanEslesiyorMu(row,cols,value,getValue){if(!value)return true;for(const c of cols){const v=skorNormalize(getValue(row,c));if(v&&v===value)return true;}return false;}
export function temelUygun(row,c){
const {dynamicOddsEntries,dateStart,dateEnd,filterLig,filterEvSahibi,filterDeplasman,filterIYSKor,filterMSSkor,filterIYSonuc,filterMSSonuc,filterIYKorner,filterMSKorner,filterSariKart,filterKirmiziKart,filter25AU,filterKG,filterToplamGol,filterMinOdds,aktifCsvKutular,satirSutunDegeriAl}=c;
for(const [h,o] of dynamicOddsEntries){const a=sayiAl(row[h]),b=sayiAl(o);if(a===null||b===null||Math.abs(a-b)>1e-9)return false;}
const date=row["Tarih"]||"";if(dateStart&&date<dateStart)return false;if(dateEnd&&date>dateEnd)return false;
if(filterLig&&!trLower(row["Lig/Sezon"]||"").includes(filterLig))return false;
if(filterMinOdds){const minimum=sayiAl(filterMinOdds);if(minimum!==null&&minimum>1){const headers=row?.__exorCompact?(CSV_COLS||[]):Object.keys(row);const hasHighOdds=headers.some(header=>header.includes("|")&&sayiAl(row[header])!==null&&sayiAl(row[header])>=minimum&&sayiAl(row[header])<10000);if(!hasHighOdds)return false;}}
if(filterEvSahibi&&!trLower(row["Ev Sahibi"]||"").includes(filterEvSahibi))return false;
if(filterDeplasman&&!trLower(row["Deplasman"]||"").includes(filterDeplasman))return false;
if(filterIYSKor&&skorNormalize(halfTimeScore(row))!==filterIYSKor)return false;
if(filterMSSkor&&skorNormalize(fullTimeScore(row))!==filterMSSkor)return false;
if(filterIYSonuc&&skorSonucKodu(halfTimeScore(row))!==filterIYSonuc)return false;
if(filterMSSonuc&&skorSonucKodu(fullTimeScore(row))!==filterMSSonuc)return false;
if(!alanEslesiyorMu(row,["İY Korner","1. Yarı Korner","1.Yarı Korner"],filterIYKorner,satirSutunDegeriAl))return false;
if(!alanEslesiyorMu(row,["MS Korner","Korner","Toplam Korner"],filterMSKorner,satirSutunDegeriAl))return false;
if(!alanEslesiyorMu(row,["Sarı Kart","Sarı Kartlar"],filterSariKart,satirSutunDegeriAl))return false;
if(!alanEslesiyorMu(row,["Kırmızı Kart","Kırmızı Kartlar"],filterKirmiziKart,satirSutunDegeriAl))return false;
if(filter25AU||filterKG||filterToplamGol){const g=skorGolBilgisi(fullTimeScore(row));if(!g)return false;if(filter25AU&&g.au25!==filter25AU)return false;if(filterKG&&g.kg!==filterKG)return false;if(filterToplamGol&&g.tga!==filterToplamGol)return false;}
for(const k of aktifCsvKutular){const raw=String(row[k.baslik]??"").trim().replace(",",".");if(!isNaN(k.sayi)&&raw!==""){const n=parseFloat(raw);if(!isNaN(n)&&oranUygunMu(n,k.sayi))continue;}if(!trLower(raw).includes(k.deger))return false;}
return true;}
export const oranFarki=(row,keys,cols,targets)=>{let sum=0;for(const k of keys){const v=sayiAl(row[cols[k]]);if(v===null)return null;sum+=Math.abs(v-targets[k]);}return sum/keys.length;};
export const marjdanArindirilmisOlasiliklar=(group,targets)=>{if(!group||!group.keys.length)return null;const isTotalGoalRange=["tga01","tga23","tga45","tga6"].includes(group.id);const keys=isTotalGoalRange?["TGA01","TGA23","TGA45","TGA6"]:group.keys;const outcomes=isTotalGoalRange?["0-1 Gol","2-3 Gol","4-5 Gol","6+ Gol"]:group.outcomes;if(keys.length<2)return null;const odds=keys.map(k=>targets[k]);if(odds.some(o=>!Number.isFinite(o)||o<=1))return null;const implied=odds.map(o=>1/o),total=implied.reduce((a,b)=>a+b,0);if(!Number.isFinite(total)||total<=0)return null;return new Map(outcomes.map((o,i)=>[o,implied[i]/total*100]));};
export function ortakOranAnalizi(c){
const {aktifKeys,targets,adaylar,cols,aktifGruplar,gruplar}=c;if(aktifKeys.length<2)return null;
const ranges={},modes={};for(const k of aktifKeys){const min=altSinir(targets[k]),max=ustSinir(targets[k]);ranges[k]={min,max};modes[k]=adaylar.some(r=>oranUygunMu(sayiAl(r[cols[k]]),targets[k]))?"Tam":"Yakın";}
const distribution=new Map(),rows=[],seen=new Set();let unique=0;
const identity=macKimligi;
for(const row of adaylar){const id=identity(row);if(seen.has(id))continue;seen.add(id);unique++;const hits=[];for(const k of aktifKeys){const v=sayiAl(row[cols[k]]),ok=modes[k]==="Tam"?oranUygunMu(v,targets[k]):v!==null&&v>=ranges[k].min-1e-9&&v<=ranges[k].max+1e-9;if(ok)hits.push(k);}distribution.set(hits.length,(distribution.get(hits.length)||0)+1);if(hits.length)rows.push({row,tutan:hits});}
if(!rows.length)return {dagilim:distribution,max:0,topRows:[],conflict:aktifGruplar.some(g=>g.aktifKeys.length>1),compatible:false,candidateCount:unique,matchedAny:0};
const max=Math.max(...rows.map(x=>x.tutan.length)),topRows=rows.filter(x=>x.tutan.length===max),conflict=aktifGruplar.some(g=>g.aktifKeys.length>1),byKey=new Map();for(const g of gruplar)for(const k of g.keys)byKey.set(k,g);
let valid=0,wins=0;if(!conflict)for(const item of topRows){let checked=0,all=true;for(const k of item.tutan){const g=byKey.get(k);if(!g)continue;const actual=g.getOutcome(item.row),expected=g.outcomes[g.keys.indexOf(k)];if(!actual)continue;checked++;if(actual!==expected)all=false;}if(checked){valid++;if(all)wins++;}}
return {dagilim:distribution,max,topRows,conflict,compatible:!conflict,valid,wins,percent:valid?wins/valid*100:null,selectedCount:aktifKeys.length,candidateCount:unique,matchedAny:unique-(distribution.get(0)||0)};
}
