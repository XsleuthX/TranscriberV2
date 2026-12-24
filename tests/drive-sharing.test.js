import test from 'node:test';
import assert from 'node:assert/strict';
import {guestRead,driveViewURL,reviewFile,enableFile,guestHeaders,sharedDriveReference} from '../src/drive-sharing.js';
import {driveLibraryQuery,thumbnailUrl} from '../src/cloud-media.js';

const auth=()=>({Authorization:'Bearer mock'});
function fixture(t,options={}){
  const info={id:'clip',name:'Original.mov',mimeType:'video/quicktime',version:'4',size:'352',
    capabilities:{canShare:true,canDownload:true},ownedByMe:true,resourceKey:'resource_1',...options.info};
  const writes=[];
  t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.ok(url.startsWith('https://www.googleapis.com/drive/v3/files/clip?')||url.includes('/clip/permissions?'));
    if(request.method==='POST'){
      writes.push(JSON.parse(request.body));
      return Response.json({},{status:403});
    }
    if(request.headers.Authorization)return Response.json(info);
    assert.equal(request.credentials,'omit');
    assert.equal(request.referrerPolicy,'strict-origin');
    assert.deepEqual(request.headers,{'X-Goog-Api-Key':'browser','X-Goog-Drive-Resource-Keys':'clip/resource_1'});
    return Response.json(options.public?info:{error:options.error},{status:options.status||(options.public?200:404)});
  });
  return {info,writes,review:()=>reviewFile('clip',auth,'browser')};
}
test('Drive project references exclude secrets and only carry resource keys with explicit guest access',()=>{
  const drive={id:'a',resourceKey:'one',token:'secret',apiKey:'private',thumbnailLink:'private'};
  assert.deepEqual(sharedDriveReference(drive),{id:'a'});
  assert.deepEqual(sharedDriveReference({...drive,guest:true}),{id:'a',guest:true,resourceKey:'one'});
  assert.throws(()=>guestHeaders(drive,'key'));
  assert.throws(()=>guestHeaders({...drive,guest:true},''));
  assert.throws(()=>sharedDriveReference({...drive,guest:true,resourceKey:'a/b'}));
  assert.throws(()=>sharedDriveReference({id:'../wrong'}));
});
test('Existing public link is checked for range playback without changing any permission',async t=>{
  const {review,writes}=fixture(t,{public:true,info:{ownedByMe:false}});
  const pending=await review();
  assert.equal(pending.already,true);
  let checked=false;
  const {ref,verified}=await enableFile(pending,auth,'browser',async(url,start,end,headers)=>{
    assert.match(url,/alt=media/);
    assert.deepEqual([start,end],[0,0]);
    assert.equal(headers.Authorization,undefined);
    checked=true;
  });
  assert.ok(checked&&verified);
  assert.deepEqual(ref,{id:'clip',resourceKey:'resource_1',guest:true});
  assert.deepEqual(writes,[]);
});
for(const [name,opts,pattern] of [
  ['non-owner',{info:{ownedByMe:false}},/owner/],
  ['blocked browser key',{status:403,error:{details:[{reason:'API_KEY_SERVICE_BLOCKED'}]}},/browser key/],
  ['download restriction',{public:true,info:{capabilities:{canDownload:false}}},/downloads/],
  ['uncertain public status',{info:{permissions:[{type:'anyone'}]}},/already exists/],
  ['trashed file',{info:{trashed:true}},/available/]
])test('No link permission for '+name,async t=>{
  const {review,writes}=fixture(t,opts);
  await assert.rejects(review(),pattern);
  assert.deepEqual(writes,[]);
});
test('A file changed after confirmation requires a fresh review',async t=>{
  const {info,review,writes}=fixture(t);
  const pending=await review();
  info.version='5';
  await assert.rejects(enableFile(pending,auth,'browser'),/changed/);
  assert.deepEqual(writes,[]);
});
test('Policy denial leaves project private and never retries a write',async t=>{
  const {review,writes}=fixture(t);
  const pending=await review();
  assert.deepEqual(writes,[]);
  await assert.rejects(enableFile(pending,auth,'browser'),/declined/);
  assert.deepEqual(writes,[{type:'anyone',role:'reader',allowFileDiscovery:false}]);
});
test('Public metadata and a failed range are reported as unverified playback',async t=>{
  const {review,writes}=fixture(t,{public:true});
  const result=await enableFile(await review(),auth,'browser',async()=>{throw Error('Blocked range');});
  assert.equal(result.verified,false);
  assert.equal(driveViewURL(result.ref,true),'https://drive.google.com/file/d/clip/preview?resourcekey=resource_1');
  assert.equal(driveViewURL(result.ref,true,1850.8),'https://drive.google.com/file/d/clip/preview?resourcekey=resource_1&t=1850s');
  assert.equal(driveViewURL({id:'clip',guest:true},false,96.25),'https://drive.google.com/file/d/clip/view?t=96s');
  for(const t of [0,-3,NaN,Infinity,'5&foo=1'])assert.equal(driveViewURL(result.ref,true,t),driveViewURL(result.ref,true));
  assert.equal(driveViewURL({id:'clip',guest:true}),'https://drive.google.com/file/d/clip/view');
  assert.throws(()=>driveViewURL({id:'clip'}));
  assert.throws(()=>driveViewURL({id:'../x',guest:true}));
  assert.deepEqual(writes,[]);
});
test('Guest reads recover from temporary network failures and never loop on a denial',async()=>{
  let attempts=0;
  const delays=[];
  const result=await guestRead(async()=>{if(++attempts<3)throw TypeError('Network');return true;},ms=>delays.push(ms));
  assert.equal(result,true);
  assert.deepEqual(delays,[600,1200]);
  for(const status of [401,403,404,429,503]){
    attempts=0;
    await assert.rejects(guestRead(async()=>{attempts++;throw Object.assign(Error('Rejected'),{status});},()=>{}),/Rejected/);
    assert.equal(attempts,status===503?3:1);
  }
});
test('Drive searches escape names and only accept trusted thumbnail origins',()=>{
  const params=driveLibraryQuery({folder:'folder_1',folders:true,query:"Editor's",token:'page2'});
  assert.ok(params.get('q').includes("name contains 'Editor\\'s'"));
  assert.ok(params.get('q').includes("'folder_1' in parents"));
  assert.equal(params.get('pageToken'),'page2');
  assert.throws(()=>driveLibraryQuery({folder:"x' or 'y"}));
  assert.equal(thumbnailUrl('https://lh3.googleusercontent.com/test'),'https://lh3.googleusercontent.com/test');
  for(const url of ['http://lh3.googleusercontent.com/test','https://lh3.googleusercontent.com.bad.test','data:,x'])assert.equal(thumbnailUrl(url),null);
});
