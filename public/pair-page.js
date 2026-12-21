// Document-scoped intent only. These values must match the live server session;
// they do not grant a role or establish a relationship. Never persist either.
(() => {
 'use strict';
 const baseFetch=window.fetch.bind(window);
 let context=null,relationship=null,kind=null,role=null,fullHomePage=false,inert=false,pending=null,paused=false;
 const ended=()=>new Error('此页的账号或配对已变化，请重新打开。');
 function stop(){
  if(inert)return;inert=true;
  const main=document.createElement('main'),text=document.createElement('p'),button=document.createElement('button');
  text.textContent='此页已不能确认原来的账号、配对或权限。为避免误存，已清除旧内容。';
  document.body.style.visibility='';document.body.inert=false;
  button.textContent='重新打开';button.onclick=()=>location.replace(location.pathname);
  main.setAttribute('role','alert');main.append(text,button);
  document.body.replaceChildren(main);document.title='请重新打开';
 }
 function bind(me){
  if(inert||!/^[A-Za-z0-9_-]{43}$/.test(me?.pageContext||'')||!me?.pairAccess){stop();throw ended();}
  const next=me.pairAccess,fullHome=(next.kind==='legacy'||(me.coupleHome===true&&location.search==='?couple=1'))&&next.paired===true;
  if(context && (context!==me.pageContext||role!==me.role||kind!==next.kind||relationship!==(next.pairId??null))){stop();throw ended();}
  context=me.pageContext;kind=next.kind;role=me.role;fullHomePage=fullHome;relationship=next.pairId??null;
  if((fullHomePage||kind==='shared')&&!(typeof relationship==='string'&&relationship)){stop();throw ended();}
 }
 function pausePage(){if(context&&!inert){paused=true;document.body.style.visibility='hidden';document.body.inert=true;}}
 function confirmPage(mask=false){
  if(inert||!context)return;
  if(mask===true)pausePage();
  if(document.hidden||pending)return;
  pending=window.fetch('/api/me',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000)}).then(async r=>{
    if(!r.ok)throw ended();
    bind(await r.json());
    if(!document.hidden&&!inert){paused=false;document.body.style.visibility='';document.body.inert=false;}
  }).catch(stop).finally(()=>{pending=null;if(paused&&!inert&&!document.hidden)confirmPage();});
 }
 window.fetch=async function(input,init){
  const url=new URL(input instanceof Request?input.url:String(input),location.href);
  if(url.origin!==location.origin||!url.pathname.startsWith('/api/'))return baseFetch(input,init);
  if(inert)throw ended();
  const expected=context,raw=init||{};
  const method=(raw.method||(input instanceof Request?input.method:'GET')).toUpperCase();
  if(expected&&paused&&!['GET','HEAD'].includes(method))throw new Error('正在核对账号，请稍后再试。');
  if(expected){
   const headers=new Headers(raw.headers??(input instanceof Request?input.headers:undefined));
   if(headers.has('X-Couple-Personal-Page')&&headers.get('X-Couple-Personal-Page')!==expected){stop();throw ended();}
   headers.set('X-Couple-Personal-Page',expected);
   if(fullHomePage&&!url.pathname.startsWith('/api/admin/')&&!url.pathname.startsWith('/api/profile')&&!['/api/logout','/api/me'].includes(url.pathname))headers.set('X-Pair-Id',relationship);
   init={...raw,headers,cache:'no-store',mode:'same-origin',redirect:'error'};
  }
  const r=await baseFetch(input,init);
  if(inert)throw ended();
  if(expected){
   if(r.status===401){stop();throw ended();}
   if(r.status===403||r.status===409){
    const data=await r.clone().json().catch(()=>null);
    if(['personal-page-changed','couple-context-changed'].includes(data?.code)||fullHomePage&&['pair-required','pair-changed','pair-scope-changed','couple-pair-required','couple-pair-changed','couple-scope-required'].includes(data?.code)){stop();throw ended();}
   }
   if(fullHomePage&&r.ok&&url.pathname.startsWith('/api/together')&&(init?.method||'').toUpperCase()==='POST'){
    const data=await r.clone().json().catch(()=>null);
    if(data?.pairChanged===true){stop();throw ended();}
   }
  }
  return r;
 };
 // Only a successful pair-management response from an explicitly clicked action may
 // acknowledge a new scope in place; never adopt a new scope during background checks.
 function acceptedPair(p){if(!inert&&context&&!fullHomePage&&['locked','shared'].includes(p?.kind)){kind=p.kind;relationship=p.pairId??null;}}
 Object.defineProperty(window,'CouplePairPage',{value:Object.freeze({bind,stop,acceptedPair})});
 try{const channel=new BroadcastChannel('couple-account-session');channel.onmessage=()=>confirmPage(true);}catch{}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pausePage();else confirmPage(true);});window.addEventListener('focus',()=>confirmPage(true));
 window.addEventListener('pageshow',e=>{if(e.persisted&&context)stop();});
 setInterval(confirmPage,15000);
})();
