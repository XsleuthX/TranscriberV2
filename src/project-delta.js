// Every batch is relative to one exact revision. An entry is [path,value]
// for assignment or [path] for object-key deletion. Never mutate the baseline.
const blocked = new Set(['constructor','__proto__','prototype']);
const object = value => value !== null && typeof value === 'object';
export function diffProject(before, after, limit = 2048) {
  const changes = [];
  function compare(a,b,path) {
    if (a === b || changes.length > limit) return;
    if (object(a) && object(b) && Array.isArray(a) === Array.isArray(b) && path.length < 32) {
      if (Array.isArray(a)) {
        if (a.length !== b.length) { changes.push([path,b]); return; }
        for (let i=0; i<a.length && changes.length<=limit; i++) compare(a[i],b[i],[...path,i]);
      } else {
        for(const key of Object.keys(a)) if(!Object.hasOwn(b,key)) changes.push([[...path,key]]);
        for(const key of Object.keys(b)) compare(a[key],b[key],[...path,key]);
      }
    } else changes.push([path,b]);
  }
  compare(before,after,[]);
  return changes.length > limit ? null : changes;
}

export function applyDelta(base, changes) {
  const fail=()=>{throw new Error('Invalid project changes.');};
  if(!Array.isArray(changes) || changes.length>2048) fail();
  const result={...base}, copies=new WeakSet([result]);
  for(const op of changes) {
    if(!Array.isArray(op)||![1,2].includes(op.length)) fail();
    const [path,value]=op;
    if(!Array.isArray(path)||!path.length||path.length>32) fail();
    let target=result;
    for(let j=0;j<path.length;j++) {
      const key=path[j], array=Array.isArray(target);
      if(array ? !Number.isSafeInteger(key)||key<0||key>=target.length :
         typeof key!=='string'||blocked.has(key)||key.length>1024) fail();
      if(j===path.length-1) {
        if(op.length===2) target[key]=value;
        else if(array || !Object.hasOwn(target,key)) fail();
        else delete target[key];
      } else {
        if(!Object.hasOwn(target,key)||!object(target[key])) fail();
        if(!copies.has(target[key])) {
          const copy=Array.isArray(target[key])?[...target[key]]:{...target[key]};
          copies.add(copy);target[key]=copy;
        }
        target=target[key];
      }
    }
  }
  return result;
}

export function unpackRevision(data,base,revision) {
  if(!data.batches)return data;
  if(!base||data.from!==revision||data.revision!==revision+data.batches.length)
    throw Error('Project changed during sync. Reconnecting…');
  return {...data,document:data.batches.reduce(applyDelta,base)};
}
export const canEdit=role=>role==='owner'||role==='editor';
export const canComment=role=>canEdit(role)||role==='reviewer';
