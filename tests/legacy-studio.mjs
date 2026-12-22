import {blankPlan} from '../src/director.js';
export async function seedLegacy(page) {
  await page.waitForTimeout(1250);
  await page.evaluate(async plan=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('transcriber',1);r.onsuccess=()=>resolve(r.result);});
    await new Promise(resolve=>{
      const tx=db.transaction('projects','readwrite'),store=tx.objectStore('projects'),r=store.get('current');
      r.onsuccess=()=>{
        const doc=r.result||{};
        doc.mtl={tracks:[],clips:[],markers:[],...doc.mtl,directorProjects:[{id:'saved',name:'Existing project',approved:0,versions:[plan]}]};
        store.put(doc,'current');
      };
      tx.oncomplete=resolve;
    });db.close();
  },blankPlan('Restored test'));
  await page.reload();
}
export async function openLegacy(page){
  await page.getByRole('button',{name:'Motion Studio',exact:true}).first().click();
  await page.getByLabel('Saved animations',{exact:true}).selectOption('legacy:3d');
}
