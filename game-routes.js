'use strict';

function matches(path){
  return path==='/api/couple-wheel'||path.startsWith('/api/arcade/')||path.startsWith('/api/match-three/');
}

// Shared game logic may use only the active pair's room, scores, or built-in
// wheel deck. Private art and administrator-managed themes stay outside.
async function handle(req,res,url,{
  currentUser,session,json,sameOriginWrite,readBody,sameCurrentPair,arcadeApi,gameForPair,wheelForPair
}){
  if (url.pathname.startsWith('/api/arcade/')) {
    const action=url.pathname.slice('/api/arcade/'.length);
    const user=currentUser(req),sid=session(req);
    if(!user||!sid)return json(res,401,{error:'请先登录'});
    if(!sameOriginWrite(req))return json(res,403,{error:'不能跨站访问联机'});
    const actor={userId:user.id,sessionId:sid};
    if(req.method==='GET'&&action==='state')return json(res,200,arcadeApi().state(actor,{passive:url.searchParams.get('passive')==='1'}));
    if(req.method==='GET'&&action==='events'){
      if(!/\btext\/event-stream\b/i.test(req.headers.accept||''))return json(res,406,{error:'需要事件流请求'});
      const open=()=>{if(!res.headersSent)res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8',
        'Cache-Control':'private, no-store','Connection':'keep-alive','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff',
        'Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'});};
      const detach=arcadeApi().subscribe(actor,{
        write:state=>{if(!sameCurrentPair()){res.end();return false;}open();return !res.destroyed&&res.write('event: state\ndata: '+JSON.stringify(state)+'\n\n');},
        keep:()=>{if(!sameCurrentPair()){res.end();return false;}return !res.destroyed&&res.write(': keepalive\n\n');},
        close:()=>res.end(),
      });
      res.once('close',detach);return;
    }
    if(req.method!=='POST'||!['invite','accept','decline','cancel','input','leave'].includes(action))
      return json(res,404,{error:'没有这个联机接口'});
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交联机操作'});
    const limit=1024;
    if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'联机操作太大'},{Connection:'close'});
    const data=await readBody(req,limit);
    if(session(req)!==sid||currentUser(req)?.id!==user.id)return json(res,401,{error:'请先登录'});
    return json(res,200,await arcadeApi().act(actor,action,data));
  }
  if (url.pathname.startsWith('/api/match-three/')) {
    const game=gameForPair();
    if (req.method==='GET' && url.pathname==='/api/match-three/leaderboard') {
      const minutes=url.searchParams.getAll('duration');
      const duration=minutes.length===1&&/^(3|5|10)$/.test(minutes[0])?Number(minutes[0]):null;
      return json(res,200,game.leaderboard(duration));
    }
    if(req.method==='GET' && url.pathname==='/api/match-three/current')return json(res,200,game.current(currentUser(req).id));
    if (req.method==='POST' && ['/api/match-three/start','/api/match-three/move','/api/match-three/finish'].includes(url.pathname)) {
      if(!sameOriginWrite(req))return json(res,403,{error:'不接受跨站游戏请求'});
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交游戏请求'});
      if (Number(req.headers['content-length'])>1024)return json(res,413,{error:'游戏请求内容太长'},{Connection:'close'});
      const body=await readBody(req,1024);
      const viewer=currentUser(req);
      if(!viewer)return json(res,401,{error:'请先登录'});
      const operation=url.pathname.slice('/api/match-three/'.length);
      return json(res,200,game[operation](viewer.id,body));
    }
    return json(res,404,{error:'没有这个游戏接口'});
  }
  if(url.pathname==='/api/couple-wheel'){
    if(req.method!=='GET')return json(res,405,{error:'游戏端只读'},{Allow:'GET'});
    if(!sameOriginWrite(req))return json(res,403,{error:'不能跨站访问转盘'});
    return json(res,200,wheelForPair(),{'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'});
  }
}
module.exports={matches,handle};
