
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const pathFor = value => fileURLToPath(new URL(value, import.meta.url));
const raw = value => fs.readFileSync(pathFor(value));
const hash = value => createHash('sha256').update(value).digest('hex');
const exactWidget = 'e972ec6c32d2102eb868104b5216872ecea9fb971c365dff06ed7a0c2d5643fa';

function once(input, from, next) {
  if (input.split(from).length !== 2) throw Error('Expected one login boundary: ' + from.slice(0, 75));
  return input.replace(from, () => next);
}
function section(input, from, to, next) {
  if (input.split(from).length !== 2 || input.split(to).length !== 2) throw Error('Ambiguous login boundary');
  const at = input.indexOf(from), end = input.indexOf(to, at + from.length);
  if (end < 0) throw Error('Login boundary moved');
  return input.slice(0, at) + next + input.slice(end);
}
function asset(html, name, url) {
  const escaped = name.replace('.', '\\.');
  const re = new RegExp('/' + escaped + '(?:\\?v=[^"\\s]+)?(?=")', 'g');
  if (html.match(re)?.length !== 1) throw Error('Expected one login-related asset pin ' + name);
  return html.replace(re, () => url);
}
function changeText(buffer, update) {
  const input = buffer.toString('utf8'), nl = input.includes('\r\n') ? '\r\n' : '\n';
  return Buffer.from(update(input.replaceAll('\r\n', '\n')).replaceAll('\n', nl));
}
const loginController = "\n        const loginRoot=$('#login'), loginStatus=$('#loginAltchaStatus');\n        const signInLabel='打开我们的空间', verifyLabel='正在验证…', requestLabel='正在登录…';\n        const loginName=$('#username');\n        let verifier=null;\n\n        function awaitLoginLoad(work,signal){\n            signal.throwIfAborted();\n            return new Promise((resolve,reject)=>{\n                const cancel=()=>reject(signal.reason);\n                signal.addEventListener('abort',cancel,{once:true});\n                Promise.resolve(work).then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel));\n            });\n        }\n        async function verifyLogin(attempt){\n            const signal=AbortSignal.any([attempt.controller.signal,AbortSignal.timeout(22000)]);\n            try{\n                if(!verifier){\n                    const mod=await awaitLoginLoad(import('__VERIFIER_URL__'),signal);\n                    signal.throwIfAborted();\n                    verifier=mod.createLoginAltcha({root:loginRoot});\n                }\n                return await verifier.verify({signal});\n            }catch(error){\n                if(attempt.controller.signal.aborted)throw Object.assign(new Error('cancelled'),{code:'login-altcha-cancelled'});\n                if(signal.aborted&&signal.reason?.name==='TimeoutError')throw Object.assign(new Error('timeout'),{code:'login-altcha-timeout'});\n                throw error;\n            }\n        }\n        function loginLabel(label){\n            const nativeLabel=loginSlot.querySelector('[data-login-action-label]');\n            if(nativeLabel)nativeLabel.textContent=label;\n        }\n        function loginPhase(attempt,phase){\n            attempt.phase=phase;\n            loginSlot.toggleAttribute('data-login-verifying',phase==='verifying');\n            loginLabel(phase==='verifying'?verifyLabel:requestLabel);\n            loginStatus.textContent=phase==='verifying'?'正在验证，请稍候。':'正在登录，请稍候。';\n        }\n        function resolveLogin(attempt,failure){\n            if(loginAttempt!==attempt)return;\n            loginAttempt=null;\n            loginSlot.removeAttribute('data-login-busy');\n            loginSlot.removeAttribute('data-login-verifying');\n            loginSlot.removeAttribute('aria-busy');\n            loginStatus.textContent='';\n            loginLabel(signInLabel);\n            const button=$('#loginBtn');\n            if(button&&!button.hasAttribute('data-official-login-action')){\n                button.disabled=false;\n                button.removeAttribute('aria-busy');\n            }\n            if(attempt.fieldLock){loginName.readOnly=false;passwordInput.readOnly=false;}\n            if(failure)attempt.reject(failure);\n            else attempt.resolve();\n        }\n        function promptError(error,badCredential){\n            if(badCredential)return '账号或暗号不正确';\n            if(error.code==='login-altcha-cancelled')return '输入有变动，请重新点击验证。';\n            if(error.code==='login-altcha-insecure')return '当前地址不支持安全验证，请使用本机 localhost 打开。';\n            if(error.code==='login-altcha-timeout')return '安全验证超时，请再点一次。';\n            if(error.code==='login-altcha-rate'||error.status===429)return '验证请求太频繁，请稍后再试。';\n            if(error.data?.code==='login-altcha-expired')return '安全验证已过期，请再点一次。';\n            if(error.code==='login-altcha-failed'||error.data?.code==='login-altcha-invalid')return '安全验证没完成，请再点一次。';\n            if(error.code==='login-altcha-unavailable'||error instanceof TypeError)return '安全验证暂不可用，请再试一次。';\n            if(error.name==='TimeoutError'||error.name==='AbortError')return '登录请求超时，请再试一次。';\n            if(error.message==='没有收到登录成功的确认。请再试一次。')return error.message;\n            return '暂时无法登录，请再试一次。';\n        }\n        function invalidLoginInput(message,field){\n            showLoginFieldError(message,field.id);\n            field.focus({preventScroll:true});\n            return Promise.reject(new Error(message));\n        }\n        for(const field of [loginName,passwordInput])field.addEventListener('input',()=>{\n            if(loginAttempt?.phase==='verifying')loginAttempt.controller.abort();\n        });\n        addEventListener('pagehide',()=>{\n            if(loginAttempt?.phase==='verifying')loginAttempt.controller.abort();\n            verifier?.reset();\n        });\n\n        function enter(){\n            if(enteringHome)return Promise.resolve();\n            if(loginAttempt)return loginAttempt.promise;\n            const requested=loginName.value.trim().toLowerCase();\n            const signingIn=establishedSession!==requested;\n            const passphrase=signingIn?passwordInput.value:null;\n            if(!requested)return invalidLoginInput('请填写账号。',loginName);\n            if(signingIn&&!passphrase)return invalidLoginInput('请输入暗号。',passwordInput);\n            if(signingIn&&(requested.length>128||passphrase.length>1024))\n                return invalidLoginInput('账号或暗号太长，请检查后再试。',requested.length>128?loginName:passwordInput);\n\n            const attempt={controller:new AbortController(),phase:null};\n            attempt.promise=new Promise((resolve,reject)=>Object.assign(attempt,{resolve,reject}));\n            loginAttempt=attempt;\n            showPassword(false);\n            showLoginFieldError();\n            loginSlot.setAttribute('data-login-busy','');\n            loginSlot.setAttribute('aria-busy','true');\n            loginPhase(attempt,signingIn?'verifying':'request');\n            const btn=$('#loginBtn');\n            if(!btn.hasAttribute('data-official-login-action')){\n                btn.disabled=true;\n                btn.setAttribute('aria-busy','true');\n            }\n            (async()=>{\n                try{\n                    if(signingIn){\n                        const altcha=await verifyLogin(attempt);\n                        if(attempt.controller.signal.aborted||loginName.value.trim().toLowerCase()!==requested||passwordInput.value!==passphrase)\n                            throw Object.assign(new Error('cancelled'),{code:'login-altcha-cancelled'});\n                        if(typeof altcha!=='string'||altcha.length>4096||!altcha)throw Object.assign(new Error('no proof'),{code:'login-altcha-failed'});\n                        loginPhase(attempt,'request');\n                        attempt.fieldLock=true;\n                        loginName.readOnly=true;\n                        passwordInput.readOnly=true;\n                        const result=await api('/api/login',{method:'POST',signal:AbortSignal.timeout(12000),\n                            body:JSON.stringify({username:requested,password:passphrase,altcha})});\n                        if(result?.ok!==true)throw Error('没有收到登录成功的确认。请再试一次。');\n                        establishedSession=requested;\n                        passwordInput.value='';\n                    }\n                    const signal=AbortSignal.timeout(10000);\n                    const [state,account]=await Promise.all([api('/api/state',{signal}),api('/api/me',{signal})]);\n                    enteringHome=true;\n                    resolveLogin(attempt);\n                    await showAuthenticatedHome(state,account);\n                }catch(error){\n                    if(enteringHome)return;\n                    const badCredential=error.status===401&&establishedSession!==requested&&signingIn;\n                    const sessionRejected=error.status===401;\n                    const alreadySignedIn=establishedSession===requested&&!sessionRejected;\n                    if(sessionRejected)establishedSession=null;\n                    const anchor=badCredential?'password':'loginBtn';\n                    const message=alreadySignedIn?'已登录，但空间暂时打不开。请再试一次。':promptError(error,badCredential);\n                    resolveLogin(attempt,error);\n                    showLoginFieldError(message,anchor);\n                    if(!document.hidden){\n                        if(badCredential)passwordInput.focus({preventScroll:true});\n                        else if(document.activeElement===document.body)$('#loginBtn')?.focus({preventScroll:true});\n                    }\n                }\n            })();\n            return attempt.promise;\n        }\n\n";

export function assembleLoginAltchaAssets() {
  const original = {
    html: raw('../public/index.html'), css: raw('../public/space.css'),
    glass: raw('../public/album-glass.js'), motion: raw('../public/motion.js'),
  };
  const verifier = raw('./src/login-altcha.js');
  const widget = raw('./dist-space-glass/altcha-local-stage.js');
  if (hash(widget) !== exactWidget) throw Error('ALTCHA 3.9.0 integrity mismatch');
  const glass = raw('./dist-space-glass/space-glass.js');
  if (glass.length < 50000 || !glass.toString('utf8').includes('data-official-login-action')) throw Error('Missing compiled official login action');
  const style = raw('./src/login-altcha-style.css').toString('utf8').replaceAll('\r\n','\n').trim();
  const css = changeText(original.css, text => {
    let updated = section(text,'/* In-form numeric login challenge. */\n','/* Floating official login input errors; untouched native fields. */',
      '/* Self-hosted login verification; source: frontend-react/src/login-altcha-style.css. */\n'+style+'\n' +
      '#loginNeedsScript { min-height: 100svh; display: grid; place-content: center; padding: 24px; text-align: center }\n\n');
    updated=updated.replaceAll(':is(#password, #loginMathAnswer)[aria-invalid="true"]',':is(#username, #password)[aria-invalid="true"]');
    updated=once(updated,'  #login[data-login-input-errors] #loginMathAnswer { anchor-name: --login-error-answer }\n','');
    updated=once(updated,'  #login[data-login-input-errors] #loginError[data-login-error-anchor="loginMathAnswer"] { position-anchor: --login-error-answer }\n','');
    return updated;
  });
  const verifierUrl='/login-altcha.js?v='+hash(verifier).slice(0,12);
  const cssUrl='/space.css?v=login-altcha-'+hash(css).slice(0,12);
  const glassUrl='/album-glass.js?v='+hash(glass).slice(0,12);
  const html = changeText(original.html, text => {
    if(!text.includes('CoupleAlbumModes')||!text.includes('data-pair-heartbeat-closure'))throw Error('Original album or pair unavailable');
    let updated=once(text,'    <title>小小的我们</title>','    <title>小小的我们</title>\n    <noscript><style>#entryStatus{display:none!important}</style></noscript>');
    updated=once(updated,'    <section class="login" id="login"','    <noscript><p id="loginNeedsScript">登录需要浏览器运行 JavaScript。启用后请刷新此页。</p></noscript>\n    <section class="login" id="login"');
    updated=section(updated,'            <fieldset id="loginMath">\n','            <p id="loginError"',
      '            <div data-login-altcha-mount hidden inert aria-hidden="true"></div>\n'+
      '            <p id="loginAltchaStatus" role="status" aria-atomic="true"></p>\n'+
      '            <div id="loginActionSlot"><button class="btn" id="loginBtn" type="button"><span data-login-action-label>打开我们的空间</span><span data-login-fallback-arrow aria-hidden="true">→</span></button></div>\n');
    updated=once(updated,"new Set(['username','password','loginMathAnswer','loginBtn'])","new Set(['username','password','loginBtn'])");
    updated=once(updated,"['username','password','loginMathAnswer'])document.getElementById(id).addEventListener", "['username','password'])document.getElementById(id).addEventListener");
    updated=section(updated,"        const mathFrame=$('#loginMath')","        loginSlot.addEventListener('couple-login-action'",loginController.replace('__VERIFIER_URL__',verifierUrl));
    updated=once(updated,"        mathInput.onkeydown=enterFromLoginField;","        $('#username').onkeydown=enterFromLoginField;");
    updated=once(updated,"                    loadLoginQuestion();\n","");
    if(/loginMath|loadLoginQuestion|challengeId|login-math-/.test(updated))throw Error('Numeric challenge leaked into the new UI');
    return asset(asset(updated,'space.css',cssUrl),'album-glass.js',glassUrl);
  });
  return {original,html,css,verifier,widget,glass,verifierUrl,cssUrl,glassUrl};
}
