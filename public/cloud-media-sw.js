// Only virtual URLs created by this tab are handled. No login, project,
// API response or provider credentials are stored by the service worker.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const u=new URL(event.request.url);
  if(u.origin!==self.location.origin||!/^\/__tx_media\/[a-f0-9-]{36}$/.test(u.pathname))return;
  event.respondWith(serve(event,u.pathname).catch(()=>new Response(null,{status:503})));
});
async function serve(event,path){
  const client=event.clientId&&await self.clients.get(event.clientId);
  if(!client)return new Response(null,{status:403});
  let cancelRead;
  const ask=(start,end)=>new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const finish=()=>{clearTimeout(timer);channel.port1.close();cancelRead=null;};
    cancelRead=()=>{channel.port1.postMessage({cancel:true});finish();resolve({});};
    const timer=setTimeout(()=>{channel.port1.postMessage({cancel:true});finish();reject(Error('Media tab unavailable'));},45000);
    channel.port1.onmessage=({data})=>{finish();if(data.error)reject(Error(data.error));else resolve(data);};
    client.postMessage({type:'tx-range',path,start,end},[channel.port2]);
  });
  const {size,mime}=await ask();
  const headers={'Content-Type':mime,'Accept-Ranges':'bytes','Cache-Control':'private, no-store'};
  const range=event.request.headers.get('Range');
  let start=0,end=size-1;
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(m?.[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
    else if(m?.[2])start=Math.max(0,size-Number(m[2]));
    else start=size;
    if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
    headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  }
  headers['Content-Length']=String(end-start+1);
  let canceled=false;
  const body=event.request.method==='HEAD'?null:new ReadableStream({
    async pull(controller){
      const {bytes}=await ask(start,end);
      if(canceled)return;
      if(!bytes?.byteLength)throw Error('Empty media range');
      start+=bytes.byteLength;controller.enqueue(bytes);
      if(start>end)controller.close();
    },
    cancel(){canceled=true;cancelRead?.();}
  });
  return new Response(body,{status:range?206:200,headers});
}
