// A single project row commits revision, access and history together. Small edits
// reuse the previous checkpoint while its forward changes remain in history.
import { applyDelta, diffProject } from '../src/project-delta.js';

export function recordChange(current, document, changes, restoredFrom) {
  const undo=diffProject(document,current.document);
  const entry={revision:current.revision+1, previousAt:current.updatedAt, changes, undo,
    previous:undo?undefined:current.document, restoredFrom};
  entry.bytes=Buffer.byteLength(JSON.stringify(entry));
  const recent=[entry];
  let bytes=entry.bytes;
  for(const old of current.recent||[]) {
    if(recent.length>=30 || bytes+old.bytes>4*1024**2)break;
    recent.push(old);bytes+=old.bytes;
  }
  return {...current,revision:entry.revision,document,recent,updatedAt:new Date().toISOString()};
}

function batchesFrom(record,revision) {
  const count=record.revision-revision;
  if(!Number.isSafeInteger(revision)||revision<1||count<1||count>(record.recent?.length||0))return null;
  const entries=record.recent.slice(0,count).reverse();
  if(entries.some((e,i)=>!e.changes||e.revision!==revision+i+1))return null;
  return entries.map(e=>e.changes);
}

export function publicRevision(record,role,from) {
  const {id,revision,updatedAt}=record;
  const batches=batchesFrom(record,from);
  return {id,revision,role,updatedAt,incremental:true,...(batches?{from,batches}:{document:record.document})};
}

export function previousVersion(record,revision) {
  let document=record.document;
  for(const item of record.recent||[]) {
    document=item.undo?applyDelta(document,item.undo):item.previous;
    if(item.revision-1===revision)return document;
  }
  return null;
}

export function postgresStore(connectionString) {
  let pool,init;
  async function start(){
    const {Pool}=await import('pg');
    pool=new Pool({connectionString,max:4,connectionTimeoutMillis:6000,idleTimeoutMillis:30000});
    pool.on('error',()=>console.error('Collaboration database connection interrupted.'));
    await pool.query(`CREATE TABLE IF NOT EXISTS transcriber_projects (
      id text PRIMARY KEY, generation bigint NOT NULL, checkpoint integer NOT NULL,
      document text NOT NULL, metadata text NOT NULL)`);
  }
  const ready=()=>init??=start().catch(async e=>{await pool?.end();init=null;throw e;});
  return {
    async read(id) {
      await ready();
      const {rows:[row]}=await pool.query('SELECT * FROM transcriber_projects WHERE id=$1',[id]);
      if(!row)return null;
      const record=JSON.parse(row.metadata);
      let document=JSON.parse(row.document);
      if(row.checkpoint!==record.revision) {
        const changes=batchesFrom(record,row.checkpoint);
        if(!changes)throw Error('Missing checkpoint changes.');
        document=changes.reduce(applyDelta,document);
      }
      return {...record,document,checkpoint:row.checkpoint,generation:row.generation};
    },
    async write(record) {
      await ready();
      const {document,generation,checkpoint,...meta}=record;
      const keep=checkpoint===record.revision||!!batchesFrom(record,checkpoint);
      const q=generation?
        await pool.query(`UPDATE transcriber_projects SET generation=generation+1,
          metadata=$2,document=COALESCE($3,document),checkpoint=$4
          WHERE id=$1 AND generation=$5 RETURNING generation`,
          [record.id,JSON.stringify(meta),keep?null:JSON.stringify(document),keep?checkpoint:record.revision,generation]):
        await pool.query(`INSERT INTO transcriber_projects(id,generation,checkpoint,document,metadata)
          VALUES($1,1,$2,$3,$4) RETURNING generation`,[record.id,record.revision,JSON.stringify(document),JSON.stringify(meta)]);
      if(!q.rowCount)throw Error('Concurrent storage update. Retry sync.');
      record.generation=q.rows[0].generation;
      record.checkpoint=keep?checkpoint:record.revision;
    },
    close:()=>pool?.end()
  };
}
