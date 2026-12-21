let mounted=false;
export function mountPersonalSpace(root,{account,logout,message,notify,onReady,onInvalid,inviteDraft=null}){
 if(mounted||!root)return;mounted=true;
 const q=name=>root.querySelector('[data-personal="'+name+'"]');
 const status=q('status'),base='/api/personal-space/';
 const life=new AbortController(),header={'X-Couple-Personal-Page':account.pageContext};
 let busy=false,view=null,diary=null,anniversary=null,previewUrl='',inactive=false,checking=null,ready=false,channel,timer;
 let pair=null,epoch=0,peerDay='',peerRowsKey=null,needsRefresh=false,invitationKey=null;
 let home=null,activeModule='',confirmedOnline=false,shareDiaryLabel=null;
 let inviteFields=null,profileFields=null,inviteConfirmation=null;
 let moodEpoch=0,moodKnown=false,moodReading=0,moodTimer=null;
 let avatarKit=null,avatarDraft=null,avatarReader=null,avatarPath='',avatarEpoch=0,avatarSending=false;
 const avatarMimes=new Set(['image/jpeg','image/png','image/webp','image/gif']);
 const startedAt=Date.now(),targetPublicId=inviteDraft?.targetPublicId,expiresAt=inviteDraft?.expiresAt;
 let suggested=Number.isInteger(targetPublicId)&&targetPublicId>=100&&targetPublicId<=999&&
   Number.isSafeInteger(expiresAt)&&expiresAt>startedAt&&expiresAt<=startedAt+5*60000?
  {value:String(targetPublicId),expiresAt,filled:false}:null;
 let suggestionTimer=null;
 function hidePeer(){peerRowsKey=null;q('partnerDiaries').replaceChildren();q('partnerNote').textContent='';}
 const available=account.personalSpace===true||account.legacyAccount===true;
 const changed=()=>Error('配对状态已变化，已清除旧内容。请刷新配对状态。');
 const codes=new Set(['pair-required','pair-changed','pair-scope-changed','couple-pair-required','couple-pair-changed','couple-scope-required']);
 function clearBusiness(){
  ++epoch;clearPhoto();activeModule='';view=null;diary=null;anniversary=null;peerDay='';peerRowsKey=null;
  q('business').hidden=true;
  for(const k of ['photos','diaries','partnerDiaries','anniversaries','partnerNote','diaryDate'])q(k).replaceChildren();
  for(const k of ['upload','diaryForm','annivForm'])q(k).reset();
  q('diaryText').readOnly=true;q('saveDiary').disabled=true;q('shareDiary').disabled=true;
 }
 function requireRefresh(){
  closeInviteConfirmation();
  clearBusiness();pair=null;needsRefresh=true;
  q('inviteForm').hidden=true;q('invitations').replaceChildren();invitationKey=null;q('publicId').textContent='';
  q('pairState').textContent='配对状态有变化，刷新后再继续。';
  reflectHome();reflectInvites([],null);
  if(home)home.draftHint.hidden=true;
  inviteFields?.success.show('');
 }
 function checkEpoch(value){live();if(epoch!==value)throw changed();}
 function activePair(){if(pair?.kind!=='shared'||!pair.paired||typeof pair.pairId!=='string'||!pair.pairId||needsRefresh)throw changed();return pair.pairId;}
 function clearPhoto(){
  q('photoPreview')?.replaceChildren();
  if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl='';}
 }
 function invalidate(){
  if(inactive)return;
  inactive=true;closeInviteConfirmation();clearOwnMood();resetAvatarSession();life.abort();clearInterval(timer);clearTimeout(suggestionTimer);channel?.close();
  home?.dismiss();
  clearPhoto();view=null;diary=null;anniversary=null;
  root.hidden=true;root.replaceChildren();logout.disabled=true;
  onInvalid();
 }
 function live(){if(inactive)throw new Error('页面会话已失效。');}
 async function guarded(url,options={}){
  live();
  const timeout=AbortSignal.timeout(15000);
  // Keep teardown deterministic even on browsers without AbortSignal.any.
  const signal=typeof AbortSignal.any==='function'?AbortSignal.any([life.signal,timeout]):timeout;
  let r;
  try{r=await fetch(url,{credentials:'same-origin',cache:'no-store',...options,
   headers:{...header,...options.headers},signal});}
  catch(error){
   const kind=error?.name==='TimeoutError'?'timeout':error?.name==='TypeError'?'connection':'';
   if(kind)throw Object.assign(new Error(error.message),{transportIssue:kind});
   throw error;
  }
  live();
  if(r.status===401){invalidate();throw Error('页面会话已失效。');}
  if(r.status===409){
   const reason=await r.clone().json().catch(()=>null);
   live();
   if(reason?.code==='personal-page-changed'){invalidate();throw Error(reason.error);}
  }
  return r;
 }
 function checkSession(){
  if(inactive)return Promise.resolve(false);
  if(checking)return checking;
  logout.disabled=true;root.inert=true;
  checking=(async()=>{
   try{
    const r=await guarded('/api/personal-account/session');
    if(!r.ok)throw Error('无法确认会话。');
    live();
    if(ready&&available&&!needsRefresh&&!busy)await verifyPair();
    live();setOnline(!document.hidden);logout.disabled=false;root.inert=false;message.hidden=true;
    refreshOwnMood();return true;
   }catch{
    if(!inactive){setOnline(false);clearOwnMood();resetAvatarSession();requireRefresh();message.hidden=false;message.textContent='暂时无法确认登录状态，已清除内容并暂停保存。重新连通后可手动刷新。';}
    return false;
   }finally{checking=null;}
  })();
  return checking;
 }
 async function startIfReady(){
  if(!await checkSession()||ready||inactive)return;
  ready=true;onReady();
  if(available){
   q('passwordSection').hidden=account.personalSpace!==true||account.legacyAccount===true;
   mountHome();root.hidden=false;paintOwnAvatar(account);refreshOwnMood();
   void work(reloadPair);
  }
 }
 try{
  channel=new BroadcastChannel('couple-account-session');
  channel.addEventListener('message',()=>{void startIfReady();});
 }catch{}
 document.addEventListener('visibilitychange',()=>{if(document.hidden){setOnline(false);clearOwnMood();hidePeer();}else void startIfReady();},{signal:life.signal});
 window.addEventListener('focus',()=>{void startIfReady();},{signal:life.signal});
 window.addEventListener('offline',()=>{setOnline(false);clearOwnMood();},{signal:life.signal});
 window.addEventListener('online',()=>{if(!document.hidden)void startIfReady();},{signal:life.signal});
 window.addEventListener('pagehide',invalidate,{once:true,signal:life.signal});
 timer=setInterval(()=>{if(!document.hidden)void startIfReady();},15000);
 logout.addEventListener('click',async()=>{
  if(inactive||logout.disabled)return;
  logout.disabled=true;root.inert=true;
  try{
   const r=await guarded('/api/personal-account/logout',{method:'POST'});
   if(!r.ok)throw Error('未确认退出。');
   notify();invalidate();location.replace('/');
  }catch{
   if(!inactive){message.hidden=false;message.textContent='未能退出，请稍后重试。';void startIfReady();}
  }
 },{signal:life.signal});
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 function officialButton(element,variant='secondary'){
  if(element instanceof HTMLButtonElement){element.removeAttribute('data-ui-button');element.dataset.officialGlassButton=variant;}
  return element;
 }
 function canOpenModules(){
  return account.personalSpace===true&&pair?.kind==='shared'&&pair.paired===true&&typeof pair.pairId==='string'&&!!pair.pairId&&!needsRefresh;
 }
 function reflectHome(){
  if(!home)return;
  home.access.textContent=canOpenModules()?'已开启':needsRefresh||!pair?'待确认状态':pair.paired?'暂未开放':'配对后可用';
 }
 function setOnline(online){
  confirmedOnline=online===true&&navigator.onLine!==false&&!document.hidden;
  if(!home)return;
  const state=navigator.onLine===false?false:confirmedOnline?true:null;
  home.presence.dataset.online=String(state===true);
  home.paintPresence(state);
 }
 function confirmedMoodContext(){return account.ownMood===true&&confirmedOnline&&!inactive&&!document.hidden&&navigator.onLine!==false;}
 function canUseOwnMood(){return confirmedMoodContext()&&!root.inert;}
 function clearOwnMood(){
  ++moodEpoch;moodKnown=false;moodReading=0;
  clearTimeout(moodTimer);moodTimer=null;
  home?.ownMood?.clear();
 }
 async function ownMoodRequest(method,payload,version){
  if(!canUseOwnMood())throw Error('暂无可确认的登录状态，请重新打开。');
  const options=method==='PUT'?{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{method};
  const r=await guarded('/api/personal-account/mood',options);
  const row=await r.json().catch(()=>null);
  live();
  // A read-only session probe may momentarily make the shell inert. This reply
  // was independently checked by the server against this same page context.
  if(version!==moodEpoch||!confirmedMoodContext())throw Error('当前页面状态已变，请重新打开。');
  if(!r.ok)throw Error(typeof row?.error==='string'?row.error:'心情暂时不可用，请稍后重试。');
  if(!row||!Number.isSafeInteger(row.serverNow)||row.serverNow<=0)throw Error('无法确认心情状态。');
  if(row.value===null)return null;
  if(typeof row.value!=='string'||!/^[a-z]{1,24}$/.test(row.value)||!Number.isSafeInteger(row.expiresAt))
   throw Error('无法确认心情状态。');
  const remaining=row.expiresAt-row.serverNow;
  if(remaining<=0)return null;
  if(remaining>86400000+2000||(row.value==='custom'&&(typeof row.customText!=='string'||!row.customText.trim()||Array.from(row.customText).length>24)))
   throw Error('无法确认心情状态。');
  return {value:row.value,customText:row.value==='custom'?row.customText:'',expiresAt:row.expiresAt,serverNow:row.serverNow};
 }
 function rememberOwnMood(row){
  moodKnown=true;clearTimeout(moodTimer);moodTimer=null;
  if(!row)return;
  const timeLeft=row.expiresAt-row.serverNow;
  const ref=setTimeout(()=>{
   if(moodTimer!==ref||inactive)return;
   moodTimer=null;home?.ownMood?.paint(null);
  },timeLeft);
  moodTimer=ref;
 }
 function refreshOwnMood(){
  if(!home?.ownMood||!canUseOwnMood()||moodKnown||moodReading)return;
  const mark=++moodEpoch;moodReading=mark;
  void ownMoodRequest('GET',undefined,mark).then(row=>{
   if(mark!==moodEpoch)return;
   rememberOwnMood(row);home.ownMood.paint(row);
  }).catch(()=>{
   if(mark===moodEpoch&&!inactive)clearOwnMood();
  }).finally(()=>{if(moodReading===mark)moodReading=0;});
 }
 async function saveOwnMood(fields){
  if(!canUseOwnMood()||!moodKnown)throw Error('请先确认本页登录状态。');
  const value=fields?.value===''?null:fields?.value;
  const customText=typeof fields?.customText==='string'?fields.customText.trim():'';
  if(value!==null&&(typeof value!=='string'||!/^[a-z]{1,24}$/.test(value)))throw Error('请选择心情。');
  if(value==='custom'&&(!customText||Array.from(customText).length>24))throw Error('自定义心情请输入 1–24 个字符。');
  const mark=++moodEpoch;
  const row=await ownMoodRequest('PUT',value==='custom'?{value,customText}:{value},mark);
  rememberOwnMood(row);return row;
 }
 function paintIdentity(profile){
  if(!home)return;
  home.identityName.textContent=typeof profile?.displayName==='string'&&profile.displayName.trim()?profile.displayName:'我的资料';
  const gender=profile?.gender;
  const valid=gender==='male'||gender==='female';
  home.identityGender.textContent=valid?'':'性别未设置';
  home.identityGender.removeAttribute('aria-label');
  if(valid){
   const label=gender==='male'?'男':'女';
   home.identityGender.setAttribute('aria-label','性别：'+label);
   home.identityGender.append(home.icon('site-'+gender),el('span',label));
  }
  const id=Number(profile?.publicId);
  home.identityId.textContent=Number.isInteger(id)&&id>=100&&id<=999?'ID · '+id:'ID 未分配';
 }
 function reflectInvites(incoming,outgoing){
  if(!home)return;
  const count=incoming.length;
  home.invite.dataset.incoming=String(count>0);
  home.invite.dataset.outgoing=String(Boolean(outgoing));
  home.inviteAlert.hidden=!count;
  home.inviteCount.textContent=count+' 条';
  if(count)home.inviteAlert.setAttribute('aria-label','配对邀请待确认，'+count+' 条');
  else home.inviteAlert.removeAttribute('aria-label');
 }
 function clearSuggestion(erase=true){
  if(suggested?.filled&&erase&&q('inviteId').value===suggested.value)q('inviteId').value='';
  suggested=null;clearTimeout(suggestionTimer);suggestionTimer=null;
  if(home)home.draftHint.hidden=true;
 }
 function reflectSuggestion(p,incoming,outgoing){
  if(!suggested||!home)return;
  if(Date.now()>=suggested.expiresAt||p.kind!=='locked'||p.paired||p.unlinkPairId||incoming.length||outgoing||
     String(p.me.publicId)===suggested.value){clearSuggestion();return;}
  const input=q('inviteId'),canInvite=!q('inviteForm').hidden;
  if(!suggested.filled&&canInvite){
   if(input.value.trim()){clearSuggestion(false);return;}
   input.value=suggested.value;suggested.filled=true;
  }
  home.draftCopy.textContent=canInvite&&suggested.filled?
   '已填入注册时留下的另一半 ID。你还没有发送邀请。':
   '你注册时填了另一半的 ID。先完善个人资料，再确认是否发送邀请。';
  home.draftHint.hidden=false;
 }
 function focusHere(node){
  if(!node||inactive||root.inert)return;
  if(!node.matches('a,button,input,summary,[tabindex]'))node.tabIndex=-1;
  node.focus({preventScroll:true});
  node.scrollIntoView({block:'start',behavior:'auto'});
 }
 function mountHome(){
  if(home)return;
  const invite=q('pairState').closest('section');
  const inviteTitle=invite.querySelector('h2'),inviteForm=q('inviteForm'),inviteInput=q('inviteId');
  const profileTitle=root.querySelector(':scope > h2');
  const profileEdit=q('profileForm').closest('details'),identityImage=q('avatarImage');
  const security=q('passwordSection');
  const business=q('business');
  const modules=[
   ['photo','相册','把一起拍的照片放进来','site-album',q('upload').closest('details')],
   ['diary','日记','写下今天，分享由你决定','site-calendar',q('diaryForm').closest('details')],
   ['anniversary','纪念日','记下值得庆祝的日子','site-timeline',q('annivForm').closest('details')]
  ];
  const tabs=new Map(modules.map(([id,,,,details])=>[id,details]));
  const usePersonalGlass=element=>{
   element?.setAttribute('data-personal-glass-button','');
   return element;
  };
  const button=(copy,handler)=>{
   const element=el('button',copy);element.type='button';element.addEventListener('click',handler,{signal:life.signal});
   return element;
  };
  const submitFor=form=>form?.querySelector('button[type="submit"],button:not([type])');
  usePersonalGlass(submitFor(inviteForm));
  usePersonalGlass(q('reload'));
  for(const form of [q('profileForm'),q('passwordForm'),q('upload'),q('annivForm')])
   officialButton(submitFor(form),'primary');
  officialButton(q('saveDiary'),'primary');
  for(const key of ['today','shareDiary','newAnniv'])officialButton(q(key));
  // Only update this label; the official renderer may add a sibling canvas.
  const shareDiary=q('shareDiary');shareDiaryLabel=el('span',shareDiary.textContent);
  shareDiary.replaceChildren(shareDiaryLabel);
  usePersonalGlass(logout);
  for(const field of ['inviteId','displayName','gender','currentPassword','newPassword'])
   q(field)?.setAttribute('data-ui-field','');
  const icon=(name,viewBox='0 0 24 24')=>{
   const node=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS('http://www.w3.org/2000/svg','use');
   node.setAttribute('viewBox',viewBox);node.setAttribute('aria-hidden','true');node.setAttribute('focusable','false');
   use.setAttribute('href','#'+name);node.append(use);return node;
  };
  const section=(className,heading)=>{
   const element=el('section');element.className=className;element.setAttribute('aria-label',heading);return element;
  };
  const intro=section('personal-home-intro','首页入口'),introCopy=el('div'),introNav=el('div');
  introCopy.className='personal-home-intro__copy';introNav.className='personal-home-intro__nav';
  const introIcon=icon('site-heart');introIcon.classList.add('personal-home-mark');
  introCopy.append(introIcon,el('h2','小小的我们'),el('p','配对前也可以逛首页、整理自己的资料。邀请成功后，再一起使用共享功能。'));
  const own=section('personal-home-profile','个人资料和账户安全');
  own.append(profileTitle,profileEdit,security);
  introNav.append(usePersonalGlass(button('邀请另一半',()=>goInvite())),usePersonalGlass(button('个人资料',()=>focusHere(profileEdit.querySelector('summary')))));
  const identity=section('personal-home-self','我的资料概览');
  const identityAvatar=el('span'),identityBody=el('div'),identityHead=el('div'),identityBadges=el('div');
  const avatarPlaceholder=icon('site-user');
  identityAvatar.className='personal-home-self__avatar';identityBody.className='personal-home-self__body';
  identityHead.className='personal-home-self__head';identityBadges.className='personal-home-self__badges';
  avatarPlaceholder.classList.add('personal-home-self__placeholder');identityAvatar.append(avatarPlaceholder,identityImage);
  const identityName=el('strong'),identityGender=el('span'),identityId=el('span');
  identityName.className='personal-home-self__name';identityGender.className='personal-home-self__gender';identityId.className='personal-home-self__id';
  identityHead.append(identityName,identityGender);
  const sharedIdentity=window.CouplePersonalMood;
  const sharedPresence=sharedIdentity?.createPresence();
  const presence=sharedPresence?.node||el('span'),presenceLabel=el('span');
  presence.classList.add('personal-home-self__presence');
  if(!sharedPresence)presence.append(icon('site-online'),presenceLabel);
  const paintPresence=sharedPresence?state=>sharedPresence.paint(state):state=>{presenceLabel.textContent=state===true?'当前在线':state===false?'连接中断':'状态未知';};
  const ownMood=account.ownMood===true&&sharedIdentity?.mount?
   sharedIdentity.mount({root,onSave:saveOwnMood,canUse:canUseOwnMood,signal:life.signal}):null;
  const mood=ownMood?.trigger||el('span');
  mood.classList.add('personal-home-self__mood');
  if(ownMood){
   const editor=root.querySelector('dialog#personalMoodDialog');
   officialButton(editor?.querySelector('button.personal-mood-close'));
   officialButton(editor?.querySelector('button#personal-accountMoodSave[type="submit"]'),'primary');
  }else mood.append(icon('mood-unset','0 0 28 28'),el('span','未设置心情'));
  identityBadges.append(presence,mood);identityBody.append(identityHead,identityId,identityBadges);
  identity.append(identityAvatar,identityBody);
  identityImage.addEventListener('error',()=>{identityImage.hidden=true;avatarPlaceholder.removeAttribute('hidden');},{signal:life.signal});
  intro.append(introCopy,introNav);
  const inviteAlert=button(undefined,()=>focusHere(q('invitations').querySelector('.personal-invite-todo h3')||inviteTitle));
  inviteAlert.className='personal-home-invite-alert';inviteAlert.hidden=true;
  const inviteCount=el('span'),inviteLabel=el('span','配对邀请待确认');
  inviteCount.className='personal-home-invite-alert__count';inviteLabel.className='personal-home-invite-alert__label';
  inviteAlert.append(inviteLabel,inviteCount);
  const draftHint=el('div'),draftCopy=el('p');
  draftHint.className='personal-home-invite-draft';draftHint.hidden=true;
  draftCopy.setAttribute('role','status');
  const clearDraftButton=button('清除邀请草稿',()=>{
   clearSuggestion();focusHere(inviteForm.hidden?inviteTitle:inviteInput);
  });
  draftHint.append(draftCopy,officialButton(clearDraftButton));inviteForm.before(draftHint);
  inviteInput.addEventListener('input',()=>clearSuggestion(false),{signal:life.signal});
  invite.classList.add('personal-home-invitation');
  business.classList.add('personal-home-business');
  const feature=section('personal-home-features','情侣功能'),featureHead=el('div'),grid=el('div'),access=el('span');
  featureHead.className='personal-home-features__heading';grid.className='personal-home-feature-grid';access.className='personal-home-access';
  featureHead.append(el('h2','情侣功能'),access);
  for(const [id,name,caption,glyph] of modules){
   const tile=button(undefined,()=>openModule(id,tile)),host=el('div');
   host.setAttribute('data-official-glass-card-host','');
   tile.className='personal-home-feature';tile.setAttribute('data-official-glass-card','');
   const symbol=el('span'),group=el('span'),label=el('strong',name),description=el('span',caption),arrow=icon('site-right');
   symbol.className='personal-home-feature__icon';symbol.append(icon(glyph));
   group.className='personal-home-feature__copy';group.append(label,description);
   arrow.classList.add('personal-home-feature__arrow');
   tile.append(symbol,group,arrow);host.append(tile);grid.append(host);
  }
  feature.append(featureHead,grid);
  const lift=el('div');lift.className='personal-home-grid';lift.append(invite,own);
  const dialog=el('dialog'),dialogTitle=el('h2'),dialogCopy=el('p'),actions=el('div');
  const dismissButton=officialButton(button('关闭',()=>closeGate())),nextButton=officialButton(button(undefined,()=>closeGate(true)),'primary');
  const nextLabel=el('span','去邀请另一半');nextButton.append(nextLabel);
  dialog.className='personal-home-dialog';dialog.hidden=true;dialogTitle.id='personal-home-dialog-title';
  dialog.setAttribute('aria-labelledby',dialogTitle.id);dialogCopy.id='personal-home-dialog-description';dialog.setAttribute('aria-describedby',dialogCopy.id);
  actions.className='personal-home-dialog__actions';dismissButton.setAttribute('autofocus','');
  actions.append(dismissButton,nextButton);dialog.append(dialogTitle,dialogCopy,actions);
  let from=null,toInvite=false;
  function goInvite(){focusHere(q('inviteForm').hidden?inviteTitle:q('inviteId'));}
  function finishGate(){
   if(dialog.hidden)return;
   dialog.hidden=true;dialog.removeAttribute('open');dialog.classList.remove('is-inline');
   const trigger=from,jump=toInvite;from=null;toInvite=false;
   if(inactive||root.inert)return;
   if(jump)goInvite();else trigger?.focus({preventScroll:true});
  }
  function closeGate(jump=false){
   if(dialog.hidden)return;
   toInvite=jump;
   if(dialog.open&&typeof dialog.close==='function'&&!dialog.classList.contains('is-inline'))dialog.close();
   finishGate();
  }
  dialog.addEventListener('close',finishGate,{signal:life.signal});
  dialog.addEventListener('cancel',event=>{event.preventDefault();closeGate();},{signal:life.signal});
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape'&&dialog.classList.contains('is-inline')){event.preventDefault();closeGate();}},{signal:life.signal});
  function showGate(trigger){
   if(!dialog.hidden)return;
   from=trigger;toInvite=false;
   if(!pair||needsRefresh){
    dialogTitle.textContent='先确认配对状态';dialogCopy.textContent='现在无法确认配对状态。请先在首页刷新配对状态，再试一次。';
    nextButton.hidden=true;
   }else if(pair.paired){
    dialogTitle.textContent='共享功能暂未开放';dialogCopy.textContent='你们已经配对，当前站点暂未启用这项功能。';
    nextButton.hidden=true;
   }else{
    dialogTitle.textContent='先邀请另一半';dialogCopy.textContent=pair.outgoing?'邀请已发出；对方接受后，就能使用相册、日记和纪念日。':'双方确认配对后，就能与你的另一半一起使用相册、日记和纪念日。';
    nextLabel.textContent=pair.outgoing?'查看邀请状态':'去邀请另一半';nextButton.hidden=false;
   }
   dialog.hidden=false;
   try{dialog.showModal();}
   catch{dialog.classList.add('is-inline');dialog.setAttribute('open','');}
   dismissButton.focus({preventScroll:true});
  }
  const title=root.closest('#miniAccountOnly')?.querySelector('#miniAccountTitle');
  if(title)title.textContent='首页';
  root.classList.add('personal-home');root.closest('#miniAccountOnly')?.classList.add('personal-home-shell');
  root.prepend(identity,intro,inviteAlert,lift,feature);root.append(dialog);
  mountAvatarEditor(profileEdit,identityImage,avatarPlaceholder,icon);
  mountLocalFormFeedback();
  home={access,tabs,showGate,dismiss(){closeGate();},icon,identityName,identityGender,identityId,avatarPlaceholder,presence,paintPresence,ownMood,invite,inviteAlert,inviteCount,draftHint,draftCopy};
  paintIdentity(account);setOnline(confirmedOnline);reflectHome();reflectInvites([],null);
  if(suggested)suggestionTimer=setTimeout(clearSuggestion,Math.max(0,suggested.expiresAt-Date.now()));
 }
 function presentModule(){
  if(!home||!view||!canOpenModules()||!home.tabs.has(activeModule)){q('business').hidden=true;return;}
  for(const [id,details] of home.tabs){details.hidden=id!==activeModule;if(id===activeModule)details.open=true;}
  q('business').hidden=false;
 }
 function openModule(id,trigger){
  if(inactive||root.inert||busy||!home?.tabs.has(id))return;
  if(!canOpenModules()){home.showGate(trigger);return;}
  void work(async()=>{
   activeModule=id;
   if(!view)await refresh();else presentModule();
   if(!q('business').hidden)focusHere(home.tabs.get(id).querySelector('summary'));
  });
 }
 async function api(route,method='GET',data,scope=''){
  const version=epoch;
  const options={method};
  if(data!==undefined){
   const photo=data instanceof Blob;
   options.headers={'Content-Type':photo?data.type:'application/json'};
   options.body=photo?data:JSON.stringify(data);
  }
  if(scope)options.headers={...options.headers,'X-Pair-Id':scope};
  const r=await guarded(base+route,options);
  const x=await r.json();
  live();
  if(!r.ok){
   const code=typeof x?.code==='string'?x.code:'';
   const error=codes.has(code)?changed():new Error(typeof x?.error==='string'?x.error:'暂时无法访问，请刷新后再试。');
   if(codes.has(code))requireRefresh();
   throw Object.assign(error,{code,status:r.status});
  }
  if(scope)checkEpoch(version);
  return x;
 }
 async function work(fn,onLocalError=null){
  if(inactive||busy||root.inert)return;
  busy=true;if(!onLocalError)status.textContent='正在处理…';
  try{await fn();if(!inactive&&!onLocalError)status.textContent='';}
  catch(e){if(!inactive){if(onLocalError)onLocalError(e);else status.textContent=e.message||'暂时无法连接，请稍后重试。';}}
  finally{busy=false;}
 }
 const targetUnavailable='找不到可配对的用户，请核对三位 ID 和双方配对条件。';
 const inviteIssues=new Map([
  ['pair-id-invalid','请输入 100–999 的三位 ID。'],
  ['pair-self','不能邀请自己，请填写另一半的 ID。'],
  ['pair-own-gender-required','请先在“编辑资料”里填写并保存自己的性别。'],
  ['pair-profile-required','请先完善自己的资料并保存，再发送邀请。'],
  ['pair-already-linked','你已有配对。请先查看当前的配对状态。'],
  ['pair-own-pending','你已发出邀请。请等待对方确认，或撤回后再试。'],
  ['pair-invite-rate-limit','发送邀请过于频繁，请稍后再试。'],
  ['pair-target-unavailable',targetUnavailable],
  ['pair-invitation-unavailable','该邀请已失效，请刷新配对状态。']
 ]);
 const invalidInvite=new Set(['pair-id-invalid','pair-self','pair-target-unavailable']);
 const inviteIssueError=code=>Object.assign(new Error(inviteIssues.get(code)),{code});
 function localFeedback(anchor,id,field=null){
  const node=el('p');
  node.id=id;node.className='personal-local-feedback';
  node.setAttribute('role','status');node.setAttribute('aria-atomic','true');
  anchor.after(node);
  if(field){
   const described=new Set((field.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));
   described.add(id);field.setAttribute('aria-describedby',[...described].join(' '));
  }
  return {show(copy='',state='',invalid=false){
   if(inactive)return;
   node.dataset.state=state;
   node.toggleAttribute('data-ui-error',state==='error'&&Boolean(copy));
   if(node.textContent!==copy)node.textContent=copy;
   if(field){if(invalid)field.setAttribute('aria-invalid','true');else field.removeAttribute('aria-invalid');}
  }};
 }
 function mountLocalFormFeedback(){
  const invite=q('inviteForm'),id=q('inviteId');
  const profile=q('profileForm'),name=q('displayName'),gender=q('gender');
  invite.noValidate=profile.noValidate=true; // Keep rules, use accessible messages next to the inputs.
  const pairingHelp=el('p','双方都要填写性别、性别不同，且都未配对。');
  pairingHelp.id='personal-invite-help';pairingHelp.className='personal-local-field-note';
  (id.closest('label')||id).after(pairingHelp);
  id.setAttribute('aria-describedby',[id.getAttribute('aria-describedby'),pairingHelp.id].filter(Boolean).join(' '));
  inviteFields={field:localFeedback(id.closest('label')||id,'personal-invite-error',id),success:localFeedback(invite,'personal-invite-confirmation')};
  profileFields={
   name:localFeedback(name.closest('label')||name,'personal-profile-name-error',name),
   gender:localFeedback(gender.closest('label')||gender,'personal-profile-gender-error',gender),
   result:localFeedback(profile.querySelector('button[type="submit"],button:not([type])'),'personal-profile-result')
  };
  const events={signal:life.signal};
  id.addEventListener('input',()=>{inviteFields.field.show();inviteFields.success.show();},events);
  name.addEventListener('input',()=>{profileFields.name.show();profileFields.result.show();},events);
  gender.addEventListener('change',()=>{profileFields.gender.show();profileFields.result.show();},events);
 }
 function focusInvalid(node){
  if(inactive||root.inert||!node)return;
  node.focus({preventScroll:true});node.scrollIntoView({block:'nearest'});
 }
 function showInviteError(error,field,raw){
  if(!inviteFields||field.value!==raw)return;
  if(error?.name==='AbortError'){inviteFields.field.show();return;}
  const code=error?.code||'',oldTarget=error?.status===409&&!inviteIssues.has(code)&&!codes.has(code);
  const transport=error?.transportIssue;
  const connectionCopy=navigator.onLine===false||transport==='offline'?'网络已断开。连接恢复后，请先刷新配对状态。':
   transport==='timeout'||error?.name==='TimeoutError'?'连接网站超时，请先刷新配对状态再试。':
   transport==='connection'?'暂时连接不上网站，请先刷新配对状态再试。':'';
  const copy=inviteIssues.get(code)||(oldTarget?targetUnavailable:codes.has(code)?'配对状态有变化，请先刷新。':
   error?.status===429?inviteIssues.get('pair-invite-rate-limit'):connectionCopy||'暂时无法确认邀请结果，请稍后再试。');
  inviteFields.field.show(copy,'error',invalidInvite.has(code)||oldTarget);
 }
 function entries(container,rows,label,activate){
  const make=row=>{
   const button=el('button',label(row));button.type='button';button.addEventListener('click',()=>work(()=>activate(row)));return button;
  };
  container.replaceChildren(...(rows.length?rows.map(make):[el('p','暂时没有记录')]));
 }
 const acceptanceTitle='接受配对邀请？',acceptanceLabel='接受邀请';
 function hasIncomingInvite(p,id){
  return p?.kind==='locked'&&p.paired===false&&!p.unlinkPairId&&Array.isArray(p.incoming)&&p.incoming.some(person=>person?.publicId===id);
 }
 function closeInviteConfirmation(){
  const pending=inviteConfirmation;
  if(!pending)return;
  inviteConfirmation=null;
  const dialog=pending.dialog;
  pending.dialog=null;
  if(dialog?.open&&dialog.querySelector('#siteConfirmTitle')?.textContent===acceptanceTitle&&
     dialog.querySelector('#siteConfirmAccept')?.textContent===acceptanceLabel)dialog.close('cancel');
 }
 function confirmIncomingInvite(trigger,id){
  if(inactive||busy||root.inert||needsRefresh||inviteConfirmation||!hasIncomingInvite(pair,id))return;
  const component=window.SpaceConfirm;
  if(typeof component?.open!=='function'){status.textContent='暂时无法打开确认窗口，请刷新后再试。';return;}
  if(document.getElementById('siteConfirmDialog')?.open)return;
  const pending={dialog:null,applying:false,publicId:id};
  const stillOpen=()=>!inactive&&inviteConfirmation===pending&&pending.dialog?.open===true;
  inviteConfirmation=pending;
  try{
   const completion=component.open({
    title:acceptanceTitle,copy:'接受后，你们将拥有共同的情侣空间。',accept:acceptanceLabel,variant:'standard',officialGlass:true,
    trigger,fallback:()=>!inactive?q('reload'):null,progress:'正在确认邀请…',
    run:async()=>{
     if(!stillOpen()||busy)throw Error('请稍后重新确认。');
     busy=true;
     try{
      if(checking&&!await checking)throw Error('请先确认登录状态。');
      if(!stillOpen()||root.inert||needsRefresh)throw Error('当前页面已变化，请刷新后再试。');
      // This lookup is performed only after the authenticated user confirms in the dialog.
      const latest=await api('pairing');
      if(!stillOpen()||root.inert||needsRefresh)throw Error('当前页面已变化，请刷新后再试。');
      if(!hasIncomingInvite(latest,id)){
       closeInviteConfirmation();paintPair(latest);
       if(!inactive)status.textContent='这条邀请已失效，请刷新配对状态。';
       throw Error('这条邀请已失效，请刷新配对状态。');
      }
      const result=await api('pairing','POST',{action:'accept',publicId:id,pairId:null});
      if(!stillOpen())return;
      pending.applying=true;
      try{
       clearBusiness();needsRefresh=false;window.CouplePairPage.acceptedPair(result);paintPair(result,true);
       notify();
      }catch{
       // The write was already confirmed. Recover the view rather than retrying acceptance.
       requireRefresh();
       if(!inactive)status.textContent='已收到确认结果，请刷新配对状态。';
      }
     }finally{busy=false;}
    }
   });
   const dialog=document.getElementById('siteConfirmDialog');
   if(dialog?.open&&dialog.querySelector('#siteConfirmTitle')?.textContent===acceptanceTitle&&
      dialog.querySelector('#siteConfirmAccept')?.textContent===acceptanceLabel){
    pending.dialog=dialog;
    dialog.addEventListener('close',()=>{
     pending.dialog=null;if(inviteConfirmation===pending)inviteConfirmation=null;
    },{once:true});
   }
   void Promise.resolve(completion).finally(()=>{
    pending.dialog=null;if(inviteConfirmation===pending)inviteConfirmation=null;
   });
  }catch{
   if(inviteConfirmation===pending)closeInviteConfirmation();
   if(!inactive)status.textContent='暂时无法打开确认窗口，请刷新后再试。';
  }
 }
 function paintPair(p,force=false){
  live();
  if(!p||!p.me||!['legacy','shared','locked'].includes(p.kind)||typeof p.paired!=='boolean')throw Error('无法确认配对状态。');
  if(inviteConfirmation&&!inviteConfirmation.applying&&!hasIncomingInvite(p,inviteConfirmation.publicId))closeInviteConfirmation();
  if(p.kind==='legacy'){window.CouplePairPage.stop();return;}
  const before=pair;pair=p;reflectHome();paintIdentity(p.me);
  if(!p.outgoing||p.paired)inviteFields?.success.show();
  if(force||!before||before.me.displayName!==p.me.displayName)q('displayName').value=p.me.displayName||'';
  if(force||!before||before.me.gender!==p.me.gender)q('gender').value=p.me.gender||'';
  q('gender').disabled=p.paired===true;q('gender').dispatchEvent(new Event('couple:select-refresh'));
  const myId=Number(p.me.publicId),validId=Number.isInteger(myId)&&myId>=100&&myId<=999;
  q('publicId').textContent=Number.isInteger(myId)&&myId>=100&&myId<=999?'我的 ID · '+myId:'尚未分配个人 ID，请先保存上面的个人资料。';
  const named=u=>(u?.displayName||'对方')+'（ID '+u.publicId+'）';
  const pending=p.outgoing,hasGender=['male','female'].includes(p.me.gender);
  q('pairState').textContent=p.paired?'已与'+named(p.partner)+'配对。'+(account.personalSpace?'':'共享功能尚未启用。'):pending?'已发出的邀请仍在等待。':hasGender?'双方接受邀请后，才能上传照片、写日记和创建纪念日。':'先在个人资料里设置性别，再邀请另一半。';
  if(p.paired&&p.kind==='shared'&&(account.personalSpace||account.legacyAccount)){
   const link=el('a','进入情侣主页');
   link.href='/?couple=1';
   q('pairState').replaceChildren('已与'+named(p.partner)+'配对。',link);
  }
  q('inviteForm').hidden=Boolean(pairedOrWaiting()||!hasGender||!validId||p.unlinkPairId);
  const container=q('invitations');
  const incoming=!p.paired&&!p.unlinkPairId&&Array.isArray(p.incoming)?p.incoming.filter(u=>Number.isInteger(u?.publicId)&&u.publicId>=100&&u.publicId<=999&&typeof u.displayName==='string'):[];
  const outgoing=!p.paired&&!p.unlinkPairId&&pending?pending:null;
  reflectInvites(incoming,outgoing);reflectSuggestion(p,incoming,outgoing);
  if(incoming.length)q('pairState').textContent='有 '+incoming.length+' 条待确认邀请。'+(outgoing?'你发出的邀请仍在等待。':'请在下方处理。');
  if(!p.paired&&p.unlinkPairId)q('pairState').textContent='原配对现已不可用，不会开放内容。你可以先解除，再邀请另一半。';
  // Background checks must not replace an unchanged invitation while its button has focus.
  const nextKey=JSON.stringify([p.paired,p.pairId,p.unlinkPairId,outgoing&&[outgoing.publicId,outgoing.displayName],incoming.map(u=>[u.publicId,u.displayName])]);
  if(nextKey===invitationKey)return;
  container.replaceChildren();
  const control=(where,label,action,id,confirmText)=>{
   const btn=officialButton(el('button',label),action==='accept'?'primary':action==='unlink'?'danger':'secondary');btn.type='button';
   if(action==='accept'){
    btn.setAttribute('aria-haspopup','dialog');
    btn.addEventListener('click',()=>confirmIncomingInvite(btn,id),{signal:life.signal});
    where.append(btn);return;
   }
   btn.onclick=()=>work(async()=>{
    if(confirmText&&!window.confirm(confirmText))return;
    const payload={action,pairId:action==='unlink'?(p.unlinkPairId||p.pairId):null};if(id!==undefined)payload.publicId=id;
    const result=await api('pairing','POST',payload);
    clearBusiness();needsRefresh=false;window.CouplePairPage.acceptedPair(result);paintPair(result,true);
    notify();
   });where.append(btn);
  };
  if(p.paired||p.unlinkPairId)control(container,'解除配对','unlink',undefined,'解除后双方将无法继续访问这段关系的共享空间。确定解除？');
  else{
   if(incoming.length){
    const todo=el('div'),heading=el('div'),mark=el('span','!'),summary=el('div');
    const title=el('h3','配对邀请待确认'),help=el('p','请选择接受或婉拒。未经你确认，不会配对。');
    const count=el('span',incoming.length+' 条');
    todo.className='personal-invite-todo';todo.setAttribute('role','region');
    title.id='personal-invite-todo-title';todo.setAttribute('aria-labelledby',title.id);
    heading.className='personal-invite-todo__heading';
    mark.className='personal-invite-todo__mark';mark.setAttribute('aria-hidden','true');
    summary.className='personal-invite-todo__summary';
    count.className='personal-invite-todo__count';count.setAttribute('aria-label',incoming.length+' 条待确认邀请');
    summary.append(title,help);heading.append(mark,summary,count);todo.append(heading);
    for(const person of incoming){
     const line=el('div'),copy=el('p',named(person)+' 邀请你成为另一半。'),actions=el('div');
     line.className='personal-invite';
     copy.className='personal-invite__message';copy.id='personal-invite-'+person.publicId;
     actions.className='personal-invite__actions';actions.setAttribute('role','group');actions.setAttribute('aria-labelledby',copy.id);
     control(actions,'接受邀请','accept',person.publicId);
     control(actions,'婉拒','decline',person.publicId);
     line.append(copy,actions);todo.append(line);
    }
    container.append(todo);
   }
   if(outgoing){
    const waiting=el('div'),waitingCopy=el('p','已邀请'+named(outgoing)+'，等待对方确认。');
    waiting.className='personal-invite-waiting';waiting.append(waitingCopy);
    control(waiting,'撤回邀请','cancel',undefined);container.append(waiting);
   }
  }
  invitationKey=nextKey;
  function pairedOrWaiting(){return p.paired||pending;}
 }
 async function reloadPair(){
  clearBusiness();needsRefresh=true;
  const current=await api('pairing');needsRefresh=false;paintPair(current,true);
  reflectHome();
 }
 async function verifyPair(){
  const version=epoch,p=await api('pairing');
  if(epoch!==version||busy)return;
  if(!pair||p.pairId!==pair.pairId||p.kind!==pair.kind){requireRefresh();return;}
  paintPair(p);
  if(!view||p.kind!=='shared')return;
  const scope=activePair(),updates=await api('overview','GET',undefined,scope);checkEpoch(version);
  if(updates.pairId!==scope){requireRefresh();return;}
  if(busy)return;
  paintPeerRows(updates.partnerDiaries||[],scope,version);
  if(peerDay){
   const selected=peerDay;q('partnerNote').textContent='';
   try{
    const d=await api('partner-diary/'+encodeURIComponent(selected),'GET',undefined,activePair());
    if(peerDay===selected&&epoch===version)q('partnerNote').textContent=d.item?.note||'';
   }catch{if(epoch===version&&peerDay===selected)peerDay='';}
  }
 }
 async function refresh(){
  const id=activePair(),version=epoch;
  const next=await api('overview','GET',undefined,id);checkEpoch(version);
  if(next.pairId!==id){requireRefresh();throw changed();}
  view=next;presentModule();peerDay='';q('partnerNote').textContent='';
  clearPhoto();
  entries(q('photos'),view.photos,row=>row.title+' · '+row.day,async row=>{
   checkEpoch(version);
   const r=await guarded(base+'photo/'+encodeURIComponent(row.id),{headers:{'X-Pair-Id':id}});
   checkEpoch(version);
   if(!r.ok){if([403,409].includes(r.status))requireRefresh();throw Error('这张照片暂不可用。');}
   const image=await r.blob();checkEpoch(version);
   clearPhoto();previewUrl=URL.createObjectURL(image);
   const img=el('img');img.alt='你们的相册照片';img.src=previewUrl;
   q('photoPreview').replaceChildren(img);
  });
  entries(q('diaries'),view.diaries,row=>row.day,async row=>{
   checkEpoch(version);
   const d=await api('diary/'+encodeURIComponent(row.id),'GET',undefined,id);
   showDiary(d.item,d.today);
  });
  paintPeerRows(view.partnerDiaries||[],id,version);
  entries(q('anniversaries'),view.anniversaries,row=>row.title+' · '+row.day,async row=>{
   checkEpoch(version);
   const d=await api('anniversary/'+encodeURIComponent(row.id),'GET',undefined,id);
   anniversary=d.item;q('annivTitle').value=d.item.title;q('annivDate').value=d.item.day;q('annivNote').value=d.item.note;
  });
 }
 function paintPeerRows(rows,id,version){
  if(peerDay&&!rows.some(r=>r.day===peerDay)){peerDay='';q('partnerNote').textContent='';}
  const key=JSON.stringify(rows.map(r=>[r.day,r.version]));
  if(peerRowsKey===key)return;peerRowsKey=key;
  entries(q('partnerDiaries'),rows,row=>row.day,async row=>{
   checkEpoch(version);peerDay='';q('partnerNote').textContent='';
   const d=await api('partner-diary/'+encodeURIComponent(row.day),'GET',undefined,id);
   peerDay=row.day;q('partnerNote').textContent=d.item?.note||'';
  });
 }
 function showDiary(item,today){
  diary=item;q('diaryDate').textContent=item.day;q('diaryText').value=item.note;
  q('diaryText').readOnly=item.day!==today;q('saveDiary').disabled=item.day!==today;
  q('shareDiary').disabled=!item.version;shareDiaryLabel.textContent=item.shared?'撤回这篇日记的分享':'分享这篇日记';
 }
 async function editToday(){
  if(!view)return;
  const today=view.today;
  const item=view.diaries.some(row=>row.id===today)?(await api('diary/'+today,'GET',undefined,activePair())).item:{day:today,note:'',version:null,shared:false};
  showDiary(item,today);
 }
 function newAnniversary(){
  anniversary={id:null,version:null};q('annivTitle').value='';q('annivDate').value='';q('annivNote').value='';
 }
 q('reload').addEventListener('click',()=>work(reloadPair));
 function ownAvatarPath(profile){
  if(account.ownAvatar?.read!==true||!account.id||profile?.id!==account.id||typeof profile.avatarUrl!=='string')return '';
  try{
   const u=new URL(profile.avatarUrl,location.href);
   if(u.origin===location.origin&&!u.username&&!u.password&&!u.hash&&u.pathname==='/api/profile/avatar/'+encodeURIComponent(account.id))return u.pathname+u.search;
  }catch{}
  return '';
 }
 function paintOwnAvatar(profile){
  if(!avatarKit)return;
  avatarPath=ownAvatarPath(profile);
  const {image,placeholder,editorImage}=avatarKit;
  for(const img of [image,editorImage]){
   img.hidden=!avatarPath;
   if(avatarPath){if(img.getAttribute('src')!==avatarPath)img.src=avatarPath;}
   else img.removeAttribute('src');
  }
  placeholder.toggleAttribute('hidden',Boolean(avatarPath));
  updateAvatarEditor();
 }
 function avatarMessage(text='',error=false){
  if(!avatarKit||inactive)return;
  avatarKit.feedback.textContent=text;
  avatarKit.feedback.dataset.error=String(error);
 }
 function updateAvatarEditor(){
  if(!avatarKit||inactive)return;
  const {file,choose,save,discard,remove,draftImage,editorImage,editorPlaceholder,canWrite}=avatarKit;
  const ready=avatarDraft?.ready===true;
  file.disabled=choose.disabled=!canWrite||avatarSending;
  save.hidden=discard.hidden=!avatarDraft;save.disabled=!ready||avatarSending;
  discard.disabled=avatarSending;
  remove.hidden=!canWrite||!avatarPath||Boolean(avatarDraft);remove.disabled=avatarSending;
  draftImage.hidden=!ready;
  editorPlaceholder.toggleAttribute('hidden',ready||!editorImage.hidden);
  editorImage.toggleAttribute('data-under-preview',ready);
 }
 function discardAvatarDraft({keepInput=false,clearNote=true}={}){
  if(avatarReader){const reader=avatarReader;avatarReader=null;try{if(reader.readyState===1)reader.abort();}catch{}}
  const old=avatarDraft;avatarDraft=null;
  if(avatarKit){
   avatarKit.draftImage.removeAttribute('src');
   if(!keepInput)avatarKit.file.value='';
   if(clearNote)avatarMessage();
  }
  if(old)URL.revokeObjectURL(old.url);
  updateAvatarEditor();
 }
 function resetAvatarSession(){
  ++avatarEpoch;
  discardAvatarDraft();
 }
 function mountAvatarEditor(details,image,placeholder,icon){
  const section=q('ownAvatar'),form=q('avatarForm'),file=q('avatarFile'),save=form.querySelector('button'),remove=q('removeAvatar');
  const canWrite=account.ownAvatar?.write===true&&account.ownAvatar?.read===true;
  const title=el('h3','头像'),help=el('p',canWrite?'支持 JPG、PNG、WebP 或 GIF，最大 6 MiB。':'当前登录入口暂不支持上传头像。');
  const frame=el('div'),editorImage=el('img'),draftImage=el('img'),feedback=el('p'),editorPlaceholder=icon('site-user');
  const choose=el('button','选择图片'),discard=el('button','取消预览'),actions=el('div');
  section.classList.add('personal-avatar-editor');title.className='personal-avatar-editor__title';
  help.className='personal-avatar-editor__help';feedback.className='personal-avatar-editor__status';
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  frame.className='personal-avatar-editor__frame';editorImage.alt='当前头像';draftImage.alt='待保存的新头像';
  frame.append(editorPlaceholder,editorImage,draftImage);
  editorImage.hidden=draftImage.hidden=true;editorImage.decoding=draftImage.decoding='async';
  actions.className='personal-avatar-editor__actions';
  choose.type=discard.type='button';save.type='submit';
  officialButton(choose);officialButton(save,'primary');officialButton(discard);officialButton(remove,'danger');
  save.hidden=discard.hidden=remove.hidden=true;
  const oldLabel=file.closest('label');
  file.hidden=true;file.required=false;file.setAttribute('aria-label','选择头像图片');actions.append(choose,save,discard,remove);
  form.prepend(file,actions);oldLabel?.remove();
  section.prepend(title,frame,help);section.append(feedback);section.hidden=false;form.hidden=!canWrite;
  if(account.ownAvatar?.read!==true)frame.hidden=true;
  avatarKit={details,image,placeholder,section,frame,form,file,choose,save,discard,remove,draftImage,editorImage,editorPlaceholder,feedback,canWrite};
  const events={signal:life.signal};
  editorImage.addEventListener('error',()=>{editorImage.hidden=true;updateAvatarEditor();},events);
  details.addEventListener('toggle',()=>{if(!details.open)discardAvatarDraft();},events);
  choose.addEventListener('click',()=>{
   if(!details.open||inactive||root.inert||!canWrite||avatarSending)return;
   file.value='';file.click();
  },events);
  discard.addEventListener('click',()=>{
   if(avatarSending)return;
   discardAvatarDraft();choose.focus({preventScroll:true});
  },events);
  file.addEventListener('change',()=>{
   const picked=file.files?.[0];
   // Returning from the native picker can start a foreground session check.
   // Previewing a selected file stays local; the authenticated save still waits.
   if(!picked||inactive||!details.open||!canWrite||avatarSending)return;
   void prepareAvatar(picked);
  },events);
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(!details.open||!canWrite||!avatarDraft?.ready||avatarSending)return;
   void work(async()=>{
    const pending=avatarDraft,version=avatarEpoch;
    avatarSending=true;updateAvatarEditor();avatarMessage('正在保存头像…');
    try{
     const data=await readAvatarFile(pending.file);
     if(inactive||!details.open||avatarDraft!==pending||version!==avatarEpoch)return;
     const r=await guarded('/api/profile/avatar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data})});
     const stored=await r.json().catch(()=>null);live();
     if(version!==avatarEpoch)return;
     if(!r.ok)throw Error(stored?.error||'未能保存头像。');
     if(!ownAvatarPath(stored))throw Error('未能确认新的头像，请刷新后再查看。');
     paintOwnAvatar(stored);discardAvatarDraft();avatarMessage('头像已保存。');
    }catch(e){
     if(!inactive&&details.open&&version===avatarEpoch&&avatarDraft===pending)avatarMessage(e?.message||'未能保存头像。',true);
    }finally{avatarSending=false;updateAvatarEditor();}
   });
  },events);
  remove.addEventListener('click',()=>{
   if(!details.open||!canWrite||!avatarPath||avatarSending)return;
   void work(async()=>{
    const version=avatarEpoch;
    if(!window.confirm('确定移除自己的头像？'))return;
    avatarSending=true;updateAvatarEditor();avatarMessage('正在移除头像…');
    try{
     const r=await guarded('/api/profile/avatar',{method:'DELETE'}),stored=await r.json().catch(()=>null);
     live();if(version!==avatarEpoch)return;
     if(!r.ok)throw Error(stored?.error||'未能移除头像。');
     if(stored?.id!==account.id||stored.avatarUrl!==null)throw Error('未能确认头像已移除，请刷新后再查看。');
     paintOwnAvatar(stored);avatarMessage('头像已移除。');
    }catch(e){if(!inactive&&details.open&&version===avatarEpoch)avatarMessage(e?.message||'未能移除头像。',true);}
    finally{avatarSending=false;updateAvatarEditor();}
   });
  },events);
  updateAvatarEditor();
 }
 async function prepareAvatar(picked){
  discardAvatarDraft({keepInput:true});
  if(!Number.isSafeInteger(picked.size)||picked.size<1||picked.size>6*1024*1024||!avatarMimes.has(picked.type)){
   avatarKit.file.value='';avatarMessage('请选择不超过 6 MiB 的 JPG、PNG、WebP 或 GIF 图片。',true);return;
  }
  let pending;
  try{
   const {draftImage,details}=avatarKit;
   pending={file:picked,url:URL.createObjectURL(picked),ready:false};avatarDraft=pending;
   updateAvatarEditor();avatarMessage('正在读取预览…');draftImage.src=pending.url;
   if(typeof draftImage.decode==='function')await draftImage.decode();
   else await new Promise((resolve,reject)=>{
    draftImage.onload=resolve;draftImage.onerror=reject;
    if(draftImage.complete)(draftImage.naturalWidth?resolve:reject)();
   });
   if(inactive||avatarDraft!==pending||!details.open)return;
   if(!draftImage.naturalWidth||!draftImage.naturalHeight)throw Error('无法预览这张图片。');
   pending.ready=true;updateAvatarEditor();avatarMessage('仅为预览，点击“保存头像”才会更换。');
  }catch{
   if(inactive||pending&&avatarDraft!==pending)return;
   discardAvatarDraft();avatarMessage('无法预览这张图片，请重新选择。',true);
  }
 }
 function readAvatarFile(file){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();avatarReader=reader;
   const finish=()=>{if(avatarReader===reader)avatarReader=null;};
   reader.onload=()=>{finish();typeof reader.result==='string'?resolve(reader.result):reject(Error('无法读取图片。'));};
   reader.onerror=reader.onabort=()=>{finish();reject(Error('无法读取图片。'));};
   try{reader.readAsDataURL(file);}catch(error){finish();reject(error);}
  });
 }
 q('profileForm').addEventListener('submit',event=>{
  event.preventDefault();
  if(!profileFields||inactive||root.inert||busy)return;
  const name=q('displayName'),gender=q('gender'),rawName=name.value,rawGender=gender.value;
  const displayName=rawName.trim(),selectedGender=rawGender||null;
  profileFields.result.show();
  if(!displayName||displayName.length>32||/[<>\p{Cc}\p{Cf}]/u.test(displayName)){
   profileFields.name.show(!displayName?'请填写昵称。':'请填写 1–32 个字符的昵称，不含尖括号或不可见控制字符。','error',true);
   focusInvalid(name);return;
  }
  if(![null,'male','female'].includes(selectedGender)){
   profileFields.gender.show('请从选项中选择性别。','error',true);focusInvalid(gender);return;
  }
  profileFields.name.show();profileFields.gender.show();
  void work(async()=>{
   profileFields.result.show('正在保存…','pending');
   const updated=await api('profile','POST',{displayName,gender:selectedGender});
   const nextName=name.value,nextGender=gender.value;
   if(pair&&(pair.kind!==updated.kind||pair.pairId!==updated.pairId))clearBusiness();
   paintPair(updated,true);
   if(nextName!==rawName)name.value=nextName;
   if(nextGender!==rawGender&&!gender.disabled)gender.value=nextGender;
   profileFields.result.show(nextName===rawName&&nextGender===rawGender?'资料已保存。':'上次提交的资料已保存；刚编辑的内容还未保存。','success');
  },error=>{
   if(name.value!==rawName||gender.value!==rawGender)return;
   profileFields.result.show(error?.status===400?'请核对昵称与自主选择的性别，再试一次。':'暂时无法保存资料，请刷新后再试。','error');
  });
 });
 q('inviteForm').addEventListener('submit',event=>{
  event.preventDefault();
  if(!inviteFields||inactive||root.inert||busy)return;
  const form=q('inviteForm'),field=q('inviteId'),raw=field.value,id=raw.trim();
  const localError=(code,focus=false)=>{
   showInviteError(inviteIssueError(code),field,raw);
   if(focus)focusInvalid(field);
  };
  inviteFields.success.show();
  if(!pair||needsRefresh){inviteFields.field.show('请先刷新配对状态，再发送邀请。','error');return;}
  if(pair.paired||pair.unlinkPairId){localError('pair-already-linked');return;}
  if(pair.outgoing){localError('pair-own-pending');return;}
  if(!['male','female'].includes(pair.me.gender)){localError('pair-own-gender-required');return;}
  if(!Number.isInteger(Number(pair.me.publicId))||Number(pair.me.publicId)<100||Number(pair.me.publicId)>999){localError('pair-profile-required');return;}
  if(suggested&&Date.now()>=suggested.expiresAt){
   const expired=suggested.filled&&id===suggested.value;
   clearSuggestion();
   if(expired){inviteFields.field.show('邀请草稿已过期，请重新输入对方的三位 ID。','error',true);focusInvalid(field);return;}
  }
  if(!/^[1-9][0-9]{2}$/.test(id)){localError('pair-id-invalid',true);return;}
  if(Number(id)===Number(pair.me.publicId)){localError('pair-self',true);return;}
  if(navigator.onLine===false){showInviteError({transportIssue:'offline'},field,raw);return;}
  void work(async()=>{
   const submit=form.querySelector('button[type="submit"],button:not([type])');
   submit.setAttribute('aria-disabled','true');inviteFields.field.show('正在发送邀请…','pending');
   try{
    const result=await api('pairing','POST',{action:'invite',publicId:Number(id),pairId:null});
    if(field.value===raw)field.value='';
    inviteFields.field.show();
    paintPair(result,true);
    inviteFields.success.show('邀请已发送。','success');
   }finally{submit.removeAttribute('aria-disabled');}
  },error=>showInviteError(error,field,raw));
 });
 q('shareDiary').addEventListener('click',()=>work(async()=>{
  if(!diary?.version)return;
  const day=diary.day,scope=activePair();
  await api('diary-share','POST',{day,expected:diary.version,shared:!diary.shared},scope);
  const next=await api('diary/'+encodeURIComponent(day),'GET',undefined,scope);
  showDiary(next.item,next.today);
 }));
 q('upload').addEventListener('submit',e=>{e.preventDefault();work(async()=>{
  const input=q('photoFile'),file=input.files[0];
  if(!file||file.size>2*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('请选择不超过 2 MiB 的 JPG、PNG 或 WebP。');
  await api('photo','POST',file,activePair());input.value='';await refresh();
 });});
 q('today').addEventListener('click',()=>work(editToday));
 q('diaryForm').addEventListener('submit',e=>{e.preventDefault();work(async()=>{
  if(!diary||diary.day!==view?.today)return;
  await api('diary','POST',{day:diary.day,text:q('diaryText').value,expected:diary.version,shared:Boolean(diary.shared)},activePair());
  await refresh();await editToday();
 });});
 q('newAnniv').addEventListener('click',newAnniversary);
 q('annivForm').addEventListener('submit',e=>{e.preventDefault();work(async()=>{
  const row=anniversary||{id:null,version:null};
  await api('anniversary','POST',{id:row.id,title:q('annivTitle').value,date:q('annivDate').value,note:q('annivNote').value,expected:row.version},activePair());
  await refresh();newAnniversary();
 });});
 q('passwordForm').addEventListener('submit',e=>{e.preventDefault();work(async()=>{
  const current=q('currentPassword'),next=q('newPassword'),data={currentPassword:current.value,newPassword:next.value};
  current.value='';next.value='';
  const r=await guarded('/api/personal-account/password',{method:'POST',
   headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const v=await r.json();live();if(!r.ok)throw Error(v.error||'没有确认密码修改。');
  notify();invalidate();location.replace('/');
 });});
 void startIfReady();
}

