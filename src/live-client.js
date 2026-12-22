// Use WebSockets for transient activity and notifications. A missed notification
// is harmless because HTTP reads are always relative to the last applied revision.
export function connectRoom({target,s,request,clientId,participantId,setState}) {
  let stopped=false, socket, live=false, retry, fallback, pulse, watchdog, refresh;
  let delay=1000, polling=false, fetching=false, wanted=0, current=0, joinedName;
  const update=value=>setState(old=>({...old,...value}));
  const identity=()=>({clientId,participantId,name:s.name.trim()||'Teammate',
    activity:document.visibilityState==='hidden'?null:s.activity});
  async function discussion() {
    if(fetching||stopped)return;
    fetching=true;
    try {
      const {data}=await request('/discussion?revision='+current);
      if(stopped)return;
      current=data.revision;
      if(data.unchanged)update({discussionError:'' });
      else setState(old=>data.revision<old.discussion.revision?old:
        {...old,discussion:data,members:data.members,discussionError:''});
    } catch(e){if(!stopped)update({discussionError:e.message});}
    finally {
      fetching=false;
      if(!stopped&&wanted>current){clearTimeout(refresh);refresh=setTimeout(discussion,500);}
    }
  }
  const hint=data=>{
    s.hasHints=Number.isSafeInteger(data.revision);
    if(data.revision>s.revision&&!s.conflict)s.syncSoon?.();
    wanted=Math.max(wanted,data.discussionRevision||0);
    if(wanted>current||!s.hasHints)void discussion();
  };
  function snapshot(data) {
    update({people:data.people,members:data.members||[],presenceOnline:true,transport:live?'WebSocket':'HTTP fallback'});
    hint(data);
  }
  async function poll() {
    if(stopped||live||polling)return;
    polling=true;
    try{
      const {data}=await request('/presence',{method:'POST',body:JSON.stringify(identity())});
      if(!stopped&&!live)snapshot(data);
    }catch(e){if(!stopped&&!live)update({people:[],presenceOnline:false,transport:'Offline',discussionError:e.message});}
    finally{polling=false;if(!stopped&&!live){clearTimeout(fallback);fallback=setTimeout(poll,1500);}}
  }
  function open(){
    if(stopped)return;
    try{
      socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/collaboration/live/'+target.id);
    }catch{void poll();return;}
    const ws=socket;
    watchdog=setTimeout(()=>{ws.close();void poll();},4500);
    ws.onopen=()=>{
      if(stopped)return ws.close();
      const user=identity();joinedName=user.name;
      ws.send(JSON.stringify({type:'join',key:target.key,...user}));
    };
    ws.onmessage=event=>{
      if(stopped||ws!==socket)return;
      const msg=JSON.parse(event.data);
      if(msg.type==='ready'){
        clearTimeout(watchdog);clearTimeout(fallback);delay=1000;live=true;
        snapshot(msg);s.pulse();
      }else if(msg.type==='revision')hint(msg);
      else if(msg.type==='left')setState(old=>({...old,people:old.people.filter(p=>p.clientId!==msg.clientId)}));
      else if(msg.type==='person')setState(old=>{
        const found=old.people.some(p=>p.clientId===msg.person.clientId);
        return {...old,people:found?old.people.map(p=>p.clientId===msg.person.clientId?msg.person:p):[...old.people,msg.person]};
      });
    };
    ws.onclose=()=>{
      if(stopped||ws!==socket)return;
      clearTimeout(watchdog);live=false;
      update({presenceOnline:false,people:[],transport:'Reconnecting…'});
      void poll();
      retry=setTimeout(open,delay);delay=Math.min(30000,delay*2);
    };
  }
  s.pulse=()=>{
    if(stopped||pulse)return;
    pulse=setTimeout(()=>{
      pulse=null;
      if(!live){if(socket?.readyState!==0)void poll();return;}
      if(socket.readyState!==1)return;
      const user=identity();
      if(user.name!==joinedName){socket.close();return;}
      socket.send(JSON.stringify({type:'activity',activity:user.activity}));
      setState(old=>({...old,people:old.people.map(p=>p.clientId===clientId?{...p,activity:user.activity}:p)}));
    },80);
  };
  const resume=()=>s.pulse?.();
  document.addEventListener('visibilitychange',resume);
  open();
  return ()=>{
    stopped=true;s.pulse=null;socket?.close();
    [retry,fallback,watchdog,refresh,pulse].forEach(clearTimeout);
    document.removeEventListener('visibilitychange',resume);
  };
}
