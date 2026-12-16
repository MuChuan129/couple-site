'use strict';
const Together = (() => {
  const titles = {pair:'两人配对', period:'姨妈助手', place:'点亮旅行地', sign:'我们的星座运势', presence:'在线记录'};
  const signs = '白羊 金牛 双子 巨蟹 狮子 处女 天秤 天蝎 射手 摩羯 水瓶 双鱼'.split(' ').map(s => s+'座');
  const dialog = document.querySelector('#dailyDialog');
  const body = dialog.querySelector('#dailyBody');
  let data, tool, started = false, busy = false, revision = 0, editing = '', lastPulse = 0;
  const localDay = () => {
    const d = new Date();
    return new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  };
  const days = (a,b) => Math.round((Date.parse(a)-Date.parse(b))/86400000);
  const name = u => `${esc(u.name)}（${esc(u.username)}）`;
  const button = (action,text,value='',kind='link') =>
    `<button type="button" class="${kind}" data-action="${action}" data-value="${esc(value)}">${text}</button>`;
  const primary = 'space-button primary', quiet = 'space-button quiet';
  const submit = text => `<button type="submit" class="${primary}">${text}</button>`;
  const pairLink = () => button('pair',data.pair ? '管理配对' : '去配对','',quiet);
  function pairing() {
    const {me,partner,incoming,outgoing} = data;
    const identity = `<p>我的账号 · ${name(me)}</p>`;
    if (partner) return identity + `<div class="well"><h3>${partner.active?'已配对':'对方账号已停用'} · ${name(partner)}</h3>
      <p>配对后彼此可见各自的星座和配对期间新增的旅行地。经期和在线记录需要单独开启。</p></div>
      ${button('unlink','解除配对','','link danger')}`;
    return identity + `<p>输入另一半在本站的登录账号，等对方接受邀请。配对后共享星座和此后点亮的旅行地。经期和在线记录默认关闭。</p>` +
      incoming.map(u => `<div class="well"><h3>${name(u)} 邀请你配对</h3><div class="inline">
        ${button('accept','接受邀请',u.username,primary)}${button('decline','婉拒',u.username)}</div></div>`).join('') +
      (outgoing ? `<div class="well">等待 ${name(outgoing)} 确认${button('cancel','撤回邀请')}</div>` :
        `<form class="space-event-form" data-action="invite"><label>对方账号<input name="username" maxlength="32" required autocomplete="off"></label>${submit('发送配对邀请')}</form>`) +
        button('refresh','刷新邀请');
  }

  function logRows(records,readonly=false) {
    if (!records.length) return '<p>还没有经期记录。</p>';
    return records.map(row => `<div class="line"><b>${row.start} 至 ${row.end || '今天'}</b>
      · ${days(row.end||localDay(),row.start)+1} 天${row.end?'':'（进行中）'}
      <small>${esc(row.note)}</small>${readonly?'':button('edit',row.end?'编辑':'编辑 / 记录结束',row.id)+' '+button('removePeriod','删除',row.id,'link danger')}</div>`).join('');
  }
  function period() {
    const {periods,shared,sharing,partner} = data;
    const latest = periods[0], entry = periods.find(row => row.id===editing);
    const today = localDay();
    const cycle = periods.length>1 ? `上次周期 ${days(latest.start,periods[1].start)} 天` : '记录两次开始日期后显示周期间隔';
    const status = latest ? (latest.end ? `上次经期共 ${days(latest.end,latest.start)+1} 天` : `本次经期第 ${days(today,latest.start)+1} 天`) : '从第一条记录开始';
    return `<div class="well rose"><h3>${status}</h3><p>${cycle} · 仅作记录</p>
      ${latest && !latest.end && !entry ? button('finish','今天结束',latest.id,quiet):''}</div>
      <form class="space-event-form" data-action="period">
        <h3>${entry?'编辑经期':'记录经期'}</h3>
        <input type="hidden" name="id" value="${entry?.id||''}">
        <div class="two"><label>开始日期<input type="date" name="start" required max="${today}" value="${entry?.start||today}"></label>
        <label>结束日期（可留空）<input type="date" name="end" max="${today}" value="${entry?.end||''}"></label></div>
        <label>备注（选填）<input name="note" maxlength="200" value="${esc(entry?.note||'')}" placeholder="记下今天的感受"></label>
        <small>${sharing ? '所有日期和备注已分享给 '+name(partner) : '仅自己可见'}</small>
        ${submit(entry?'保存修改':'保存记录')}${entry?button('edit','取消编辑'):''}
      </form>
      <div class="inline">${partner && (partner.active || sharing) ? button('share',sharing?'撤回全部分享':'分享给 '+name(partner),sharing?'off':'on',quiet) : '<p>配对后可主动分享。</p>'}${pairLink()}</div>
      ${shared?`<div class="well"><h3>${esc(partner.name)} 分享的经期 · 只读</h3>${logRows(shared,true)}</div>`:''}
      <div><h3>我的记录</h3>${logRows(periods)}</div>`;
  }

  function route(places) {
    if (!places.length) return '<div class="well"><h3>第一站，想记住哪里？</h3><p>输入城市、景点或小镇的名字，点亮第一站。</p></div>';
    const stops = [...new Set(places.map(p=>p.city))];
    const w = Math.max(300,stops.length*108+36);
    const points = stops.map((city,i) => ({city,x:w/2+((stops.length-1)/2-i)*108,y:70+[0,30,-12,18][i%4]}));
    const line = points.map(({x,y},i) => i ? `C${x+56} ${points[i-1].y},${x+52} ${y},${x} ${y}` : `M${x} ${y}`).join(' ');
    return `<div class="trail" tabindex="0" aria-label="旅行路线，按最近到访时间排列，可横向滚动">
      <svg viewBox="0 0 ${w} 158" width="${w}" aria-hidden="true">
        <path fill="none" stroke="#a3c7c4" stroke-dasharray="4 5" d="${line}"/>
        ${points.map(({city,x,y},i) => `<g transform="translate(${x} ${y})"><circle r="15" fill="#ffd48333"/><circle r="7" fill="#ffda82" stroke="#fff3cf" stroke-width="2"/>
        <text y="${i%2 ? 33 : -24}" text-anchor="middle" fill="white" font-size="14">${esc([...city].slice(0,6).join(''))}${[...city].length>6?'…':''}</text></g>`).join('')}
      </svg></div>`;
  }
  function place() {
    const {places,partner} = data;
    const today = localDay();
    return `<h3>已点亮 ${new Set(places.map(p=>p.city)).size} 个地方 · ${places.length} 次出行</h3>
      ${route(places)}
      <form class="space-event-form" data-action="place">
        <div class="two"><label>旅行地<input name="city" placeholder="例如，大理" maxlength="40" required></label>
        <label>到访日期<input name="visited" type="date" value="${today}" max="${today}" required></label></div>
        <label>旅行手记（选填）<input name="note" maxlength="200" placeholder="记住那天的风景"></label>
        <small>${partner?.active?'这次足迹将与 '+name(partner)+' 共享。':'这次足迹仅自己可见，配对后新增的足迹将与另一半共享。'}</small>
        ${submit('点亮这一站')}
      </form>
      <div class="inline"><h3>旅行时间线</h3>${pairLink()}</div>
      <div>${places.map(p=>`<div class="line"><div class="inline"><b>${esc(p.city)}</b>${p.mine?button('removePlace','删除',p.id,'link danger'):''}</div>
        <small>${p.visited} · ${!p.mine?esc(partner.name):p.shared?'两人共享':'仅自己可见'}</small><p>${esc(p.note)}</p></div>`).join('')}</div>`;
  }
  const moods = ['慢慢靠近','好奇心','放松一点','小小惊喜','默契时刻','温柔倾听','分享欲','轻盈出发','心意相通','坦率一点','踏实陪伴','灵感闪现'];
  const readings = [
    '今天适合把想念说得具体一点，比如想和对方一起吃哪顿饭。','一件小事会勾起你的好奇心，记得讲给对方听。',
    '留一点安静的空白，两个人各做各的事也很舒服。','你会更容易注意到细节，试试夸一件对方没提过的小事。',
    '今天适合翻翻旧相册，也许你们记住了同一天里不同的瞬间。','遇到分歧时多问一句，你会更容易听懂对方的心意。',
    '今天的分享欲很旺，发一段刚听到的旋律吧。','换一条熟悉的路线，给日常留一点新鲜感。',
    '今天容易被熟悉的味道打动，聊聊小时候最爱的零食。','直说自己的期待，今天的沟通会轻松很多。',
    '今天适合完成一件约定很久的小事。','把突然冒出的点子记下来，也许就是下次约会的主题。'
  ];
  const ideas = ['交换一张今天拍的天空。','一起挑一首今晚的歌。','各说一个最想去的地方。','留十分钟只聊今天开心的事。','一起为下一顿饭列菜单。','各写一句给未来的彼此。','找一张合照，聊聊镜头外的故事。','约好今晚同时看一眼月亮。','轮流描述理想中的周末。'];
  function stars() {
    const {sign,otherSign,partner} = data;
    const today = localDay(), n = Date.parse(today)/86400000;
    const reading = (who,s) => {
      const i = (n+s*5)%12;
      return `<div class="stars">${today} · ${who}
        <svg viewBox="0 0 160 90" aria-hidden="true">
          <path stroke="currentColor" fill="none" d="M14 40 54 18 88 51 125 20 145 60"/>
          ${[[14,40],[54,18],[88,51],[125,20],[145,60]].map(([x,y])=>`<circle cx="${x}" cy="${y}" fill="currentColor" r="3"/>`).join('')}
        </svg><h3>${signs[s]} · ${moods[i]}</h3><p>${readings[i]}</p></div>`;
    };
    return `<p>每天一则星语 · 本地生成，仅供娱乐</p>
      ${sign!==null?reading('我',sign):''}
      ${otherSign!==null?reading(esc(partner.name),otherSign):''}
      ${sign!==null && otherSign!==null ? `<div class="well"><h3>今日双人运势 · ${moods[(n+sign+otherSign)%12]}</h3><p>${ideas[(n+sign+otherSign)%ideas.length]}</p></div>` : '<p>两人配对并分别选好星座，就能看到双人运势。</p>'}
      <form class="space-event-form" data-action="sign"><label>我的星座（配对后对方可见）
        <select name="sign" required><option value="">请选择星座</option>${signs.map((s,i)=>`<option value="${i}" ${i===sign?'selected':''}>${s}</option>`).join('')}</select></label>
        ${submit('保存星座')}</form>${pairLink()}`;
  }
  const time = ms => new Date(ms).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  function presence() {
    const {partner,enabled,otherEnabled,presence} = data;
    return `<p>两人都开启后，仅在本站页面可见时记录上线与最后活跃时间。超过 65 秒未更新视为离线。显示近 7 天每人最近 50 条，任一方关闭即清除双方记录。</p>
      <div class="well">${partner ? `<h3>${name(partner)} · ${otherEnabled?'已开启':'未开启'}</h3>
      <div class="inline">我 · ${enabled?'已开启':'未开启'}${button('presence',enabled?'关闭并清空':'开启在线记录',enabled?'off':'on',quiet)}</div>`:'<p>先邀请另一半配对，再一起开启。</p>'}${pairLink()}</div>
      <div id="history">${presence ? visits() : ''}</div>`;
  }
  function visits() {
    return data.presence.map(({online,rows},i)=>`<div class="line"><h3>${i?esc(data.partner.name):'我'} · <span class="${online?'live':''}">${online?'在线':'离线'}</span></h3>
      ${rows.length?'<small>上线 → 最后活跃</small>':'<p>暂无上线记录</p>'}
      ${rows.map(r=>`<p>${time(r.started)} → ${time(r.seen)}</p>`).join('')}</div>`).join('');
  }
  function summary() {
    $('#pairLink').textContent = data.pair?'管理配对':data.incoming.length?'收到配对邀请':data.outgoing?'等待配对':'两人配对';
    $('#placeHint').textContent = data.cityCount?'已点亮 '+data.cityCount+' 个地方':'点亮第一站';
    $('#signHint').textContent = data.sign===null?'选择你的星座':signs[data.sign]+' · 今日星语';
    $('#presenceHint').textContent = data.mutual ? (data.partnerOnline?'对方在线':'对方离线') : data.enabled?'等待对方开启':'尚未开启';
    $('#periodHint').textContent = data.sharing?'已与另一半分享':'仅自己可见';
  }
  function message(text,error=false) {
    $('#dailyMessage').classList.toggle('error',error);
    $('#dailyMessage').textContent=text;
    if (text) dialog.scrollTop=0;
  }
  function draw() {
    $('#dailyTitle').textContent=titles[tool];
    body.innerHTML=({pair:pairing,period,place,sign:stars,presence})[tool]();
    const trail = body.querySelector('.trail');
    if (trail) trail.scrollLeft=trail.scrollWidth;
    Motion.reveal(body);
  }
  function open(key) {
    editing=''; tool=key; message('');
    $('#dailyTitle').textContent=titles[key];
    if(data && !['period','place','sign','presence'].includes(key)) draw();
    else body.innerHTML='<div class="loading">正在读取…</div>';
    if (!dialog.open) Motion.open(dialog);
    $('#dailyTitle').focus({preventScroll:true});
    dialog.scrollTop=0;
    sync();
  }
  function update(next,force=false) {
    const before = data;
    data=next;
    summary();
    if (!dialog.open) return;
    const changed = !before || before.pair!==next.pair || before.partner?.active!==next.partner?.active;
    if (changed || force || body.querySelector('.loading,[data-action=refresh]:only-child') || (tool==='presence' && (next.mutual!==before.mutual || next.enabled!==before.enabled || next.otherEnabled!==before.otherEnabled)) ||
        (tool==='pair' && JSON.stringify([before.incoming,before.outgoing])!==JSON.stringify([next.incoming,next.outgoing])) ||
        (tool==='sign' && next.otherSign!==before.otherSign) ||
        (tool==='period' && (JSON.stringify(before.shared)!==JSON.stringify(next.shared) || before.sharing!==next.sharing)) ||
        (tool==='place' && JSON.stringify(before.places)!==JSON.stringify(next.places))) {
      const form = body.querySelector('form');
      const draft = !force && !changed && form ? new FormData(form) : null;
      if (changed) editing='';
      draw();
      if (draft) for(const [field,value] of draft) {
        const input = body.querySelector('form')?.elements.namedItem(field);
        if(input) input.value=value;
      }
    } else if(tool==='presence' && next.mutual) $('#history').innerHTML=visits();
  }
  const endpoint = () => '/api/together?view='+(tool||'');
  const send = fields => api(endpoint(),{method:'POST',body:JSON.stringify({pair:data.pair,...fields})});
  async function sync() {
    if (busy || document.hidden || !started) return;
    const seq=++revision;
    const pulse=data?.mutual && Date.now()-lastPulse>=18000;
    try {
      const next=await (pulse ? send({action:'pulse'}) : api(endpoint()));
      if(seq!==revision) return;
      if(pulse) lastPulse=Date.now();
      if (data && data.me.username!==next.me.username) return location.reload();
      update(next);
      if (next.mutual && !lastPulse) sync();
    } catch(error) {
      if (seq!==revision) return;
      if (error.status===401) return location.reload();
      $('#presenceHint').textContent='连接中断';
      if (dialog.open) {
        if (!data || body.querySelector('.loading')) body.innerHTML=button('refresh','重新加载','',quiet);
        if (tool==='presence' && $('#history')) $('#history').textContent='暂时无法获取在线状态';
        message(error.message||'读取失败，请重试',true);
      }
    }
  }
  const confirms = {
    unlink:'解除配对会撤销分享并清空在线记录，旅行足迹将各自保留。确认解除？',
    removePeriod:'删除这条经期记录？',removePlace:'删除这次旅行足迹？'
  };
  async function act(trigger,fields) {
    if (busy) return;
    const action=fields.action;
    let prompt=confirms[action];
    if (action==='share' && fields.on) prompt='将全部历史及今后的经期日期和备注只读分享给 '+data.partner.name+'（'+data.partner.username+'）？可随时撤回。';
    if (action==='presence' && !fields.on) prompt='关闭并清除两个人的在线记录？';
    if (prompt && !confirm(prompt)) return;
    const current = tool;
    busy=true; revision++; message('');
    trigger.disabled=true; trigger.setAttribute('aria-busy','true');
    try {
      const next=await send(fields);
      editing='';
      if (action==='presence'||action==='unlink') lastPulse=0;
      if (tool===current) update(next,true);
      else {data=next;summary()}
      if (dialog.open && current===tool) {
        message(({invite:'邀请已发送',accept:'已完成配对',place:'已点亮旅行地',period:'经期记录已保存',sign:'今日星语已更新',share:fields.on?'已分享':'已撤回分享',removePeriod:'记录已删除',removePlace:'足迹已删除'})[action]||'设置已更新');
        dialog.scrollTop=0; $('#dailyTitle').focus({preventScroll:true});
      }
    } catch(error) {
      if(error.status===401) return location.reload();
      message(error.message,true);
    } finally {
      trigger.disabled=false; trigger.removeAttribute('aria-busy'); busy=false;
      if (current!==tool || (data.mutual && !lastPulse)) sync();
    }
  }
  document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>open(b.dataset.tool));
  body.addEventListener('submit',e=>{
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.target));
    if ('sign' in fields) fields.sign=Number(fields.sign);
    act(e.submitter||e.target.querySelector('[type=submit]'),{...fields,action:e.target.dataset.action});
  });
  body.addEventListener('click',e=>{
    const btn=e.target.closest('button[data-action]');
    if(!btn || busy) return;
    const {action,value}=btn.dataset;
    if(action==='pair') return open('pair');
    if(action==='refresh') { message(''); return sync() }
    if(action==='edit') { editing=value; message(''); draw(); body.querySelector('[name=start]').focus(); return }
    if(action==='finish') return act(btn,{...data.periods.find(p=>p.id===value),action:'period',end:localDay()});
    act(btn,{action,id:value,username:value,on:value==='on'});
  });
  dialog.addEventListener('close',()=>{
    body.replaceChildren();tool='';editing='';revision++;
    if(data) {data.periods=[];data.shared=null;data.places=[];data.presence=null}
  });
  return {start() {
    if(started) return;
    started=true;
    sync();
    setInterval(sync,20000);
    document.addEventListener('visibilitychange',sync);
    window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  }};
})();
