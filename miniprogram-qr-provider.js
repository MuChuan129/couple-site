'use strict';
// Official server-only provider, plus an explicitly selected non-release local QR.
// Vendor: qrcode-generator@1.4.4, MIT, original npm qrcode.js SHA256
// 18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780.
// See miniprogram-qr-encoder-LICENSE.txt. No installation or online QR service.
const SCENE=/^b_[A-Za-z0-9_-]{22}$/;
const MODES=new Set(['develop','trial','release']);
const MAX_IMAGE=512*1024,MAX_JSON=8192;
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
function imageType(body,allowGif=false){
 if(!Buffer.isBuffer(body)||body.length<12||body.length>MAX_IMAGE)return null;
 if(body.subarray(0,8).equals(PNG))return 'image/png';
 if(body[0]===255&&body[1]===216&&body[2]===255&&body.at(-2)===255&&body.at(-1)===217)return 'image/jpeg';
 if(allowGif&&['GIF87a','GIF89a'].includes(body.subarray(0,6).toString('ascii'))&&body.at(-1)===0x3b)return 'image/gif';
 return null;
}
async function readBounded(response,limit){
 const length=response?.headers?.get?.('content-length');
 if(length!==null&&length!==undefined&&(!/^\d+$/.test(length)||Number(length)>limit))return null;
 if(response?.body?.getReader){
  const reader=response.body.getReader(),parts=[];let total=0;
  try{
   while(true){const {done,value}=await reader.read();if(done)break;
    total+=value.byteLength;if(total>limit){await reader.cancel().catch(()=>{});return null;}
    parts.push(Buffer.from(value));
   }
   return Buffer.concat(parts,total);
  }finally{try{reader.releaseLock();}catch{}}
 }
 // Small injected test adapters may not implement a readable stream.
 if(typeof response?.arrayBuffer!=='function')return null;
 const body=Buffer.from(await response.arrayBuffer());return body.length<=limit?body:null;
}
function parsed(body){try{return body?JSON.parse(body.toString('utf8')):null;}catch{return null;}}
function createOfficialQr(config,{fetcher=globalThis.fetch,clock=Date.now}={}){
 let cached=null,inFlight=null;
 async function post(url,payload,max){
  try{
   const response=await fetcher(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
    redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'});
   const body=await readBounded(response,max);
   if(!body)return null;
   return {ok:response.ok,body};
  }catch{return null;} // Never log a supplier error, request URL or response.
 }
 async function accessToken(){
  if(cached&&cached.until>clock())return cached.token;
  if(inFlight)return inFlight;
  const task=(async()=>{
   const response=await post('https://api.weixin.qq.com/cgi-bin/stable_token',{
    grant_type:'client_credential',appid:config.appId,secret:config.secret,force_refresh:false
   },MAX_JSON);
   const x=response?.ok?parsed(response.body):null;
   if(!x||x.errcode&&x.errcode!==0||typeof x.access_token!=='string'||!x.access_token||x.access_token.length>1024||
     /[\x00-\x20\x7f]/.test(x.access_token)||!Number.isFinite(x.expires_in)||x.expires_in<=0)return null;
   const life=Math.min(7200,x.expires_in)*1000;
   cached={token:x.access_token,until:clock()+Math.max(0,life-Math.min(60_000,life/4))};
   return cached.token;
  })();
  inFlight=task;
  try{return await task;}finally{if(inFlight===task)inFlight=null;}
 }
 return async scene=>{
  if(!SCENE.test(scene)||!MODES.has(config.qrEnvVersion))return null;
  for(let attempt=0;attempt<2;attempt++){
   const token=await accessToken();if(!token)return null;
   const url=new URL('https://api.weixin.qq.com/wxa/getwxacodeunlimit');
   url.searchParams.set('access_token',token);
   const result=await post(url,{scene,page:'pages/qr-bind/index',env_version:config.qrEnvVersion,
    check_path:config.qrEnvVersion==='release',width:320},MAX_IMAGE);
   if(!result)return null;
   const mime=result.ok?imageType(result.body):null;
   if(mime)return {body:result.body,mime};
   const code=result.body.length<=MAX_JSON?parsed(result.body)?.errcode:null;
   if(attempt===0&&[40001,40014,42001].includes(code)){if(cached?.token===token)cached=null;continue;}
   return null;
  }
  return null;
 };
}
function internalQr(scene){
 if(!SCENE.test(scene))return null;
 try{
  const q=require('./miniprogram-qr-encoder-vendor')(0,'M');
  q.addData('couple-bind:v1:'+scene,'Byte');q.make();
  const encoded=q.createDataURL(8,32);
  if(typeof encoded!=='string'||!encoded.startsWith('data:image/gif;base64,'))return null;
  const body=Buffer.from(encoded.slice('data:image/gif;base64,'.length),'base64');
  return imageType(body,true)==='image/gif'?{body,mime:'image/gif'}:null;
 }catch{return null;}
}
function createQrImage(config,options={}){
 if(config?.qrMode==='official'&&MODES.has(config.qrEnvVersion))return createOfficialQr(config,options);
 if(config?.qrMode==='internal'&&['develop','trial'].includes(config.qrEnvVersion))return async scene=>internalQr(scene);
 return async()=>null;
}
module.exports={createQrImage,createOfficialQr,internalQr,imageType,SCENE,MAX_IMAGE};
