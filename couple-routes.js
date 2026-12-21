'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {normalizeAnniversary}=require('./anniversary-fields');

// Invoked after the server verifies session, current pairing and write intent.
module.exports=async function coupleRoutes(req,res,url,{
  content,shared,diaryStore,json,currentUser,session,sameOriginWrite,readBody,
  isAuthed,mimeFromBytes,MEDIA,MIME_EXT,pipePrivateMedia,afterRequestBody
}){
    if(url.pathname.startsWith('/api/diary/')){
      const viewer=currentUser(req), diary=diaryStore;
      if(!viewer)return json(res,401,{error:'请先登录'});
      const action=url.pathname.slice('/api/diary/'.length);
      const method=req.method;
      const params=url.searchParams;
      if(method==='GET'&&action==='calendar')return json(res,200,diary.calendar(viewer.id,params.get('month')));
      if(method==='GET'&&action==='entry')return json(res,200,diary.entry(viewer.id,params.get('date'),params.get('side')));
      const writes=(method==='PUT'&&action==='entry')||
        (method==='DELETE'&&['entry','comments','annotations'].includes(action))||
        (method==='POST'&&['comments','annotations','reactions'].includes(action));
      if(!writes)return json(res,404,{error:'没有这个日记接口'});
      if(!sameOriginWrite(req))return json(res,403,{error:'不接受跨站日记请求'});
      if(method==='DELETE')return json(res,200,action==='entry'?diary.remove(viewer.id,params.get('date')):
        diary.removeNote(viewer.id,action==='comments'?'comment':'annotation',params.get('id')));
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交日记'});
      const limit=32*1024;
      if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'日记请求内容太长'},{Connection:'close'});
      const body=await readBody(req,limit), current=currentUser(req);
      if(current?.id!==viewer.id)return json(res,401,{error:'请先登录'});
      return json(res,200,method==='PUT'?diary.save(current.id,body):
        action==='reactions'?diary.react(current.id,body):diary.addNote(current.id,action==='comments'?'comment':'annotation',body));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, content.readState());
    if (req.method === 'POST' && url.pathname === '/api/anniversaries') {
      const sid=session(req), actor=currentUser(req);
      const body = await readBody(req);
      if(!sid||!actor||session(req)!==sid||currentUser(req)?.id!==actor.id)return json(res,401,{error:'请先登录'});
      const title = String(body.title || '').trim().slice(0, 80); const date = String(body.date || ''); const note = String(body.note || '').trim().slice(0, 300);
      if (!title || !/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) return json(res, 400, { error: '请填写名称和有效日期' });
      const item = { id: crypto.randomUUID(), title, date, note }; content.addAnniversary(item,actor.id); return json(res, 201, item);
    }
    const anniversaryRoute=req.method==='PATCH' && /^\/api\/anniversaries\/([^/]+)$/.exec(url.pathname);
    if (anniversaryRoute) {
      if(!sameOriginWrite(req))return json(res,403,{error:'不能跨站编辑纪念日'});
      let id;
      try{id=decodeURIComponent(anniversaryRoute[1]);}
      catch{return json(res,400,{error:'纪念日编号无效'});}
      if(!id||id.length>256||/[\x00-\x1f\x7f/\\]/.test(id))return json(res,400,{error:'纪念日编号无效'});
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交纪念日'});
      const limit=8192, actor=currentUser(req), sid=session(req);
      if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'纪念日内容太大'},{Connection:'close'});
      const body=await readBody(req,limit);
      if(!actor||!sid||session(req)!==sid||currentUser(req)?.id!==actor.id)return json(res,401,{error:'请先登录'});
      const canonical=normalizeAnniversary(body);
      if(canonical.error)return json(res,400,{error:canonical.error});
      const updated=content.updateAnniversary(id,canonical.fields);
      return updated?json(res,200,updated):json(res,404,{error:'该纪念日不存在或已删除'});
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/anniversaries/')) {
      const id = url.pathname.split('/').pop(); content.deleteAnniversary(id); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/photos') {
      const sid=session(req), actor=currentUser(req);
      const body=await readBody(req);
      if(!sid||!actor||session(req)!==sid||currentUser(req)?.id!==actor.id)return json(res,401,{error:'请先登录'});
      const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
      if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP 或 GIF 图片' });
      const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 6 * 1024 * 1024) return json(res, 413, { error: '单张图片不能超过 6 MB' });
      const mime = mimeFromBytes(bytes); if (!mime || mime !== match[1]) return json(res, 400, { error: '图片格式校验失败' });
      const id = crypto.randomUUID(); if(!shared)fs.writeFileSync(path.join(MEDIA, id + MIME_EXT[mime]), bytes, { flag: 'wx' });
      const item = { id, name: String(body.name || '我们的照片').slice(0, 100), mime, createdAt: new Date().toISOString() };
      if(shared)content.addPhoto(item,bytes);
      else try { content.addPhoto(item,actor.id); } catch (error) { try { fs.unlinkSync(path.join(MEDIA, id + MIME_EXT[mime])); } catch {} throw error; }
      return json(res, 201, item);
    }
    const photoNameRoute=req.method==='PATCH' && /^\/api\/photos\/([^/]+)$/.exec(url.pathname);
    if (photoNameRoute) {
      let id;
      try { id=decodeURIComponent(photoNameRoute[1]); }
      catch { return json(res,400,{error:'照片编号无效'}); }
      if (!id || id.length>256) return json(res,400,{error:'照片编号无效'});
      if (Number(req.headers['content-length'])>4096) return json(res,413,{error:'改名请求内容太长'});
      const body=await readBody(req,4096);
      if (!isAuthed(req)) return json(res,401,{error:'请先登录'});
      if (!body || typeof body!=='object' || Array.isArray(body) ||
          !Object.hasOwn(body,'name') || Object.keys(body).length!==1) {
        return json(res,400,{error:'此次只可修改照片名称'});
      }
      if (typeof body.name!=='string' || body.name.length>512 ||
          /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(body.name.replace(/\u200D/g,''))) {
        return json(res,400,{error:'照片名称只能使用一行可见文字'});
      }
      const name=body.name.trim().normalize('NFC');
      if ([...name].length>100 || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(name)) {
        return json(res,400,{error:'照片名称使用 1–100 个可见字符'});
      }
      const photo=content.renamePhoto(id,name);
      return photo ? json(res,200,photo) : json(res,404,{error:'照片不存在'});
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/photos/')) {
      const id = url.pathname.split('/').pop(); const item = content.getPhoto(id); if (!item) return json(res, 404, { error: '照片不存在' });
      res.writeHead(200, { 'Content-Type': item.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }); if(shared)return res.end(item.payload);
      return pipePrivateMedia(fs.createReadStream(path.join(MEDIA, item.id + MIME_EXT[item.mime])),res,req[afterRequestBody]);
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/photos/')) {
      const id = url.pathname.split('/').pop(); const item = content.getPhoto(id);
      if(shared)content.deletePhoto(id);
      else if (item) {
        try { fs.unlinkSync(path.join(MEDIA, item.id + MIME_EXT[item.mime])); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        content.deletePhoto(id);
      }
      return json(res, 200, { ok: true });
    }
    return json(res,404,{error:'没有找到这个页面'});
};
