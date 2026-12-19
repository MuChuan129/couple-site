'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const MAX_PHOTO_BYTES=6*1024*1024;
const SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const EXT=new Map([['image/jpeg','.jpg'],['image/png','.png'],['image/webp','.webp'],['image/gif','.gif']]);
function heroDescriptor(filename){
 if(typeof filename!=='string')return null;
 const m=/^(hero-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(\.(?:jpg|png|webp|gif))$/.exec(filename);
 if(!m)return null;
 const mime=[...EXT].find(([,suffix])=>suffix===m[2])?.[0];
 return mime?{id:m[1],mime}:null;
}
function eligiblePhoto(item){return Boolean(item&&typeof item.id==='string'&&SAFE_ID.test(item.id)&&EXT.has(item.mime));}
function createReader(dir,mimeFromBytes){
 const base=path.resolve(dir);
 let inFlight=0;
 return async function readPhoto(row){
  if(!eligiblePhoto(row))return null;
  if(inFlight>=4)return {busy:true};
  inFlight++;
  let fd;
  try{
   // Use the database ID and constant extension, never a supplied path or URL.
   const root=await fs.promises.realpath(base);
   const lexical=path.join(root,row.id+EXT.get(row.mime));
   const prior=await fs.promises.lstat(lexical);
   if(!prior.isFile()||prior.isSymbolicLink()||prior.size<12||prior.size>MAX_PHOTO_BYTES)return null;
   const resolved=await fs.promises.realpath(lexical);
   if(path.dirname(resolved)!==root)return null;
   fd=await fs.promises.open(resolved,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
   const before=await fd.stat();
   if(!before.isFile()||before.dev!==prior.dev||before.ino!==prior.ino||before.size!==prior.size||before.size>MAX_PHOTO_BYTES)return null;
   const body=Buffer.alloc(before.size);
   let used=0;
   while(used<body.length){
    const {bytesRead}=await fd.read(body,used,body.length-used,used);
    if(bytesRead===0)return null;
    used+=bytesRead;
   }
   const after=await fd.stat();
   if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||mimeFromBytes(body)!==row.mime)return null;
   return {body,mime:row.mime};
  }catch(error){
   if(['ENOENT','ENOTDIR','EISDIR','ELOOP','ENXIO','EPERM','EACCES'].includes(error?.code))return null;
   throw error;
  }finally{inFlight--;if(fd)await fd.close();}
 };
}
function normalizePhotoName(value){
 if(typeof value!=='string'||value.length>512||
    /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value.replace(/\u200D/g,'')))return null;
 const name=value.trim().normalize('NFC');
 if([...name].length>100||!/[\p{L}\p{N}\p{P}\p{S}]/u.test(name))return null;
 return name;
}
function readUpload(req,maxBytes=MAX_PHOTO_BYTES) {
 return new Promise((resolve,reject)=>{
  let chunks=[],size=0,ended=false;
  const error=(status,message)=>Object.assign(new Error(message),{status});
  function stop(e){
   if(ended)return;
   ended=true;chunks=[];reject(e);
  }
  const len=req.headers['content-length'];
  if(len!==undefined&&(!/^(?:0|[1-9][0-9]*)$/.test(String(len))||Number(len)>maxBytes)) {
   req.resume();
   stop(error(413,'单张图片不能超过 6 MB'));
   return;
  }
  req.on('data',chunk=>{
   if(ended)return;
   size+=chunk.length;
   if(size>maxBytes){stop(error(413,'图片超过该入口大小限制'));return;}
   chunks.push(chunk);
  });
  req.once('end',()=>{
   if(ended)return;
   if(len!==undefined&&Number(len)!==size){stop(error(400,'图片内容未接收完整'));return;}
   ended=true;resolve(Buffer.concat(chunks,size));
  });
  req.once('aborted',()=>stop(error(400,'图片请求已中断')));
  req.once('error',()=>stop(error(400,'图片请求未完成')));
 });
}
function createWriter(dir,mimeFromBytes,addPhoto){
 const base=path.resolve(dir);
 return function writePhoto({bytes,mime,name,createdAt},actor){
  if(!Buffer.isBuffer(bytes)||bytes.length<12||bytes.length>MAX_PHOTO_BYTES||!EXT.has(mime)||mimeFromBytes(bytes)!==mime||normalizePhotoName(name)!==name)return null;
  const root=fs.realpathSync(base),id=crypto.randomUUID();
  const nameOnDisk=path.join(root,id+EXT.get(mime));
  // Exclusive creation: the client's title and any path never name a file.
  const fd=fs.openSync(nameOnDisk,'wx',0o600);
  const item={id,name,mime,createdAt};
  try{try{fs.writeFileSync(fd,bytes);}finally{fs.closeSync(fd);}addPhoto(item,actor);}
  catch(e){try{fs.unlinkSync(nameOnDisk);}catch(_){}throw e;}
  return item;
 };
}
module.exports={heroDescriptor,eligiblePhoto,SAFE_ID,MAX_PHOTO_BYTES,createReader,createWriter,readUpload,normalizePhotoName,supportedMime:value=>EXT.has(value)};
