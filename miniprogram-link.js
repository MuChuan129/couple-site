'use strict';
function manualPage(nonce,bound,local=false,bindingEnabled=false,pageContext='') {
 const heading=local?'本机小程序登录':'绑定微信小程序';
 const instructions=local?'只授权当前登录的家庭账号，不绑定微信，不更改网站资料。登录码一分钟有效，只能使用一次；不要发给别人。':'只会绑定当前登录的家庭账号。把绑定码输入自己的微信小程序，五分钟内有效且只能用一次。小程序会提供确认码，填回本页后才完成绑定。不要把任一码发给其他人。';
 const issue=local?'生成一次性登录码':'生成一次性绑定码';
 const label=local?'登录码':'绑定码';
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${heading}</title><style>body{font:16px system-ui,sans-serif;background:#fcf8f6;color:#4b3642;margin:0}main{max-width:36rem;margin:4rem auto;padding:24px}input,button{font:inherit;padding:10px;border:1px solid #d6a6ba;border-radius:10px}button{background:#f4dce5}input{margin:12px 0;width:100%;box-sizing:border-box}a{color:inherit}p{line-height:1.65}</style><main><a href="/">返回小小的我们</a><h1>${heading}</h1><p>${instructions}</p><button id="action" data-bound="${bound?'yes':'no'}">${bound?'解除此账号的微信绑定':issue}</button><div id="output" hidden><label for="code">${label}</label><input id="code" type="text" readonly autocomplete="off" spellcheck="false"></div><form id="confirmForm" hidden><label for="proof">小程序显示的确认码</label><input id="proof" type="text" maxlength="12" autocomplete="off" autocapitalize="none" spellcheck="false" required><button id="confirmButton">确认绑定此微信</button></form><p id="notice" role="status"></p></main><script nonce="${nonce}">
const action=document.querySelector('#action'),output=document.querySelector('#output'),code=document.querySelector('#code'),notice=document.querySelector('#notice');
const confirmForm=document.querySelector('#confirmForm'),proof=document.querySelector('#proof'),confirmButton=document.querySelector('#confirmButton');
const bindingEnabled=${JSON.stringify(local||bindingEnabled)};
const pageContext=${JSON.stringify(/^[A-Za-z0-9_-]{43}$/.test(pageContext)?pageContext:'')};
let clear;
confirmForm.addEventListener('submit',async e=>{
 e.preventDefault();if(confirmForm.hidden||!code.value||confirmButton.disabled||action.disabled)return;
 confirmButton.disabled=true;action.disabled=true;
 try{
  const r=await fetch('/api/miniprogram/web-confirm-bind',{method:'POST',headers:{'Content-Type':'application/json','X-Couple-Personal-Page':pageContext},body:JSON.stringify({ticket:code.value,proof:proof.value.trim()}),cache:'no-store'});
  const result=await r.json();
  if(!r.ok){notice.textContent=result.error||'没有完成绑定';return;}
  clearTimeout(clear);code.value='';output.hidden=true;confirmForm.hidden=true;
  action.dataset.bound='yes';action.textContent='解除此账号的微信绑定';notice.textContent='已完成绑定。现在可返回小程序，用微信登录。';
 }catch{notice.textContent='暂时无法确认，请重试。';}finally{proof.value='';confirmButton.disabled=false;action.disabled=false;}
});
action.addEventListener('click',async()=>{
 const bound=action.dataset.bound==='yes';if(bound&&!confirm('解除绑定后，此微信的小程序会话会失效。确认解除？'))return;
 action.disabled=true;code.value='';proof.value='';output.hidden=true;confirmForm.hidden=true;clearTimeout(clear);
 try{
  const r=await fetch('/api/miniprogram/'+(bound?'web-unbind':'web-bind'),{method:'POST',headers:{'Content-Type':'application/json','X-Couple-Personal-Page':pageContext},body:'{}',cache:'no-store'});
  const value=await r.json();
  if(!r.ok){notice.textContent=value.error||'暂时无法完成';return;}
  if(bound){action.dataset.bound='no';action.hidden=!bindingEnabled;action.textContent='生成一次性绑定码';notice.textContent='已解除绑定。';return;}
  code.value=value.ticket;output.hidden=false;confirmForm.hidden=${JSON.stringify(local)};notice.textContent=${JSON.stringify(local?'在开发者工具输入登录码，再点登录本机网站。':'在微信小程序输入绑定码，再点微信登录。')};
  clear=setTimeout(()=>{code.value='';proof.value='';output.hidden=true;confirmForm.hidden=true;notice.textContent='登录码已过期。';},${local?60000:300000});
 }catch{notice.textContent='暂时无法完成，请稍后再试。';}finally{action.disabled=false;}
});
</script></html>`;
}

function page(nonce,bound,local=false,bindingEnabled=false,pageContext='',qrMode='off') {
 if(local||!bindingEnabled||!['official','internal'].includes(qrMode))
  return manualPage(nonce,bound,local,bindingEnabled,pageContext);
 return qrPage(nonce,bound,pageContext,qrMode);
}

function qrPage(nonce,bound,pageContext,mode) {
 const context=/^[A-Za-z0-9_-]{43}$/.test(pageContext)?pageContext:'';
 const official=mode==='official';
 const introduction=official?'使用另一部手机的微信扫一扫，按小程序内的提示申请绑定。两端短码一致后，再回到这个网页确认。当前不提供微信跳转链接；也可选择手工绑定。':'仅开发联调：请打开小程序内的扫一扫。本二维码不是微信首页扫一扫可直接打开的小程序码。两端短码一致后，再回到此网页确认。';
 const imageAlt=official?'用于打开指定小程序的短期专属小程序码':'仅用于开发联调的小程序内扫码二维码';
 return String.raw`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>绑定微信小程序</title>
<style>
*{box-sizing:border-box}body{font:16px system-ui,sans-serif;background:#fcf8f6;color:#4b3642;margin:0}main{max-width:36rem;margin:clamp(16px,8vh,64px) auto;padding:clamp(16px,4vw,24px)}[hidden]{display:none!important}h1{font-size:1.7rem;margin:18px 0 10px}h2{font-size:1.12rem;margin:0 0 10px}p{line-height:1.65;margin:10px 0}a{color:inherit}button,input{font:inherit}button{min-height:44px;border:1px solid #d6a6ba;border-radius:10px;padding:10px 13px;background:#f4dce5;color:#4b3642;cursor:pointer}button:disabled{opacity:.48;cursor:default}button:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid #9a5673;outline-offset:3px}.quiet{background:transparent}.plain{background:transparent;border-color:transparent;text-decoration:underline;text-underline-offset:3px;padding-inline:4px}.actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:16px 0}.card{border-top:1px solid #e5d6dc;padding-top:18px;margin-top:20px}.small{font-size:.88rem;color:#765966}.test-note{padding:9px 12px;border:1px solid #d9b5c4;border-radius:8px;background:#f8eaf0}.qr-box{display:grid;justify-items:center;gap:8px;text-align:center;margin:20px 0}.qr-box img{width:min(248px,100%);aspect-ratio:1;object-fit:contain;background:white;border:1px solid #e8dce1;border-radius:10px;padding:8px}.compare{padding:14px;background:#f7eef1;border:1px solid #e3cdd7;border-radius:10px}.compare-code{display:block;font-variant-numeric:tabular-nums;font-size:2rem;font-weight:760;letter-spacing:.16em;line-height:1.5;color:#513445}.check{display:flex;gap:9px;align-items:flex-start;margin:12px 0;line-height:1.5}.check input{margin-top:3px;width:20px;height:20px;flex:none;accent-color:#a75c7b}.field{width:100%;padding:10px;border:1px solid #d6a6ba;border-radius:10px;margin:8px 0 12px;background:white;color:#4b3642}.notice{min-height:1.65em;color:#6f495b;overflow-wrap:anywhere}@media(forced-colors:active){button:focus-visible,a:focus-visible,input:focus-visible{outline-color:Highlight}.compare,.qr-box img{border-color:CanvasText}}
</style>
<main><a href="/">返回小小的我们</a><h1>绑定微信小程序</h1><p>只绑定当前登录的网站账号。请勿把二维码、绑定码或确认码分享给其他人。</p>
<section id="boundPanel" class="card" ${bound?'':'hidden'}><h2>已绑定微信</h2><p class="small">解除后，此微信的小程序会话将失效。</p><button id="unbind" type="button" class="quiet">解除该账号的微信绑定</button></section>
<section id="qrPanel" class="card" ${bound?'hidden':''}><h2>扫码绑定</h2><p class="${official?'small':'test-note'}">${introduction}</p>
<div class="actions"><button id="qrIssue" type="button">生成专属二维码</button><button id="qrCancel" type="button" class="quiet" hidden>取消本次绑定</button><button id="manualToggle" type="button" class="plain">手工绑定</button></div>
<div id="qrImageBox" class="qr-box" hidden><img id="qrImage" alt="${imageAlt}"><p class="small">只用于本次申请，扫码不会自动绑定。</p></div>
<p id="qrTime" class="small" hidden></p>
<div id="qrReview" class="compare" hidden><span class="small">核对手机上显示的短码</span><strong id="qrDisplayCode" class="compare-code" dir="ltr"></strong><p id="qrReviewHint" class="small"></p><div id="qrConfirmArea" hidden><label class="check"><input id="qrAgreed" type="checkbox">我已核对，网页与手机显示的短码完全一致。</label><button id="qrConfirm" type="button" disabled>确认绑定</button></div></div>
</section>
<section id="manualPanel" class="card" hidden><h2>手工绑定（备用）</h2><p class="small">生成一次性绑定码，在小程序输入；小程序显示确认码后，在此网页输入并确认。改用二维码会使旧手工码失效。</p><div class="actions"><button id="manualIssue" type="button">生成一次性绑定码</button><button id="returnQr" type="button" class="plain">改用二维码</button></div>
<div id="output" hidden><label for="code">绑定码</label><input id="code" class="field" type="text" readonly autocomplete="off" spellcheck="false"></div>
<form id="confirmForm" hidden><label for="proof">小程序显示的确认码</label><input id="proof" class="field" type="text" maxlength="12" autocomplete="off" autocapitalize="none" spellcheck="false" required><button id="confirmButton" type="submit">确认绑定此微信</button></form></section>
<p id="notice" class="notice" role="status" aria-live="polite"></p></main><script nonce="${nonce}">
'use strict';
const $=id=>document.getElementById(id),mode=${JSON.stringify(mode)},pageContext=${JSON.stringify(context)};
const qrPanel=$('qrPanel'),boundPanel=$('boundPanel'),manualPanel=$('manualPanel'),qrIssue=$('qrIssue'),qrCancel=$('qrCancel'),manualToggle=$('manualToggle'),qrImageBox=$('qrImageBox'),qrImage=$('qrImage'),qrTime=$('qrTime'),review=$('qrReview'),displayCode=$('qrDisplayCode'),reviewHint=$('qrReviewHint'),confirmArea=$('qrConfirmArea'),agreed=$('qrAgreed'),qrConfirm=$('qrConfirm'),notice=$('notice'),manualIssue=$('manualIssue'),returnQr=$('returnQr'),unbind=$('unbind'),output=$('output'),code=$('code'),proof=$('proof'),confirmForm=$('confirmForm'),confirmButton=$('confirmButton');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{22}$/.test(v);
const shortCode=v=>typeof v==='string'&&/^[0-9]{6}$/.test(v);
const ticketShape=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{32}$/.test(v);
const pngTypes=new Set(['image/png','image/jpeg','image/gif']),states=new Set(['issued','claimed','phone-confirmed','completed','cancelled','expired']);
let active=null,objectUrl='',pollTimer=0,tickTimer=0,statusRequest=null,manualTimer=0,busy=false,locked=false,left=false,operation='';
const note=text=>{notice.textContent=text;};
function request(route,body,{signal,keepalive=false}={}){
 return fetch('/api/miniprogram/'+route,{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json','X-Couple-Personal-Page':pageContext},body:JSON.stringify(body),cache:'no-store',signal,keepalive});
}
async function timed(route,body,ms=12000){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
 try{return await request(route,body,{signal:controller.signal});}catch(error){clearTimeout(timer);throw error;}
}
async function json(response){
 if(!(response.headers.get('Content-Type')||'').toLowerCase().includes('application/json'))return null;
 try{const value=await response.json();return value&&typeof value==='object'&&!Array.isArray(value)?value:null;}catch{return null;}
}
function validDeadline(exp,response){
 if(!Number.isSafeInteger(exp)||exp<=0)return null;
 const serverNow=Date.parse(response.headers.get('Date')||''),remaining=exp-(Number.isFinite(serverNow)?serverNow:Date.now());
 if(remaining<=0||remaining>5*60*1000+10000)return null;
 return Date.now()+remaining;
}
function releaseImage(){
 qrImageBox.hidden=true;qrImage.removeAttribute('src');
 if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl='';}
}
function clearReview(){
 review.hidden=true;confirmArea.hidden=true;displayCode.textContent='';reviewHint.textContent='';agreed.checked=false;agreed.disabled=true;qrConfirm.disabled=true;
 if(active){active.reviewId=null;active.displayCode=null;}
}
function stopPoll(){clearTimeout(pollTimer);pollTimer=0;if(statusRequest){statusRequest.abort();statusRequest=null;}}
function stopClock(){clearInterval(tickTimer);tickTimer=0;qrTime.hidden=true;qrTime.textContent='';}
function dropAttempt(){
 stopPoll();stopClock();releaseImage();clearReview();active=null;buttons();
}
function clearManual(){
 clearTimeout(manualTimer);manualTimer=0;code.value='';proof.value='';output.hidden=true;confirmForm.hidden=true;
}
function buttons(){
 const disabled=busy||locked||left;
 qrIssue.textContent=mode==='official'?(active?'重新生成小程序码':'生成专属小程序码'):(active?'重新生成联调二维码':'生成联调二维码');qrIssue.disabled=disabled;qrCancel.hidden=!active;qrCancel.disabled=disabled;manualToggle.disabled=disabled;manualIssue.disabled=disabled;returnQr.disabled=disabled;unbind.disabled=disabled;confirmButton.disabled=disabled;
 const ready=!disabled&&!document.hidden&&active&&!active.expired&&Date.now()<active.deadline&&active.state==='phone-confirmed'&&opaque(active.reviewId)&&shortCode(active.displayCode);
 agreed.disabled=!ready;qrConfirm.disabled=!ready||!agreed.checked;
}
function lockPage(){
 locked=true;dropAttempt();clearManual();note('登录或页面授权已失效。请返回网站并重新打开绑定页面。');buttons();
}
function denied(response){if(response.status===401||response.status===403){lockPage();return true;}return false;}
function invalidAttempt(response,value){
 if(response.status!==410||value?.code!=='mini-qr-invalid')return false;
 dropAttempt();note('本次二维码已失效。请重新生成，或选择手工绑定。');return true;
}
function markBound(){
 dropAttempt();clearManual();qrPanel.hidden=true;manualPanel.hidden=true;boundPanel.hidden=false;note('已经完成绑定。现在可打开小程序使用微信登录。');buttons();
}
function showQr(){
 clearManual();manualPanel.hidden=true;boundPanel.hidden=true;qrPanel.hidden=false;buttons();
}
function showManual(){
 qrPanel.hidden=true;boundPanel.hidden=true;manualPanel.hidden=false;buttons();
}
function expireLocal(){
 if(!active||active.expired)return;
 active.expired=true;stopPoll();stopClock();releaseImage();clearReview();note('本次二维码已过期。请重新生成，或取消后改用手工绑定。');buttons();
}
function showTime(){
 if(!active||active.expired)return;
 const seconds=Math.max(0,Math.ceil((active.deadline-Date.now())/1000));
 if(seconds===0){expireLocal();return;}
 qrTime.hidden=false;qrTime.textContent='本次申请剩余 '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
function startClock(){stopClock();showTime();if(active&&!active.expired)tickTimer=setInterval(showTime,1000);}
function schedule(delay=2400){
 clearTimeout(pollTimer);pollTimer=0;
 if(!active||active.expired||busy||locked||left||document.hidden||statusRequest)return;
 pollTimer=setTimeout(()=>{pollTimer=0;void poll();},delay);
}
function setBusy(on,kind=''){busy=on;operation=on?kind:'';if(on)stopPoll();buttons();if(!on)schedule();}
function terminal(value){
 if(value.state==='completed'){markBound();return true;}
 if(value.state==='cancelled'||value.state==='expired'){
  dropAttempt();note(value.state==='cancelled'?'本次绑定申请已取消。':'本次绑定申请已过期。');return true;
 }
 return false;
}
function paintStatus(snapshot,value,response){
 if(active!==snapshot||!value||!states.has(value.state))throw Error('malformed status');
 if(terminal(value))return;
 const deadline=validDeadline(value.expiresAt,response);
 if(!deadline){expireLocal();return;}
 snapshot.deadline=Math.min(snapshot.deadline,deadline);
 if(snapshot.deadline<=Date.now()){expireLocal();return;}
 const allowReview=value.state==='phone-confirmed';
 const isClaimed=value.state==='claimed'||allowReview;
 if(value.state==='issued'&&snapshot.state!=='issued')throw Error('stale status');
 if(value.state==='claimed'&&snapshot.state==='phone-confirmed')throw Error('stale status');
 snapshot.state=value.state;
 if(!isClaimed){clearReview();note(objectUrl?(mode==='official'?'等待微信扫码。请勿分享二维码。':'等待小程序内扫码（仅开发联调）。'):'二维码已隐藏。如需继续，请取消本次或重新生成。');buttons();return;}
 releaseImage();
 if(!shortCode(value.displayCode)||(allowReview&&!opaque(value.reviewId)))throw Error('invalid comparison');
 const same=snapshot.displayCode===value.displayCode&&snapshot.reviewId===(allowReview?value.reviewId:null);
 if(!same)agreed.checked=false;
 snapshot.displayCode=value.displayCode;snapshot.reviewId=allowReview?value.reviewId:null;
 displayCode.textContent=value.displayCode;review.hidden=false;confirmArea.hidden=!allowReview;
 reviewHint.textContent=allowReview?'手机已确认申请。请核对两端短码，只有完全一致才可在网页确认。':'已扫码，请先在手机小程序内核对并确认本次申请。';
 note(allowReview?'等待你在此网页最终确认。':'等待手机端确认，尚未绑定。');buttons();
}
async function poll(){
 if(!active||active.expired||busy||locked||left||document.hidden||statusRequest)return;
 const snapshot=active;if(Date.now()>=snapshot.deadline){expireLocal();return;}
 const controller=new AbortController();statusRequest=controller;let delay=2400;
 const timeout=setTimeout(()=>controller.abort(),10000);
 try{
  const response=await request('web-qr-status',{attemptId:snapshot.id},{signal:controller.signal});
  const value=await json(response);
  if(active!==snapshot||statusRequest!==controller||left)return;
  if(denied(response)||invalidAttempt(response,value))return;
  if(!response.ok)throw Error('status unavailable');
  paintStatus(snapshot,value,response);
 }catch{
  if(active===snapshot&&statusRequest===controller&&!left&&!busy&&!document.hidden){
   clearReview();note('暂时无法确认申请状态，正在重新检查。请先不要确认绑定。');delay=4500;
  }
 }finally{
  clearTimeout(timeout);
  if(statusRequest===controller){statusRequest=null;schedule(delay);}
 }
}
async function cancelActive(){
 if(!active)return true;
 const snapshot=active;
 // Do not show a stale QR or confirmation while cancellation is in flight or uncertain.
 releaseImage();clearReview();
 try{
  const response=await timed('web-qr-cancel',{attemptId:snapshot.id});
  const value=await json(response);
  if(active!==snapshot||left)return false;
  if(denied(response))return false;
  if(invalidAttempt(response,value))return true;
  if(response.ok&&value?.state==='completed'){markBound();return false;}
  if(response.ok&&(value?.state==='cancelled'||value?.state==='expired')){
   dropAttempt();note('本次绑定申请已取消。');return true;
  }
  if(value?.state==='expired'||value?.state==='cancelled'){
   dropAttempt();note('本次绑定申请已结束。');return true;
  }
  note('无法确认旧二维码已取消。请稍后重试，或等待它过期。');return false;
 }catch{
  if(active===snapshot&&!left)note('暂时无法确认旧二维码已取消。请稍后重试。');
  return false;
 }
}
async function issueQr(){
 if(busy||locked||left)return;
 setBusy(true,'issue');
 try{
  if(active&&!await cancelActive())return;
  if(left||locked||!boundPanel.hidden)return;
  clearManual();showQr();note('正在生成本次专属二维码……');
  const response=await timed('web-qr-issue',{},20000);
  if(left)return;
  if(denied(response))return;
  if(response.status!==201){note('暂时无法生成二维码。可重试，或选择手工绑定。');return;}
  const id=response.headers.get('X-Couple-QR-Attempt'),rawExpiry=response.headers.get('X-Couple-QR-Expires'),receivedMode=response.headers.get('X-Couple-QR-Mode');
  const exp=typeof rawExpiry==='string'&&/^[0-9]{12,15}$/.test(rawExpiry)?Number(rawExpiry):null;
  const deadline=validDeadline(exp,response),type=(response.headers.get('Content-Type')||'').split(';')[0].toLowerCase().trim();
  if(opaque(id))active={id,deadline:deadline||Date.now()+5*60*1000,state:'issued',reviewId:null,displayCode:null,expired:false};
  if(!active||!deadline||receivedMode!==mode||!pngTypes.has(type)){
   if(active)await cancelActive();
   if(!locked&&!left)note('未能安全确认二维码。请重新生成，或选择手工绑定。');
   return;
  }
  const blob=await response.blob();
  if(left||!active||active.id!==id)return;
  if(!pngTypes.has(blob.type.toLowerCase().split(';')[0])||blob.size===0||blob.size>1024*1024){
   await cancelActive();if(!locked&&!left)note('二维码图片不可用，可重试或手工绑定。');return;
  }
  releaseImage();objectUrl=URL.createObjectURL(blob);qrImage.src=objectUrl;
  try{if(typeof qrImage.decode==='function')await qrImage.decode();}
  catch{await cancelActive();if(!locked&&!left)note('无法显示二维码，请重试或手工绑定。');return;}
  if(left||!active||active.id!==id)return;
  if(Date.now()>=active.deadline){expireLocal();return;}
  qrImageBox.hidden=false;startClock();note(mode==='official'?'等待微信扫码。请勿分享二维码。':'等待小程序内扫码（仅开发联调）。');
 }catch{
  if(active){await cancelActive();}
  if(!locked&&!left)note('暂时无法生成二维码。请重试或改用手工绑定。');
 }finally{setBusy(false);}
}
qrIssue.addEventListener('click',()=>void issueQr());
qrCancel.addEventListener('click',async()=>{
 if(busy||locked||!active)return;
 setBusy(true,'cancel');try{await cancelActive();}finally{setBusy(false);}
});
manualToggle.addEventListener('click',async()=>{
 if(busy||locked||left)return;
 setBusy(true,'manual');try{if(!await cancelActive()||!boundPanel.hidden)return;showManual();note('请生成手工绑定码。');}finally{setBusy(false);}
});
returnQr.addEventListener('click',()=>void issueQr());
agreed.addEventListener('change',buttons);
qrConfirm.addEventListener('click',async()=>{
 if(active&&Date.now()>=active.deadline){expireLocal();return;}
 if(busy||locked||left||qrConfirm.disabled||!agreed.checked||!active||active.state!=='phone-confirmed'||!opaque(active.reviewId)||!shortCode(active.displayCode))return;
 const snapshot=active,reviewId=snapshot.reviewId;setBusy(true,'confirm');clearReview();
 try{
  const response=await timed('web-qr-confirm',{attemptId:snapshot.id,reviewId,agreed:true}),value=await json(response);
  if(active!==snapshot||left)return;
  if(denied(response)||invalidAttempt(response,value))return;
  if(response.ok&&value?.state==='completed'){markBound();return;}
  if(response.ok&&value&&terminal(value))return;
  note('尚未确认绑定成功。请等待状态复核，再核对短码。');
 }catch{if(!left)note('网络暂时不可用。正在复核绑定状态，不会自动再次提交。');}
 finally{if(active===snapshot){snapshot.reviewId=null;snapshot.displayCode=null;}setBusy(false);}
});
manualIssue.addEventListener('click',async()=>{
 if(busy||locked||left||manualPanel.hidden)return;
 setBusy(true,'manual');clearManual();
 try{
  if(active&&!await cancelActive())return;
  const response=await timed('web-bind',{}),value=await json(response);
  if(left||denied(response))return;
  const deadline=value&&validDeadline(value.expiresAt,response);
  if(!response.ok||!ticketShape(value?.ticket)||!deadline){note('暂时无法生成绑定码，请重试。');return;}
  code.value=value.ticket;output.hidden=false;confirmForm.hidden=false;note('在小程序输入绑定码，手机显示确认码后返回此网页确认。');
  manualTimer=setTimeout(()=>{clearManual();note('绑定码已过期。');},Math.max(0,deadline-Date.now()));
 }catch{if(!left)note('暂时无法生成绑定码，请稍后重试。');}finally{setBusy(false);}
});
confirmForm.addEventListener('submit',async event=>{
 event.preventDefault();if(busy||locked||left||confirmForm.hidden||!ticketShape(code.value)||!/^[A-Za-z0-9_-]{12}$/.test(proof.value.trim()))return;
 setBusy(true,'manual-confirm');
 try{
  const response=await timed('web-confirm-bind',{ticket:code.value,proof:proof.value.trim()}),value=await json(response);
  if(left)return;
  if(response.status===401){lockPage();return;}
  if(!response.ok||value?.ok!==true){note('未完成绑定，请核对小程序确认码或重新生成。');return;}
  markBound();
 }catch{if(!left)note('暂时无法确认，请重试。');}finally{proof.value='';setBusy(false);}
});
unbind.addEventListener('click',async()=>{
 if(busy||locked||left||boundPanel.hidden||!window.confirm('解除绑定后，此微信的小程序会话将失效。确认解除？'))return;
 setBusy(true,'unbind');
 try{
  const response=await timed('web-unbind',{}),value=await json(response);
  if(left||denied(response))return;
  if(!response.ok||value?.ok!==true){note('暂时无法解除绑定，请重试。');return;}
  showQr();note('已解除绑定。');
 }catch{if(!left)note('暂时无法解除绑定，请重试。');}finally{setBusy(false);}
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){stopPoll();if(active)clearReview();buttons();}
 else{if(active&&Date.now()>=active.deadline)expireLocal();buttons();schedule(0);}
});
window.addEventListener('pagehide',()=>{
 const id=active?.id,canCancel=id&&!locked&&operation!=='confirm'&&operation!=='cancel';
 left=true;dropAttempt();clearManual();
 if(canCancel)void request('web-qr-cancel',{attemptId:id},{keepalive:true}).catch(()=>{});
});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
buttons();
if(!pageContext)lockPage();
</script></html>`;
}


module.exports={page};

