(()=>{
"use strict";
const DB="exor-local-storage",STORE="handles",KEY="root";
const state={root:null,ready:false};
const openDb=()=>new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
async function handleGet(){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readonly"),r=tx.objectStore(STORE).get(KEY);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)})}
async function handleSet(value){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put(value,KEY);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
async function dir(path,create=true){let d=state.root;for(const part of path.split("/").filter(Boolean))d=await d.getDirectoryHandle(part,{create});return d}
async function file(path,create=true){const bits=path.split("/"),name=bits.pop(),d=await dir(bits.join("/"),create);return d.getFileHandle(name,{create})}
async function readJSON(path,fallback){try{const h=await file(path,false),f=await h.getFile();return JSON.parse(await f.text())}catch(_){return fallback}}
async function writeJSON(path,value){const h=await file(path,true),w=await h.createWritable();await w.write(JSON.stringify(value,null,2));await w.close();return true}
async function writeBlob(path,blob){const h=await file(path,true),w=await h.createWritable();await w.write(blob);await w.close();return true}
function status(msg,isError=false){const el=document.getElementById("exorDiskStatus");if(el){el.textContent=msg;el.dataset.error=isError?"1":"0"}}
async function setRoot(handle){state.root=handle;for(const p of ["KAYITLAR/ANALIZLER/tekli","KAYITLAR/ANALIZLER/toplu","KAYITLAR/EXCEL","KAYITLAR/KUPONLAR"])await dir(p,true);await handleSet(handle);state.ready=true;status("KAYITLAR bağlı · "+handle.name);window.dispatchEvent(new CustomEvent("exor-storage-ready"))}
async function choose(){try{if(!window.showDirectoryPicker){status("Bu tarayıcı klasör erişimini desteklemiyor. Güncel Chrome veya Edge kullan.",true);return}const h=await window.showDirectoryPicker({id:"exor-app-root",mode:"readwrite"});const p=await h.requestPermission({mode:"readwrite"});if(p!=="granted"){status("Klasör yazma izni verilmedi.",true);return}await setRoot(h)}catch(e){if(e.name!=="AbortError")status("Klasör seçilemedi: "+e.message,true)}}
async function init(){const bar=document.createElement("div");bar.id="exorDiskBar";bar.style.cssText="position:static;top:auto;z-index:auto;display:flex;align-items:center;justify-content:flex-end;gap:10px;padding:6px 12px;background:var(--panel,#151a23);border-bottom:1px solid var(--border,#303744);font:12px Arial,sans-serif";const label=document.createElement("span");label.id="exorDiskStatus";label.textContent="Kayıt klasörü kontrol ediliyor…";const btn=document.createElement("button");btn.type="button";btn.textContent="EXOR ana klasörünü seç";btn.style.cssText="padding:6px 10px;border:1px solid #059669;border-radius:6px;background:#047857;color:white;cursor:pointer";btn.onclick=choose;bar.append(label,btn);document.body.prepend(bar);
try{const h=await handleGet();if(h){const p=await h.queryPermission({mode:"readwrite"});if(p==="granted"){await setRoot(h);return}status("Kayıt klasörü için yeniden izin ver.");}}catch(e){status("Kayıt klasörü bağlanmadı: "+e.message,true)}
}
window.EXORStorage={state,init,choose,readJSON,writeJSON,writeBlob,get ready(){return state.ready},status};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();