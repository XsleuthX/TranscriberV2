import {WebSocketServer,WebSocket} from 'ws';
import {sameOrigin} from './access.js';
import {cleanActivity} from '../src/collaboration-activity.js';

// Only project IDs appear in the URL. The first frame supplies the invitation.
// Committed changes still pass through the revision-checked HTTP write path.
export function liveRooms(env,join,leave) {
  const wss=new WebSocketServer({noServer:true,maxPayload:16000,perMessageDeflate:false});
  const rooms=new Map();
  const send=(peer,message)=>{
    if(peer.bufferedAmount>256*1024)return peer.terminate();
    if(peer.readyState===WebSocket.OPEN)peer.send(message);
  };
  function broadcast(id,data,except) {
    const message=JSON.stringify(data);
    for(const peer of rooms.get(id)||[])if(peer!==except)send(peer,message);
  }
  function attach(server,authorized,shared=false) {
    server.on('upgrade',(req,socket,head)=>{
      const id=/^\/api\/collaboration\/live\/([a-f0-9]{32})$/.exec(req.url)?.[1];
      if(shared&&!id)return;
      if(!id||!req.headers.origin||!sameOrigin(req,env)||!authorized(req))return socket.destroy();
      wss.handleUpgrade(req,socket,head,peer=>{
        peer.on('error',()=>peer.terminate());
        const deadline=setTimeout(()=>peer.terminate(),8000);
        let connecting=false,user,last=0,alive=true;
        const heartbeat=setInterval(()=>{
          if(!authorized(req)||!alive)return peer.terminate();
          alive=false;peer.ping();
        },10000);
        peer.on('pong',()=>{alive=true;});
        peer.on('close',()=>{
          clearTimeout(deadline);clearInterval(heartbeat);
          const room=rooms.get(id);
          if(!room?.delete(peer))return;
          if(!room.size)rooms.delete(id);
          if(leave(id,user))broadcast(id,{type:'left',clientId:user.clientId});
        });
        peer.on('message',async (bytes,binary)=>{
          try{
            if(binary||!authorized(req))return peer.terminate();
            const input=JSON.parse(bytes.toString());
            if(!user) {
              if(connecting||input.type!=='join')return peer.terminate();
              connecting=true;
              const result=await join(id,input,peer);
              if(peer.readyState!==WebSocket.OPEN)return;
              user=result.user;peer.role=user.role;
              clearTimeout(deadline);
              const room=rooms.get(id)||new Set();rooms.set(id,room);room.add(peer);
              send(peer,JSON.stringify({type:'ready',...result.snapshot}));
              broadcast(id,{type:'person',person:user},peer);
              return;
            }
            if(input.type!=='activity'||Date.now()-last<35)return;
            last=Date.now();
            user.activity=cleanActivity(input.activity);
            user.seen=last;
            broadcast(id,{type:'person',person:user},peer);
          }catch{peer.close(1008,'Reconnect to the project');}
        });
      });
    });
    // Node waits for upgraded connections before firing "close".
    const close=server.close.bind(server);
    server.close=(...args)=>{for(const peer of wss.clients)peer.terminate();return close(...args);};
  }
  return {attach,broadcast,revoke(id,role){
    for(const peer of rooms.get(id)||[])if(peer.role===role)peer.terminate();
  },close:()=>wss.close()};
}
