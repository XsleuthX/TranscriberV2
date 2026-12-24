// Disk storage contains only verified media blocks. No access tokens, URLs,
// file names, project identifiers or resource keys are saved here.
export const MiB=1024*1024;
export const diskLimit=2048*MiB;
const maxAge=7*24*60*60*1000;
let opening,epoch=0;
export const cacheEpoch=()=>epoch;

export async function cacheIdentity(id,info,guest){
  if(!info.version||!globalThis.indexedDB||!globalThis.crypto?.subtle)return '';
  const bytes=new TextEncoder().encode(JSON.stringify([id,info.version,info.size,guest]));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}

function database(){
  return opening??=new Promise((resolve,reject)=>{
    const req=indexedDB.open('transcriber-drive-blocks-v1',1);
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('media');
      req.result.createObjectStore('sizes');
    };
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(Error('Storage unavailable'));
    req.onsuccess=()=>{
      const db=req.result;
      db.onversionchange=()=>{db.close();opening=null;};
      resolve(db);
    };
  });
}
async function change(fn){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['media','sizes'],'readwrite');
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error||Error('Storage unavailable'));
    fn(tx.objectStore('media'),tx.objectStore('sizes'));
  });
}
export async function diskRead(key,start,length){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('media').objectStore('media').get([key,start]);
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const row=req.result;
      resolve(row?.bytes?.length===length&&row.time>Date.now()-maxAge?row.bytes:null);
    };
  });
}
// Updating the usage ledger and bytes in one transaction serializes eviction
// between tabs. Scan metadata only, never load existing video for eviction.
export function diskWrite(key,start,bytes,generation){
  return change((media,sizes)=>{
    if(generation!==epoch)return;
    const time=Date.now();
    const req=sizes.getAll();
    req.onsuccess=()=>{
      if(generation!==epoch)return;
      const rows=req.result.filter(r=>r.key!==key||r.start!==start).sort((a,b)=>a.time-b.time);
      let total=bytes.length;
      for(const row of rows)total+=row.length;
      for(const row of rows){
        if(total<=diskLimit&&row.time>time-maxAge)break;
        total-=row.length;
        const k=[row.key,row.start];
        media.delete(k);sizes.delete(k);
      }
      sizes.put({key,start,time,length:bytes.length},[key,start]);
      media.put({time,bytes},[key,start]);
    };
  });
}
export async function diskContents(key){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('sizes').objectStore('sizes').getAll(IDBKeyRange.bound([key,0],[key,Number.MAX_SAFE_INTEGER]));
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(new Set(req.result.filter(r=>r.time>Date.now()-maxAge).map(r=>r.start)));
  });
}
export async function clearDisk(){
  epoch++;
  if(!globalThis.indexedDB)return;
  await change((media,sizes)=>{media.clear();sizes.clear();});
}

export function lookAheadBlocks(size,duration,block,seconds){
  if(!Number.isFinite(duration)||duration<=0)return 1;
  return Math.max(1,Math.min(Math.floor(24*MiB/block),Math.ceil(size/duration*seconds/block)));
}
