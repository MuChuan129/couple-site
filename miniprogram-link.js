'use strict';
function page(nonce,bound,local=false,bindingEnabled=false,pageContext='') {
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
module.exports={page};

