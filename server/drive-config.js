import {sameOrigin,json,readBody} from './access.js';
import {validateDriveSettings} from '../src/drive-settings.js';

export function driveConfig(env,allowLocalSetup=false){
  // Only the two loopback launchers opt in. A configured host stays read-only.
  const local=allowLocalSetup===true&&env.NODE_ENV==='development'&&!env.APP_PASSWORD&&
    !(env.GOOGLE_DRIVE_CLIENT_ID&&env.GOOGLE_DRIVE_PROJECT_NUMBER&&env.GOOGLE_DRIVE_PICKER_KEY);
  return async (req,res)=>{
    if(!sameOrigin(req,env))return json(res,403,{error:'Open the configured app address.'});
    const canConfigure=local&&/^http:\/\/127\.0\.0\.1:\d+$/.test(env.APP_ORIGIN||'')&&req.socket.remoteAddress==='127.0.0.1';
    if(req.method==='POST'){
      if(!canConfigure||req.headers.origin!==env.APP_ORIGIN)
        return json(res,403,{error:'Only the local launcher can change Drive settings.'});
      if(req.headers['content-type']?.split(';')[0]!=='application/json')
        return json(res,415,{error:'Expected JSON.'});
      let data;
      try{data=JSON.parse((await readBody(req,4096)).toString());}
      catch{return json(res,400,{error:'Could not read Drive settings.'});}
      if(!data||Object.keys(data).some(k=>!['clientId','appId','apiKey'].includes(k)))
        return json(res,400,{error:'Unexpected Drive fields.'});
      const error=validateDriveSettings(data);
      if(error)return json(res,400,{error});
      env.GOOGLE_DRIVE_CLIENT_ID=data.clientId;
      env.GOOGLE_DRIVE_PROJECT_NUMBER=data.appId;
      env.GOOGLE_DRIVE_PICKER_KEY=data.apiKey;
      return json(res,200,{saved:true});
    }
    if(req.method!=='GET')return json(res,405,{error:'Unsupported method.'});
    return json(res,200,{clientId:env.GOOGLE_DRIVE_CLIENT_ID||'',appId:env.GOOGLE_DRIVE_PROJECT_NUMBER||'',
      apiKey:env.GOOGLE_DRIVE_PICKER_KEY||'',...(env.GOOGLE_DRIVE_PUBLIC_KEY?{publicKey:env.GOOGLE_DRIVE_PUBLIC_KEY}:{}),canConfigure});
  };
}
