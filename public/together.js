'use strict';
const Together = (() => {
  const titles = {pair:'邀请另一半', period:'姨妈助手', presence:'近 3 天 · 站内活动'};
  const dialog = document.querySelector('#dailyDialog');
  const body = dialog.querySelector('#dailyBody');
  let data, tool, started = false, busy = false, revision = 0, editing = '', lastPulse = 0, periodPage='home', periodPrefill='';
  let takingPoke=null, takenPoke=null;
  let presenceConnection='checking',presenceNeedsProbe=true,presenceTimer=0,presenceFlight=null,syncAgain=false,pageLeaving=false;
  const activePair=snapshot=>snapshot?.pairEligibility==='active'&&snapshot?.pair&&snapshot?.partner?.active&&snapshot?.me?.username&&snapshot.partner.username ? snapshot.pair : null;
  const isUsername=value=>typeof value==='string'&&/^[a-z0-9_-]{3,32}$/i.test(value);
  const localDay = () => {
    const d = new Date();
    return new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  };
  const days = (a,b) => Math.round((Date.parse(a)-Date.parse(b))/86400000);
  const name = u => `${esc(u.name)}（${esc(u.username)}）`;
  const button = (action,text,value='',kind='link') =>
    `<button type="button" class="${kind}" data-action="${action}" data-value="${esc(value)}">${text}</button>`;
  const primary = 'space-button primary', quiet = 'space-button quiet';
  const submit = (text,variant='') => `<button type="submit" class="${primary}"${variant?' data-ui-button="'+variant+'"':''}>${text}</button>`;
  // Pairing only: keep the original data-action, confirmation and API checks.
  const pairButton=(action,text,value='',kind=quiet,variant='secondary')=>
    `<button type="button" class="${kind}" data-ui-button="${variant}" data-action="${action}" data-value="${esc(value)}">${text}</button>`;
  const validPublicId = value => Number.isInteger(value) && value>=100 && value<=999;
  function pairing() {
    const {me,partner,incoming=[],outgoing,pair,pairEligibility,canPair} = data;
    const byId = validPublicId(me.publicId);
    const pairName = person => byId && validPublicId(person?.publicId)
      ? esc(person.name)+'（ID '+person.publicId+'）' : name(person);
    const target = person => byId && validPublicId(person?.publicId) ? person.publicId : person.username;
    const identity = byId ? '<p>我的 ID · <strong>'+me.publicId+'</strong></p>' : '<p>我的账号 · '+name(me)+'</p>';
    const inviteField=byId
      ? '<label>对方 ID<input data-ui-field name="publicId" type="text" inputmode="numeric" pattern="[1-9][0-9]{2}" minlength="3" maxlength="3" title="输入 100–999 的三位数字" required autocomplete="off"></label>'
      : '<label>对方账号<input data-ui-field name="username" maxlength="32" required autocomplete="off"></label>';
    const settingsLink=()=>pairButton('profile','打开个人资料','',quiet);
    if (pair && pairEligibility!=='active') {
      const why=pairEligibility==='incompatible'?'只有分别填写为男、女的两人才能成为另一半。原关联仍保留，双方的私密内容暂不共享。':
        pairEligibility==='inactive'?'对方账号暂不可用。原关联和各自的记录仍保留。':
          '请双方分别在个人资料里确认性别。符合条件后才会恢复双人功能。';
      return identity+'<div class="well"><h3>与另一半的关联暂未生效</h3><p>'+why+'</p></div>'+
        '<div class="inline">'+(pairEligibility==='inactive'?'':settingsLink())+pairButton('unlink','解除关联','','link danger','danger')+'</div>';
    }
    if (pair && partner?.active) return identity+'<div class="well"><h3>我的另一半 · '+pairName(partner)+'</h3>'+
      '<p>你们可以一起使用弹幕、出行清单和日常记录。经期分享由女方本人开启，在线记录需双方开启。</p></div>'+
      pairButton('unlink','解除关联','','link danger','danger');
    const invites=incoming.map(u=>'<div class="well"><h3>'+pairName(u)+' 邀请你成为另一半</h3><div class="inline">'+
        (canPair?pairButton('accept','接受邀请',target(u),primary,'primary'):'')+pairButton('decline','婉拒',target(u))+'</div></div>').join('');
    const intro=canPair?(byId?'输入对方的三位 ID（可在个人资料中查看），等对方接受邀请。':'双方性别需分别为男、女。输入对方登录账号，等对方接受邀请。'):
      '请先在个人资料中填写性别。只有双方分别填写为男、女，才能成为另一半。';
    return identity+'<p>'+intro+'</p>'+(!canPair?settingsLink():'')+invites+
      (outgoing?'<div class="well">等待 '+pairName(outgoing)+' 确认'+pairButton('cancel','撤回邀请')+'</div>':
        canPair?'<form class="space-event-form" data-action="invite">'+inviteField+submit('发送邀请','primary')+'</form>':'')+
      pairButton('refresh','刷新邀请');
  }
  const FLOW_LABELS={very_light:'非常少量',light:'少量',medium:'中量',heavy:'大量',very_heavy:'非常大量',spotting:'点滴'};
  const PAIN_LABELS=['完全不痛','轻微痛','比较痛','非常痛','超级痛'];
  const MOOD_LABELS={calm:'平静',happy:'开心',irritable:'烦躁',low:'低落',tired:'疲惫'};
  const SYMPTOM_LABELS={cramps:'腹痛',backache:'腰酸',headache:'头痛',breast:'乳房胀痛',bloating:'腹胀',acne:'长痘',insomnia:'睡不好',craving:'想吃甜的'};
  const addDays=(iso,n)=>new Date(Date.parse(iso)+n*86400000).toISOString().slice(0,10);
  const fmtDay=iso=>{const[,m,d]=iso.split('-');return Number(m)+'月'+Number(d)+'日';};
  function cycleStats(records){
    const intervals=records.slice(1,7).map((row,i)=>days(records[i].start,row.start)).filter(v=>v>=15&&v<=60);
    const durations=records.filter(r=>r.end).slice(0,6).map(r=>days(r.end,r.start)+1).filter(v=>v>=1&&v<=14);
    const avg=list=>list.length?Math.round(list.reduce((a,b)=>a+b,0)/list.length):null;
    const sorted=[...intervals].sort((a,b)=>a-b);
    const median=sorted.length?sorted[Math.floor(sorted.length/2)]:null;
    const spread=intervals.length>1?Math.max(...intervals)-Math.min(...intervals):null;
    return {intervals,avgCycle:avg(intervals),medianCycle:median,avgDuration:avg(durations),spread};
  }
  // Prediction is a window, not a promise: median cycle ± recent spread.
  function prediction(records){
    const latest=records[0], stats=cycleStats(records), settings=data?.periodSettings||{};
    const cycle=settings.cycleDays||stats.medianCycle;
    if(!latest||!latest.end||!cycle||(!settings.cycleDays&&records.length<3))return null;
    const center=addDays(latest.start,cycle);
    const margin=Math.min(4,Math.max(1,Math.round((stats.spread||2)/2)));
    const from=addDays(center,-margin), to=addDays(center,margin);
    const duration=settings.durationDays||stats.avgDuration||5;
    return {center,from,to,end:addDays(center,duration-1),ovulation:addDays(center,-14),stats};
  }
  function phaseOf(records){
    const today=localDay(), latest=records[0], pred=prediction(records);
    if(!latest)return {key:'empty',title:'还没有记录',copy:'记下最近一次开始日期，这里会慢慢学会她的节奏。'};
    if(!latest.end)return {key:'period',title:'经期第 '+(days(today,latest.start)+1)+' 天',copy:'这几天多休息，热水和暖宝宝比“多喝热水”更管用。'};
    const cycleDay=days(today,latest.start)+1;
    if(pred&&today>=addDays(pred.from,-3)&&today<pred.from)return {key:'soon',title:'预计 '+fmtDay(pred.center)+' 前后到来',copy:'提前备好卫生用品和止痛药，行程别排太满。'};
    if(pred&&today>=pred.from&&today<=pred.to)return {key:'due',title:'就在这几天，预计 '+fmtDay(pred.center),copy:'包里放好用品，留意身体信号，来了就点一下记录。'};
    if(pred&&today>pred.to)return {key:'late',title:'比预计晚了 '+(days(today,pred.center))+' 天',copy:'偶尔推迟很常见；如果持续异常或明显不适，建议就医看看。'};
    if(pred&&Math.abs(days(today,pred.ovulation))<=2)return {key:'ovulation',title:'周期第 '+cycleDay+' 天 · 预计排卵期附近',copy:'仅为按历史周期推算，不能作为避孕依据。'};
    return {key:'calm',title:'周期第 '+cycleDay+' 天',copy:pred?'下次预计 '+fmtDay(pred.center)+' 前后（'+fmtDay(pred.from)+'–'+fmtDay(pred.to)+'）。':'再记两次完整经期，就能估算下次日期。'};
  }
  function careTips(records){
    const phase=phaseOf(records);
    const tips={
      period:['备好热水、暖宝宝和她爱吃的小零食','主动分担家务，少安排剧烈运动和长途奔波','痛得厉害或量异常大时，陪她就医，别硬扛'],
      soon:['提前把卫生用品放进她的包里','这几天少惹她生气，耐心多一点','确认家里止痛药和暖宝宝还有存货'],
      due:['用品随身带，行程留点弹性','留意腰酸、腹胀等先兆信号','来了第一时间点“今天来了”记录'],
      late:['先别紧张，压力和作息都会影响周期','陪她放松，观察几天','推迟超过一周或伴随明显不适，建议就医'],
      ovulation:['这是按历史推算的阶段，仅供参考','不能作为避孕依据，重要决定请用可靠方式'],
      calm:['状态平稳，适合一起运动和出行','保持记录，预测会越来越准'],
      empty:['记下最近一次开始日期，慢慢建立规律'],
    }[phase.key]||[];
    return '<section class="well tool-care"><h3>贴心提醒</h3><ul>'+tips.map(t=>'<li>'+t+'</li>').join('')+'</ul></section>';
  }
  function statsCard(records){
    const stats=cycleStats(records);
    if(!stats.intervals.length)return '';
    const bars=stats.intervals.slice().reverse().map(v=>'<span class="tool-stat-bar" title="周期 '+v+' 天"><i style="height:'+Math.max(18,Math.min(100,v*2.2))+'%"></i><small>'+v+'</small></span>').join('');
    const regularity=stats.spread==null?'':stats.spread<=4?'比较规律':stats.spread<=8?'略有波动':'波动较大，留意观察';
    return '<section class="well tool-stats"><h3>周期统计</h3><div class="tool-stat-nums">'+
      '<span><b>'+(stats.avgCycle||'—')+'</b><small>平均周期（天）</small></span>'+
      '<span><b>'+(stats.avgDuration||'—')+'</b><small>平均经期（天）</small></span>'+
      '<span><b>'+(regularity||'—')+'</b><small>规律性</small></span></div>'+
      '<div class="tool-stat-bars" aria-label="最近周期天数">'+bars+'</div></section>';
  }
  function detailTags(row){
    const tags=[];
    if(row.flow)tags.push('流量 · '+FLOW_LABELS[row.flow]);
    if(row.pain!=null)tags.push('痛感 · '+PAIN_LABELS[row.pain]);
    if(row.mood)tags.push('心情 · '+MOOD_LABELS[row.mood]);
    for(const key of row.symptoms||[])if(SYMPTOM_LABELS[key])tags.push(SYMPTOM_LABELS[key]);
    return tags.length?'<span class="tool-tags">'+tags.map(t=>'<em>'+t+'</em>').join('')+'</span>':'';
  }
  function logRows(records,readonly=false) {
    if (!records.length) return '<p>还没有经期记录。</p>';
    return records.map((row,index) => `<div class="line tool-history-row"><b>${row.start} 至 ${row.end || '今天'}</b>
      · ${days(row.end||localDay(),row.start)+1} 天${row.end?'':'（进行中）'}
      ${detailTags(row)}<small>${esc(row.note)}</small>${records[index+1] ? '<small class="tool-interval">间隔'+days(row.start,records[index+1].start)+'天</small>' : ''}${readonly?'':button('edit',row.end?'编辑':'编辑 / 记录结束',row.id)+' '+button('removePeriod','删除',row.id,'link danger')}</div>`).join('');
  }
  let monthDelta = 0;
  function cycleCalendar(records,readonly=false) {
    const pred=prediction(records);
    const today = localDay(), date = new Date(today+'T12:00:00');
    date.setDate(1); date.setMonth(date.getMonth()+monthDelta);
    const year=date.getFullYear(), month=date.getMonth()+1;
    const first=(date.getDay()+6)%7, count=new Date(year,month,0).getDate();
    const prefix=year+'-'+String(month).padStart(2,'0')+'-';
    const headers='一 二 三 四 五 六 日'.split(' ');
    const cells=Array.from({length:first+count},(_,i)=>{
      if(i<first) return '<span aria-hidden="true"></span>';
      const day=i-first+1, iso=prefix+String(day).padStart(2,'0'),
        recorded=records.some(row=>iso>=row.start && iso<=(row.end||today)),
        predicted=!recorded&&pred&&iso>=pred.center&&iso<=pred.end,
        window=!recorded&&!predicted&&pred&&iso>=pred.from&&iso<=pred.to,
        ovulation=!recorded&&pred&&iso===pred.ovulation;
      const label=month+'月'+day+'日'+(recorded?'，经期记录':predicted?'，预计经期':window?'，预计开始窗口':ovulation?'，预计排卵日':'');
      const tile=readonly||iso>today ? day : '<button type="button" aria-pressed="false" data-action="cycleDay" data-value="'+iso+'" aria-label="'+label+'">'+day+'</button>';
      return '<time datetime="'+iso+'" class="tool-cal-day'+(recorded?' recorded':predicted?' predicted':window?' estimated':'')+(ovulation?' ovulation':'')+'"'+(iso===today?' aria-current="date"':'')+' aria-label="'+label+'">'+tile+'</time>';
    }).join('');
    return '<section class="well rose tool-calendar"><div class="inline">'+button('cycleMonth','上个月','-1',quiet)+
      '<h3 tabindex="-1" id="cycleMonthTitle" aria-live="polite">'+year+'年'+month+'月</h3>'+
      button('cycleMonth','下个月','1',quiet)+'</div><div class="tool-cal-grid">'+
      headers.map(s=>'<small aria-hidden="true">'+s+'</small>').join('')+cells+'</div>'+
      '<div id="cycleSelection" role="status" hidden></div>'+
      button('cycleToday','回今天','',quiet)+
      '<small><span class="tool-legend recorded"></span>已记录 <span class="tool-legend predicted"></span>预计经期 <span class="tool-legend estimated"></span>开始窗口 <span class="tool-legend ovulation"></span>预计排卵日。'+(pred ? '下次预计 '+fmtDay(pred.center)+' 前后，按近期周期中位数推算，仅供参考，不用于避孕。' : '记录三次完整经期后可估算下次日期。')+'</small></section>';
  }
  const ICON_PLUS='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const ICON_GEAR='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l1.8-1.4-1.7-3-2.2.9a7.7 7.7 0 0 0-2.6-1.5L14.3 3h-3.4l-.4 2.5a7.7 7.7 0 0 0-2.6 1.5l-2.2-.9-1.7 3 1.8 1.4a7.6 7.6 0 0 0 0 3L4 14.9l1.7 3 2.2-.9a7.7 7.7 0 0 0 2.6 1.5l.4 2.5h3.4l.4-2.5a7.7 7.7 0 0 0 2.6-1.5l2.2.9 1.7-3-1.8-1.4Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const ICON_BACK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const periodTopbar=(title,right='')=>'<div class="tool-period-topbar"><span></span><strong>'+title+'</strong><span>'+right+'</span></div>';
  const periodSubTopbar=title=>'<div class="tool-period-topbar"><button type="button" class="tool-icon-btn" data-action="periodPage" data-value="home" aria-label="返回">'+ICON_BACK+'</button><strong>'+title+'</strong><span></span></div>';
  function readonlyPeriod() {
    const {periodAccess,pairEligibility,shared}=data;
    if(periodAccess!=='read'){
      return '<section class="well tool-period-readonly"><h3>先完善个人资料</h3><p>填写后，女方可以记自己的经期；男方只能查看对方主动分享的内容。</p>'+
        button('profile','打开个人资料','',quiet)+'</section>';
    }
    if(pairEligibility==='active' && Array.isArray(shared)){
      const phase=phaseOf(shared);
      const pred=prediction(shared), left=pred?days(pred.center,localDay()):null;
      if(periodPage==='settings')return periodSubTopbar('姨妈助手设置')+careTips(shared)+statsCard(shared)+
        '<section class="well tool-period-readonly"><h3>隐私说明</h3><p>这些记录由对方主动分享，只有对方可以修改或撤回；详细记录需她另行授权。</p></section>';
      return periodTopbar('姨妈助手','<button type="button" class="tool-icon-btn" data-action="periodPage" data-value="settings" aria-label="姨妈助手设置">'+ICON_GEAR+'</button>')+
        '<section class="well rose tool-period-hero tool-care-banner"><p class="tool-period-kicker">男友关爱</p><h3>'+(left!=null&&left>0?'女友姨妈还有 '+left+' 天到达，去做准备':phase.title)+'</h3><p>'+phase.copy+'</p></section>'+
        cycleCalendar(shared,true)+
        '<section class="well tool-period-readonly"><h3>经期历史（'+shared.length+'）</h3>'+logRows(shared,true)+'</section>';
    }
    return '<section class="well tool-period-readonly"><h3>经期记录 · 只读</h3><p>只有女方主动分享后，你才能查看她的记录；你无法添加或修改。</p></section>';
  }
  function chipGroup(name,labels,selected,multiple=false){
    return '<div class="tool-chips" role="group" aria-label="'+name+'">'+Object.entries(labels).map(([value,label])=>{
      const on=multiple?(selected||[]).includes(value):String(selected??'')===value;
      return '<label class="tool-chip"><input type="'+(multiple?'checkbox':'radio')+'" name="'+name+'" value="'+value+'"'+(on?' checked':'')+'><span>'+label+'</span></label>';
    }).join('')+'</div>';
  }
  function dateField(name,label,value,allowEmpty=false){
    const today=localDay(), [ty]=today.split('-').map(Number);
    const [y,m,d]=value?value.split('-').map(Number):[0,0,0];
    const opts=(from,to,sel,unit)=>Array.from({length:to-from+1},(_,i)=>from+i)
      .map(v=>'<option value="'+v+'"'+(v===sel?' selected':'')+'>'+v+unit+'</option>').join('');
    return '<div class="tool-date-field"><span>'+label+'</span><div class="tool-date-selects" data-date-group="'+name+'">'
      +'<input type="hidden" name="'+name+'" value="'+(value||'')+'">'
      +(allowEmpty?'<select data-part="y" aria-label="'+label+'年"><option value="">未结束</option>'+opts(ty-10,ty,y,'年')+'</select>'
        :'<select data-part="y" aria-label="'+label+'年">'+opts(ty-10,ty,y||ty,'年')+'</select>')
      +'<select data-part="m" aria-label="'+label+'月">'+opts(1,12,m||Number(today.slice(5,7)),'月')+'</select>'
      +'<select data-part="d" aria-label="'+label+'日">'+opts(1,31,d||Number(today.slice(8,10)),'日')+'</select>'
      +'</div></div>';
  }
  function period() {
    if(data.periodAccess!=='write')return readonlyPeriod();
    const {periods,sharing,sharingDetails,partner} = data;
    const latest = periods[0], entry = periods.find(row => row.id===editing);
    const today = localDay(), phase=phaseOf(periods);
    const pred=prediction(periods), left=pred?days(pred.center,today):null;
    if(periodPage==='add'){
      return periodSubTopbar(entry?'编辑经期':'添加经期')+`
      <form class="space-event-form tool-period-form" data-action="period">
        <input type="hidden" name="id" value="${entry?.id||''}">
        <h3>时间</h3>
        <div class="two">${dateField('start','开始日期',entry?.start||periodPrefill||today)}${dateField('end','结束日期',entry?.end||'',true)}</div>
        <fieldset class="tool-field"><legend>痛经等级</legend>${chipGroup('pain',{0:'完全不痛',1:'轻微痛',2:'比较痛',3:'非常痛',4:'超级痛'},entry?.pain??'')}</fieldset>
        <fieldset class="tool-field"><legend>流量等级</legend>${chipGroup('flow',FLOW_LABELS,entry?.flow||'')}</fieldset>
        <fieldset class="tool-field"><legend>心情</legend>${chipGroup('mood',MOOD_LABELS,entry?.mood||'')}</fieldset>
        <fieldset class="tool-field"><legend>症状（可多选）</legend>${chipGroup('symptoms',SYMPTOM_LABELS,entry?.symptoms||[],true)}</fieldset>
        <label>备注（选填）<input name="note" maxlength="200" value="${esc(entry?.note||'')}" placeholder="记下今天的感受"></label>
        ${submit(entry?'保存修改':'确定')}
      </form>`;
    }
    if(periodPage==='settings'){
      return periodSubTopbar('姨妈助手设置')+`
      <p class="tool-settings-note">注：姨妈预测由你设置的姨妈周期和姨妈时长决定，留空则按历史记录自动推算。</p>
      <section class="well tool-settings-card"><h3>设置周期和时长</h3>
        <form class="space-event-form" data-action="periodSettings">
          <label>姨妈周期（天）<small>两次月经开始日大概间隔多久了</small><input type="number" name="cycleDays" min="20" max="45" placeholder="自动" value="${data.periodSettings?.cycleDays||''}"></label>
          <label>姨妈时长（天）<small>月经每次大概持续几天</small><input type="number" name="durationDays" min="2" max="10" placeholder="自动" value="${data.periodSettings?.durationDays||''}"></label>
          ${submit('保存设置')}
        </form></section>
      <section class="well tool-settings-card"><h3>隐私设置</h3>
        <p>${sharing && partner ? (sharingDetails ? '日期、备注和详细记录已分享给 '+name(partner) : '仅日期和备注已分享给 '+name(partner)+'，详细记录仅自己可见') : '仅自己可见'}</p>
        <div class="inline">${partner && (partner.active || sharing) ? button('share',sharing?'撤回全部分享':'分享日期和备注给 '+name(partner),sharing?'off':'on',quiet) : '<p>有另一半后可选择分享。</p>'}
        ${sharing && partner ? button('shareDetails',sharingDetails?'撤回详细记录分享':'另行分享详细记录（流量/痛感/心情/症状）',sharingDetails?'off':'on',quiet) : ''}</div></section>
      <section class="well tool-settings-card"><h3>男友关爱</h3><p>去看看姨妈期可以为女友做什么</p></section>
      `+careTips(periods)+statsCard(periods);
    }
    const quick = (!latest || latest.end)
      ? '<form data-action="period" class="tool-quick"><input type="hidden" name="start" value="'+today+'"><input type="hidden" name="end" value=""><input type="hidden" name="note" value="">'+submit('来了','primary')+'</form>'
      : latest && !latest.end ? button('finish','结束了',latest.id,primary) : '';
    return periodTopbar('姨妈助手','<button type="button" class="tool-icon-btn" data-action="periodPage" data-value="settings" aria-label="姨妈助手设置">'+ICON_GEAR+'</button>')
      + '<section class="well rose tool-period-hero tool-care-banner"><p class="tool-period-kicker">男友关爱</p><h3>'
      + (left!=null&&left>0?'姨妈还有 '+left+' 天到达，去做准备':phase.title)+'</h3><p>'+phase.copy+'</p></section>'
      + cycleCalendar(periods)
      + '<section class="well tool-today-record"><h3>经期记录 <small>（今天 '+fmtDay(today)+'）</small></h3><div class="tool-today-row"><span>月经</span>'+quick+'</div></section>'
      + '<section class="well tool-history-card"><div class="tool-history-head"><h3>经期历史（'+periods.length+'）</h3>'
      + '<button type="button" class="tool-icon-btn tool-plus-btn" data-action="periodPage" data-value="add" aria-label="添加记录">'+ICON_PLUS+'</button></div>'
      + logRows(periods)+'</section>';
  }

  const activityNames={home:'首页',daily:'日常',album:'相册',timeline:'时间线',play:'一起玩',profile:'个人资料'};
  const activityTZ='Asia/Shanghai';
  const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:activityTZ,year:'numeric',month:'2-digit',day:'2-digit'});
  const visitDate=ms=>{const parts=Object.fromEntries(dateFormat.formatToParts(ms).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day;};
  const time=new Intl.DateTimeFormat('zh-CN',{timeZone:activityTZ,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const timeOnly=new Intl.DateTimeFormat('zh-CN',{timeZone:activityTZ,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function presence() {
    const {partner,enabled,otherEnabled,presence}=data;
    const canDetail=typeof data.activityEnabled==='boolean';
    const canToggleDetail=Boolean(partner&&canDetail&&(data.mutual||data.activityEnabled));
    const switchFor=(action,on,disabled,id)=>`<button type="button" class="couple-glass-switch" role="switch"
      data-action="${action}" data-value="${on?'off':'on'}" aria-checked="${Boolean(on)}" aria-labelledby="${id}Title" aria-describedby="${id}Note"
      ${disabled?'disabled':''}><span class="couple-switch-track" aria-hidden="true"></span></button>`;
    const basicStatus=partner?'另一半'+(otherEnabled?'已开启':'未开启'):'关联另一半后可开启';
    const detailStatus=partner&&canDetail
      ? ('另一半'+(data.otherActivityEnabled?'已同意':'未同意')+' · '+(data.activityMutual?'正在记录':data.mutual?'未记录':'待双方开启基础记录'))
      : (partner?'当前版本不支持明细':'关联另一半后可开启');
    return `<section class="tool-presence-settings" aria-label="站内记录授权">
      <div class="tool-presence-caption"><p>近 3 天 · 北京时间</p>
        <details class="tool-presence-explainer"><summary>记录说明</summary>
          <p>只记录本站。基础记录含登录开始及最后活跃时间；明细标出首页、日常、相册、时间线、一起玩和个人资料六个板块。</p>
          <p>停留时间为估算，仅统计可确认的前台时段。后台或断网不计时，不记录访问内容、其他网页、设备或位置。</p>
        </details>
      </div>
      <div class="tool-presence-row"><div><h3 id="presenceBasicTitle">基础在线状态</h3><p id="presenceBasicNote">双方开启后互看在线与登录时间。<span>${basicStatus}</span></p></div>${switchFor('presence',enabled,!partner,'presenceBasic')}</div>
      <div class="tool-presence-row tool-activity-consent"><div><h3 id="presenceDetailTitle">板块访问明细</h3><p id="presenceDetailNote">双方另行同意才记板块停留时长。<span>${detailStatus}</span></p></div>${switchFor('activityConsent',data.activityEnabled,!canToggleDetail,'presenceDetail')}</div>
    </section>
      ${Array.isArray(presence)?'<label for="visitDay">查看日期</label><select id="visitDay">'+visitOptions()+'</select>':''}
      <div id="history">${Array.isArray(presence)?visits():''}</div>`;
  }
  function duration(ms){
    const seconds=Math.floor(Math.max(0,Number(ms)||0)/1000),h=Math.floor(seconds/3600), m=Math.floor(seconds%3600/60), s=seconds%60;
    if(!seconds)return ms>0?'不足 1 秒':'0 秒';
    return (h?h+' 小时 ':'')+(m?m+' 分 ':'')+(s?s+' 秒':'');
  }
  function datesFor(row){
    const result=Array.isArray(row.days)?row.days.flatMap(d=>typeof d?.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d.date)?[d.date]:[]):[];
    return result.length?result:[visitDate(row.started)];
  }
  const recentRows=rows=>rows.filter(row=>row.seen>(data.serverNow||Date.now())-259200000);
  function visitOptions() {
    const dates=[...new Set(data.presence.flatMap(member=>recentRows(member.rows).flatMap(datesFor)))].sort().reverse();
    return '<option value="">全部日期</option>'+dates.map(d=>'<option value="'+d+'">'+d+'</option>').join('');
  }
  function historyUnavailable() {
    return presenceConnection==='disconnected'?'暂时无法获取在线状态':'正在确认在线状态…';
  }
  function updateVisits() {
    const history=$('#history');
    if(!history||!data?.mutual||!Array.isArray(data.presence))return;
    if(presenceConnection!=='ok'){history.textContent=historyUnavailable();return;}
    const filter=body.querySelector('#visitDay'), value=filter?.value||'';
    if(filter) {
      const options=visitOptions();
      if(filter.dataset.options!==options){
        filter.dataset.options=options;filter.innerHTML=options;
        if([...filter.options].some(option=>option.value===value))filter.value=value;
      }
    }
    const html=visits(filter?.value);
    if(history.dataset.rendered===html&&history.querySelector('.tool-activity-member'))return;
    const expanded=new Set([...history.querySelectorAll('details[open]')].map(d=>d.dataset.login));
    const focused=document.activeElement?.closest('summary')?.parentElement;
    const focusKey=history.contains(focused)?focused.dataset.login:null;
    history.innerHTML=html;history.dataset.rendered=html;
    for(const details of history.querySelectorAll('details[data-login]')){
      details.open=expanded.has(details.dataset.login);
      if(details.dataset.login===focusKey)details.querySelector('summary').focus({preventScroll:true});
    }
  }
  function visitRow(row,i,date){
    const day=date&&row.days?.find(v=>v.date===date), times=day?day.sections:row.sections;
    const sections=data.activityMutual&&Array.isArray(times)?times.filter(s=>Object.hasOwn(activityNames,s.key)&&Number.isFinite(s.ms)&&s.ms>0):[];
    const total=day?day.activeMs:row.activeMs, sameDay=visitDate(row.started)===visitDate(row.seen);
    const state=typeof row.active==='boolean'?(row.active?'当前在线':'当前离线'):'';
    const status=state?'<span class="tool-login-state'+(row.active?' live':'')+'">'+state+'</span>':'';
    const detail=sections.length?'<p class="tool-activity-total">'+(day?'所选日累计':'可见时长累计')+' · 约 '+duration(total)+'</p><dl>'+sections.map(s=>'<div><dt>'+activityNames[s.key]+'</dt><dd>'+duration(s.ms)+'</dd></div>').join('')+'</dl>':
      '<p class="tool-activity-empty">'+(data.activityMutual?'这次登录没有可用的板块明细。':'开启双方板块授权后，只会记录新发生的访问。')+'</p>';
    return '<details class="tool-login" data-login="'+i+'-'+row.started+'"><summary><span class="tool-login-main"><span>登录 '+time.format(row.started)+'</span><span>最后活跃 '+(sameDay?timeOnly.format(row.seen):time.format(row.seen))+'</span></span>'+status+'</summary><div class="tool-login-details">'+detail+'</div></details>';
  }
  function visits(date) {
    if(!data?.mutual||!Array.isArray(data.presence))return '';
    if(presenceConnection!=='ok')return '<p>'+historyUnavailable()+'</p>';
    return data.presence.map(({online,rows},i)=>{
      const shown=recentRows(rows).filter(row=>!date||datesFor(row).includes(date));
      return '<section class="line tool-activity-member"><h3>'+(i?esc(data.partner?.name||'另一半'):'我')+' · <span class="'+(online?'live':'')+'">'+(online?'当前在线':'当前离线')+'</span></h3>'+
        (shown.length?'<small>共 '+shown.length+' 次登录</small>':'<p>这段时间暂无上线记录。</p>')+shown.map(r=>visitRow(r,i,date)).join('')+'</section>';
    }).join('');
  }
  function publishHeader() {
    const partner=data?.partner, pair=activePair(data), paired=Boolean(pair);
    document.dispatchEvent(new CustomEvent('couple:header-state',{detail:{
      paired,pair,partner:paired?{id:partner.id,username:partner.username,name:partner.name,gender:partner.gender,avatarUrl:partner.avatarUrl}:null,
      mood:data?.mood || {value:null,sharing:false}, moodNow:data?.moodNow,
      partnerMood:paired ? (data.partnerMood || null) : null,
      partnerOnline:presenceConnection==='ok'&&paired&&data.mutual&&typeof data.partnerOnline==='boolean' ? data.partnerOnline : null,
      presenceConnection,
    }}));
  }
  function drawPresenceHint() {
    const hint=$('#presenceHint');
    if(presenceConnection!=='ok'){
      hint.textContent=presenceConnection==='disconnected'?'连接中断':'正在确认在线状态';
      return;
    }
    const current=typeof data?.partnerOnline==='boolean'?data.partnerOnline:null;
    hint.textContent=data?.mutual?(current===null?'按日 · 状态待确认':current?'按日 · 对方在线':'按日 · 对方离线')
      :data?.enabled?'等待对方开启':'按日 · 需双方开启';
  }
  function setPresenceConnection(value) {
    if(presenceConnection!==value || value!=='ok'&&typeof data?.partnerOnline==='boolean'){
      presenceConnection=value;
      if(value!=='ok'&&data) data={...data,partnerOnline:null};
      publishHeader();
    }
    drawPresenceHint();
    if(value!=='ok'&&dialog.open&&tool==='presence'&&$('#history')){
      $('#history').textContent=historyUnavailable();
    }
  }

  function summary() {
    const self=data.me?.username, partner=data.partner;
    const pair=activePair(data),paired=Boolean(pair);
    $('#pairLabel').textContent=paired?'':data.pair?'查看关联状态':data.incoming?.length?'收到另一半邀请':data.outgoing?'等待对方接受':'邀请另一半';
    $('#relationshipPair').hidden=!paired;
    $('#pairSelf').textContent=paired?'@'+self:'';
    $('#pairOther').textContent=paired?'@'+partner.username:'';
    if(paired)$('#pairLink').setAttribute('aria-label','@'+self+' 和 @'+partner.username+'，管理另一半关联');
    else $('#pairLink').removeAttribute('aria-label');
    document.dispatchEvent(new CustomEvent('couple:pair-state',{detail:{paired,pair:paired?data.pair:null,state:data.pairEligibility || 'unpaired'}}));
    publishHeader();
    drawPresenceHint();
    $('#periodHint').textContent = data.periodAccess==='write' ? (data.sharing?'已与另一半分享':'仅自己可见') : data.periodAccess==='read' ? '仅查看对方主动分享' : '需先在个人资料选择';
    if(takingPoke?.pair && takingPoke.pair!==pair)takingPoke=null;
    if(takenPoke?.pair && takenPoke.pair!==pair)takenPoke=null;
    if(pair)queueMicrotask(takeWaitingPoke);
  }
  function message(text,error=false) {
    $('#dailyMessage').classList.toggle('error',error);
    $('#dailyMessage').textContent=text;
    if (text) dialog.scrollTop=0;
  }
  function draw() {
    $('#dailyTitle').textContent=titles[tool];
    body.innerHTML=({pair:pairing,period,presence})[tool]();
    Motion.reveal(body);
  }
  function open(key) {
    editing=''; monthDelta=0; periodPage='home'; periodPrefill=''; tool=key; message('');
    $('#dailyTitle').textContent=titles[key];
    if(data && key==='pair') draw();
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
    const changed = !before || before.pair!==next.pair || before.pairEligibility!==next.pairEligibility || before.periodAccess!==next.periodAccess || before.canPair!==next.canPair || before.partner?.active!==next.partner?.active;
    if (changed || force || body.querySelector('.loading,[data-action=refresh]:only-child') || (tool==='presence' && (next.mutual!==before.mutual || next.enabled!==before.enabled || next.otherEnabled!==before.otherEnabled || next.activityEnabled!==before.activityEnabled || next.activityMutual!==before.activityMutual || next.otherActivityEnabled!==before.otherActivityEnabled)) ||
        (tool==='pair' && JSON.stringify([before.me.username,before.me.name,before.me.publicId,before.partner?.username,before.partner?.name,before.partner?.publicId,before.incoming,before.outgoing])!==JSON.stringify([next.me.username,next.me.name,next.me.publicId,next.partner?.username,next.partner?.name,next.partner?.publicId,next.incoming,next.outgoing])) ||
        (tool==='period' && (JSON.stringify(before.shared)!==JSON.stringify(next.shared) || before.sharing!==next.sharing || before.sharingDetails!==next.sharingDetails)) ) {
      const form = body.querySelector('form');
      const draft = !force && !changed && form ? new FormData(form) : null;
      const openedInfo=tool==='presence'&&body.querySelector('.tool-presence-explainer')?.open;
      const focused=tool==='presence'&&body.contains(document.activeElement)?document.activeElement:null;
      const focusedSwitch=focused?.getAttribute('role')==='switch'?focused.dataset.action:null;
      if (changed) editing='';
      draw();
      if(openedInfo){const details=body.querySelector('.tool-presence-explainer');if(details)details.open=true;}
      if(!force&&focusedSwitch)body.querySelector('button[data-action="'+focusedSwitch+'"]:enabled')?.focus({preventScroll:true});
      if(!force&&focused?.matches('.tool-presence-explainer summary'))body.querySelector('.tool-presence-explainer summary')?.focus({preventScroll:true});
      if (draft) for(const [field,value] of draft) {
        const input = body.querySelector('form')?.elements.namedItem(field);
        if(input) input.value=value;
      }
    } else if(tool==='presence' && next.mutual) updateVisits();
  }
  const endpoint = (view=tool) => '/api/together?view='+(view||'');
  const send = (fields,pair=data.pair,view=tool,options={}) => api(endpoint(view),{...options,method:'POST',body:JSON.stringify({pair,...fields})});
  async function takeWaitingPoke() {
    const pair=activePair(data),id=data?.poke?.incoming;
    if(!pair||document.hidden||typeof id!=='string'||!id||takingPoke||(takenPoke?.pair===pair&&takenPoke.id===id))return;
    const request={pair,id};takingPoke=request;
    try{
      const reply=await send({action:'takePoke',id},pair,'');
      if(takingPoke!==request||activePair(data)!==pair||activePair(reply)!==pair)return;
      takenPoke=request;
      const receipt=reply.receivedPoke;
      if(receipt?.id===id&&isUsername(receipt.username)){
        document.dispatchEvent(new CustomEvent('couple:poke-received',{detail:{pair,username:receipt.username}}));
      }
    }catch(error){
      if(error.status===401&&takingPoke===request&&!document.hidden)location.reload();
    }finally{
      if(takingPoke===request)takingPoke=null;
    }
  }
  async function poke(expectedPair) {
    const pair=activePair(data), partner=data?.partner;
    if(!pair||pair!==expectedPair||!data.poke)throw Error('还不能 @ 对方，请确认关联状态。');
    if(data.poke.pending)throw Error('已经 @ 过了，对方还没看到。');
    const reply=await send({action:'poke'},pair,'');
    if(activePair(data)!==pair||activePair(reply)!==pair)return '';
    if(reply.poke){data.poke=reply.poke;queueMicrotask(takeWaitingPoke);}
    return reply.partner?.username||partner.username;
  }
  const visibleForPresence = () => started && !pageLeaving && !document.hidden && navigator.onLine!==false;

  const visitSections=[['overview','home'],['daily','daily'],['memories','album'],['timeline','timeline'],['play','play']];
  const visitDialogs={dailyDialog:'daily',diaryDialog:'daily',playDialog:'play',homeRoom:'play',photoViewer:'album',photoRenameDialog:'album',eventDialog:'timeline',heroDanmakuDialog:'home',profileEditDialog:'profile'};
  const trackingAllowed=()=>data?.mutual===true&&data.activityMutual===true&&Boolean(activePair(data))&&typeof data.me?.id==='string';
  let visitTab=null,lastVisit=null,visitTimer=0,lastRoutePulse=0,visitResume=true;
  const visitId=()=>{
    if(visitTab)return visitTab;
    if(typeof crypto.randomUUID==='function')return visitTab=crypto.randomUUID();
    if(typeof crypto.getRandomValues!=='function')return null;
    const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const hex=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
    return visitTab=hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
  };
  function actualVisit(){
    const foreground=document.activeElement?.closest('dialog[open]')||[...document.querySelectorAll('dialog[open]')].at(-1);
    if(foreground)return Object.hasOwn(visitDialogs,foreground.id)?visitDialogs[foreground.id]:null;
    const profile=document.getElementById('profile');
    if(profile&&!profile.hidden&&profile.getClientRects().length)return 'profile';
    const viewport=window.visualViewport,top=viewport?.offsetTop||0,height=viewport?.height||window.innerHeight;
    const line=top+height*.43;
    let key=null,best=0;
    for(const [id,label] of visitSections){
      const node=document.getElementById(id);if(!node?.getClientRects().length)continue;
      const r=node.getBoundingClientRect(), overlap=Math.max(0,Math.min(top+height,r.bottom)-Math.max(top,r.top));
      if(r.top<=line&&r.bottom>line)return label;
      if(overlap>best){best=overlap;key=label;}
    }
    return key;
  }
  function suspendVisit(){
    clearTimeout(visitTimer);visitTimer=0;visitResume=true;
    if(!lastVisit?.visible||!trackingAllowed()||!visitTab){lastVisit=null;return;}
    lastVisit=null;
    void api(endpoint(''),{method:'POST',keepalive:true,cache:'no-store',
      body:JSON.stringify({pair:data.pair,action:'pulse',expectedUserId:data.me.id,activity:{tab:visitTab,section:null,visible:false}})}).catch(()=>{});
  }
  function sectionMaybeChanged(){
    if(!visibleForPresence()||!trackingAllowed())return;
    clearTimeout(visitTimer);
    visitTimer=setTimeout(()=>{
      if(!visibleForPresence()||!trackingAllowed())return;
      if(!lastVisit||actualVisit()!==lastVisit.section||visitResume)void sync();
    },Math.max(220,520-(performance.now()-lastRoutePulse)));
  }
  function clearPresencePoll(){
    clearTimeout(presenceTimer);
    presenceTimer=0;
  }
  function schedulePresencePoll() {
    clearPresencePoll();
    if(!visibleForPresence()) return;
    const interval = data?.mutual===true && activePair(data) ? 4000 : 20000;
    presenceTimer=setTimeout(sync,interval);
  }
  function refreshPresence() {
    visitResume=true;
    if(document.hidden||pageLeaving||navigator.onLine===false)suspendVisit();
    clearPresencePoll();
    presenceNeedsProbe=true;lastPulse=0;revision++;
    syncAgain=visibleForPresence();
    presenceFlight?.controller.abort();
    setPresenceConnection(navigator.onLine===false?'disconnected':'checking');
    if(syncAgain&&!presenceFlight)sync();
  }
  function reloadPresenceSession(){
    pageLeaving=true;syncAgain=false;clearPresencePoll();
    setPresenceConnection('checking');
    location.reload();
  }
  function sync() {
    clearPresencePoll();
    if(!visibleForPresence()) return Promise.resolve();
    if(busy){schedulePresencePoll();return Promise.resolve();}
    const currentView=tool||'';
    if(presenceFlight){
      if(presenceFlight.view!==currentView||trackingAllowed()&&(!lastVisit||actualVisit()!==lastVisit.section))syncAgain=true;
      return presenceFlight.done;
    }
    syncAgain=false;
    const seq=++revision, id=data?.me?.id;
    const due=performance.now(),canSend=!presenceNeedsProbe&&data?.mutual===true&&activePair(data)&&typeof id==='string'&&id.length>0;
    const tab=canSend&&trackingAllowed()?visitId():null;
    const section=tab?actualVisit():null;
    const routeChange=tab&&(!lastVisit||section!==lastVisit.section||visitResume)&&due-lastRoutePulse>=500;
    const pulse=canSend&&(!lastPulse||due-lastPulse>=18000||routeChange);
    const activity=pulse&&tab?{tab,section,visible:true,...(visitResume?{resume:true}:{})}:null;
    if(activity){lastVisit=activity;lastRoutePulse=due;}
    const request={view:currentView,controller:new AbortController()};
    presenceFlight=request;
    const timeout=setTimeout(()=>request.controller.abort(),5200);
    const opts={signal:request.controller.signal,cache:'no-store'};
    request.done=(async()=>{
      try {
        const next=await (pulse?send({action:'pulse',expectedUserId:id,...(activity?{activity}:{})},data.pair,currentView,opts):api(endpoint(currentView),opts));
        if(seq!==revision||!visibleForPresence())return;
        if(request.controller.signal.aborted)throw Error('在线状态验证超时');
        if(currentView!==(tool||'')){syncAgain=true;return;}
        if(typeof next?.me?.id!=='string'||!next.me.id)throw Error('在线状态暂时无法确认');
        if(id&&next.me.id!==id)return reloadPresenceSession();
        presenceNeedsProbe=false;
        if(pulse)lastPulse=Math.max(1,performance.now());
        if(next.mutual!==true||!activePair(next))lastPulse=0;
        if(activity?.resume)visitResume=false;
        if(next.activityMutual!==true){lastVisit=null;visitResume=true;}
        presenceConnection='ok';
        update(next);
        if(next.mutual===true&&activePair(next)&&!lastPulse)syncAgain=true;
        else if(next.activityMutual===true)sectionMaybeChanged();
      } catch(error) {
        if(seq!==revision||!visibleForPresence())return;
        if(error.status===401||(error.status===409&&error.data?.code==='presence-session-changed'))return reloadPresenceSession();
        presenceNeedsProbe=true;lastPulse=0;lastVisit=null;visitResume=true;
        setPresenceConnection('disconnected');
        if(dialog.open){
          if(!data||body.querySelector('.loading'))body.innerHTML=button('refresh','重新加载','',quiet);
          message(error.message||'暂时读取不到在线状态，请重试',true);
        }
      } finally {
        clearTimeout(timeout);
        if(presenceFlight!==request)return;
        presenceFlight=null;
        if(syncAgain&&visibleForPresence()&&!busy)queueMicrotask(sync);
        else schedulePresencePoll();
      }
    })();
    return request.done;
  }
  const confirms = {
    unlink:{title:'解除关联？',copy:'解除后会撤销分享并清空在线记录，旅行足迹各自保留。',accept:'解除关联'},
    removePeriod:{title:'删除经期记录？',copy:'这条经期记录会被删除，已分享的内容也会从另一半的页面消失。',accept:'删除记录'},
  };
  async function act(trigger,fields) {
    if (busy||!data||!trigger)return;
    const action=fields.action, current=tool, expectedPair=data.pair;
    let prompt=confirms[action];
    if(action==='share'&&fields.on){
      const partner=data.partner;
      if(!partner)return;
      prompt={title:'分享经期记录？',copy:'将过去和之后的经期日期和备注只读分享给 '+partner.name+'（@'+partner.username+'）。你可以随时撤回。',accept:'开启只读分享',variant:'standard'};
    }
    if(action==='shareDetails'&&fields.on){
      const partner=data.partner;
      if(!partner)return;
      prompt={title:'分享详细记录？',copy:'在日期和备注之外，再把流量、痛感、心情、症状和周期设置只读分享给 '+partner.name+'（@'+partner.username+'）。不开启则这些只对你自己可见，你可以随时撤回。',accept:'开启详细记录分享',variant:'standard'};
    }
    if(action==='activityConsent')prompt=fields.on
      ? {title:'同意记录板块时长？',copy:'双方同意后，会互相看到近 3 天内六个站内板块的停留时长。不会记录浏览的内容，后台停留不计时。',accept:'同意记录',variant:'standard'}
      : {title:'撤回板块访问授权？',copy:'双方的板块访问明细会被清除；保留基础在线状态和登录时间。',accept:'撤回并清除明细'};
    if(action==='presence'&&!fields.on)prompt={title:'关闭在线记录？',copy:'关闭后会清除两个人的在线记录。另一半将不再看到你的在线状态。',accept:'关闭并清除'};
    const perform=async()=>{
      if(busy||!data||tool!==current||data.pair!==expectedPair)throw Error('当前关联或页面已变化，请关闭后重试。');
      busy=true;revision++;message('');
      const wasDisabled=trigger.disabled;
      trigger.disabled=true;trigger.setAttribute('aria-busy','true');
      try{return await send(fields,expectedPair,current);}
      finally{trigger.disabled=wasDisabled;trigger.removeAttribute('aria-busy');busy=false;}
    };
    let next;
    if(prompt){
      const done=await SpaceConfirm.open({...prompt,trigger,fallback:()=>$('#dailyTitle'),run:async()=>{next=await perform();}});
      if(!done)return;
    }else{
      try{next=await perform();}
      catch(error){
        if(error.status===401)return location.reload();
        message(error.message,true);return;
      }
    }
    editing=''; if(action==='period'||action==='periodSettings')periodPage='home';
    if(action==='presence'||action==='activityConsent'||action==='unlink')lastPulse=0;
    if(tool===current)update(next,true);
    else{data=next;summary();}
    if(dialog.open&&current===tool){
      message(({invite:'邀请已发送',accept:'已互为另一半',period:'经期记录已保存',share:fields.on?'已分享日期和备注':'已撤回分享',shareDetails:fields.on?'已分享详细记录':'已撤回详细记录分享',removePeriod:'记录已删除'})[action]||'设置已更新');
      dialog.scrollTop=0;
      const toggled=(action==='presence'||action==='activityConsent')?body.querySelector('button[data-action="'+action+'"]'):null;
      if(toggled){
        toggled.dataset.justSwitched=fields.on?'on':'off';
        toggled.querySelector('.couple-switch-track')?.addEventListener('animationend',()=>delete toggled.dataset.justSwitched,{once:true});
      }
      (toggled&&!toggled.disabled?(toggled.nextElementSibling?.querySelector('[role=switch]')||toggled):$('#dailyTitle')).focus({preventScroll:true});
    }
    if(current!==tool||(data.mutual&&!lastPulse))sync();
  }
  document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>open(b.dataset.tool));
  body.addEventListener('change',e=>{
    if(e.target.id==='visitDay')updateVisits();
    const group=e.target.closest?.('[data-date-group]');
    if(group){
      const y=group.querySelector('[data-part=y]').value, m=group.querySelector('[data-part=m]').value, d=group.querySelector('[data-part=d]').value;
      group.querySelector('input[type=hidden]').value=y?y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'):'';
    }
  });
  body.addEventListener('submit',e=>{
    e.preventDefault();
    const formData=new FormData(e.target); const fields=Object.fromEntries(formData); if(e.target.dataset.action==='period')fields.symptoms=formData.getAll('symptoms');
    if (e.target.dataset.action==='invite' && 'publicId' in fields) {
      if(!/^[1-9][0-9]{2}$/.test(fields.publicId))return;
      fields.publicId=Number(fields.publicId);
    }
    act(e.submitter||e.target.querySelector('[type=submit]'),{...fields,action:e.target.dataset.action});
  });
  body.addEventListener('click',e=>{
    const btn=e.target.closest('button[data-action]');
    if(!btn || busy) return;
    const {action,value}=btn.dataset;
    if(action==='profile') { Motion.close(dialog).then(()=>{location.hash='#profile';}); return; }
    if(action==='refresh') { message(''); return sync() }
    if(action==='cycleDay') {
      const selected=btn.getAttribute('aria-pressed')==='true';
      body.querySelector('[data-action=cycleDay][aria-pressed=true]')?.setAttribute('aria-pressed','false');
      btn.setAttribute('aria-pressed',String(!selected));
      const info=body.querySelector('#cycleSelection');
      info.hidden=selected;
      if (selected) { info.replaceChildren(); return }
      const entry=data.periods.find(r=>value>=r.start && value<=(r.end||localDay()));
      info.innerHTML=entry ? '<b>'+value+' · 经期第 '+(days(value,entry.start)+1)+' 天</b><p>'+esc(entry.note||'未添加备注')+'</p>'
        : '<b>'+value+'</b> '+button('cycleStart','填入开始日期',value);
      return;
    }
    if(action==='cycleStart') { editing=''; periodPrefill=value; periodPage='add'; message(''); draw(); body.querySelector('[data-date-group=start] select')?.focus(); return; }
    if(action==='periodPage') { periodPage=value; if(value==='add'){editing='';periodPrefill='';} message(''); draw(); dialog.scrollTop=0; return; }
    if(action==='cycleMonth' || action==='cycleToday') {
      monthDelta=action==='cycleToday'?0:Math.max(-120,Math.min(12,monthDelta+Number(value)));
      const calendar = body.querySelector('.tool-calendar');
      calendar.outerHTML = cycleCalendar(data.periods);
      body.querySelector('[data-action="'+action+'"][data-value="'+value+'"]')?.focus({preventScroll:true});
      return;
    }
    if(action==='edit') { editing=value; periodPage=value?'add':'home'; message(''); draw(); body.querySelector('[data-date-group=start] select')?.focus(); return }
    if(action==='finish') return act(btn,{...data.periods.find(p=>p.id===value),action:'period',end:localDay()});
    if (['accept','decline'].includes(action)) {
      const byId=validPublicId(data.me?.publicId);
      const from=data.incoming?.find(u=>String(byId&&validPublicId(u.publicId)?u.publicId:u.username)===value);
      if(!from)return;
      if(byId&&validPublicId(from.publicId))return act(btn,{action,publicId:from.publicId});
    }
    if(action==='activityConsent')return act(btn,{action,on:value==='on'});
    act(btn,{action,id:value,username:value,on:value==='on'});
  });
  dialog.addEventListener('close',()=>{
    body.replaceChildren();tool='';editing='';revision++;
    if(data) {data.periods=[];data.shared=null;data.presence=null}
  });
  async function setMood(fields) {
    if(!data || !started)throw Error('正在读取与另一半的关联状态，请稍后再试。');
    if(busy)throw Error('上一项操作还没结束，请稍后再试。');
    if(!['mood','moodShare'].includes(fields?.action))throw Error('无法更新心情。');
    busy=true;
    ++revision;
    try {
      const next=await send(fields);
      update(next);
      return next.mood;
    } finally {
      busy=false;
    }
  }
  return {setMood,poke,identity(profile) {
    if(data && (!data.me.id || data.me.id===profile.id)){
      update({...data,me:{...data.me,id:profile.id,username:profile.username,name:profile.displayName,avatarUrl:profile.avatarUrl}});
    }
    sync();
  },start() {
    if(started) return;
    started=true;
    sync();
    document.addEventListener('visibilitychange',refreshPresence);
    window.addEventListener('scroll',sectionMaybeChanged,{passive:true});
    window.addEventListener('hashchange',sectionMaybeChanged);
    window.addEventListener('resize',sectionMaybeChanged,{passive:true});
    document.addEventListener('focusin',e=>{if(e.target.closest?.('dialog'))sectionMaybeChanged();});
    new MutationObserver(records=>{if(records.some(r=>r.target.matches?.('dialog,#profile')))sectionMaybeChanged();}).observe(document.querySelector('#app'),{subtree:true,attributes:true,attributeFilter:['open','hidden']});
    window.addEventListener('online',refreshPresence);
    window.addEventListener('offline',refreshPresence);
    window.addEventListener('pagehide',()=>{pageLeaving=true;refreshPresence();});
    window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  }};
})();

/* Start generated pair heartbeat motion. Source: frontend-react/src/pair-pulse.js. */
(()=>{var D=new WeakMap,vt="http://www.w3.org/2000/svg",yt="couple:poke-pulse",J=20,E=10,Z=[{id:"orange",light:["#b54821","#fff1d9","#ff9b62"],dark:["#ffc99d","#fff4df","#ffd1a6"]},{id:"green",light:["#1d764b","#edffda","#7ce19a"],dark:["#a4f3ad","#f0ffdf","#b9ffc3"]},{id:"amber",light:["#886119","#fff4c4","#ffc755"],dark:["#ffdb80","#fff5c9","#ffe39a"]},{id:"violet",light:["#7048af","#f5eaff","#c49bff"],dark:["#ebccff","#fbf0ff","#ebc2ff"]}],G=(t,i,e)=>Math.max(i,Math.min(e,t)),u=t=>Math.round(t*100)/100;function Mt(t=28){if(t=u(t),!Number.isFinite(t)||t<9)return null;let i=t/2,e=Math.min(1,t/28),o=u(Math.min(4.55,t*.12)),d=Math.min(1.1,Math.max(.72,t*.045)),v=u(t-d),w=k=>u(i+k*e),L=k=>u(E+k*e),n=(k,B)=>w(k)+" "+L(B),O=3.65*e,x=w(-7.5),y=x-o,b=Math.min(2.5,y*.2),A=Math.min(2.1,y*.13),C=Math.min(8.5,y-b-A),S=x-b-C,T=Math.min(1,Math.max(.28,C/4.5)),W=[[0,0],[.18,0],[.34,-2.7],[.5,2.45],[.66,-1.4],[.87,0],[1,0]],f=k=>"H"+u(k)+W.slice(1).map(([B,q])=>"L"+u(k+B*C)+" "+u(E+q*T)).join(""),_=t-S-C,R="M"+o+" "+E+f(S)+"H"+w(-2.55)+"C"+n(-5.1,-1.1)+" "+n(-7.35,-3.4)+" "+n(-7.35,-5.15)+"C"+n(-7.35,-7.45)+" "+n(-5.38,-8.32)+" "+n(-3.72,-8.06)+"C"+n(-2.08,-8.05)+" "+n(-.55,-7)+" "+n(0,-5.63)+"C"+n(.74,-7.2)+" "+n(2.33,-8.37)+" "+n(4,-8.36)+"C"+n(6.25,-8.36)+" "+n(7.5,-6.88)+" "+n(7.4,-5.05)+"C"+n(7.38,-3.38)+" "+n(5.1,-1.13)+" "+n(2.55,0)+f(_)+"H"+v,M=u(Math.max(.72,o-3.82*e)),a=u(M+(o-M)*.44),c=u(E-O),p=u(E+O),g=u(Math.max(t-S+.28*e,v-5.3*e)),r="M"+M+" "+c+"L"+o+" "+E+"L"+M+" "+p+"L"+a+" "+E+"ZM"+g+" "+L(-3.25)+"L"+v+" "+E+"L"+g+" "+L(3.25);return{width:t,height:J,track:R,closure:r,left:o,right:v,endpointRadius:0}}function V(t,i){let e=document.createElementNS(vt,t);for(let[o,d]of Object.entries(i))e.setAttribute(o,String(d));return e}function at(t,i,e){if(!t.isConnected||!i.contains(t)||document.hidden||t.closest("[hidden],[inert]")||getComputedStyle(e).opacity==="0")return!1;let o=t.getBoundingClientRect(),d=window.visualViewport,v=d?.offsetLeft||0,w=d?.offsetTop||0,L=v+(d?.width||window.innerWidth),n=w+(d?.height||window.innerHeight);return o.width>0&&o.height>0&&o.right>v&&o.left<L&&o.bottom>w&&o.top<n&&getComputedStyle(t).visibility==="visible"}function st(){let t=document.getElementById("app");if(!t||typeof matchMedia!="function")return;if(D.has(t))return D.get(t);let i=t.querySelector("#spacePairBond"),e=i?.matches("svg[data-pair-heartbeat]")?i:i?.querySelector("svg[data-pair-heartbeat]"),o=e?.querySelector(":scope > path[data-pair-heartbeat-track]"),d=e?.querySelector(":scope > path[data-pair-heartbeat-closure]");if(!i||!e||!o||!d)return;let[v,w]=e.querySelectorAll(":scope > [data-pair-heartbeat-endpoint]"),L=matchMedia("(prefers-reduced-motion: reduce)"),n=matchMedia("(forced-colors: active)"),O=new AbortController,{signal:x}=O,y=null,b=0,A=-1;function C(a){if(a=u(a),a===b&&b>0)return!0;let c=Mt(a);return c?(f(),b=c.width,e.setAttribute("viewBox","0 0 "+c.width+" "+c.height),o.setAttribute("d",c.track),d.setAttribute("d",c.closure),v?.setAttribute("cx",String(c.left)),w?.setAttribute("cx",String(c.right)),v?.setAttribute("r",String(c.endpointRadius)),w?.setAttribute("r",String(c.endpointRadius)),!0):(f(),!1)}function S(){return C(i.getBoundingClientRect().width)}let T=typeof ResizeObserver=="function"?new ResizeObserver(([a])=>{x.aborted||C(a.contentRect.width)}):null;T?T.observe(i):window.addEventListener("resize",S,{signal:x});let W=typeof MutationObserver=="function"?new MutationObserver(()=>{x.aborted||(i.hidden?f():S())}):null;W?.observe(i,{attributes:!0,attributeFilter:["hidden"]}),S();function f(a=y){if(!(!a||y!==a)){y=null,clearTimeout(a.timer),a.mutations?.disconnect(),a.intersection?.disconnect();for(let c of a.animations)c.cancel();a.group.remove()}}function _(a){if(a.target!==t||a.detail!=null||(f(),o.parentElement!==e||d.parentElement!==e||!at(e,t,i)||!S()))return;let c=o.getAttribute("d");if(!c)return;let p;try{p=o.getTotalLength()}catch{return}if(!Number.isFinite(p)||p<2)return;let g=V("g",{"data-pair-pulse-effect":"","aria-hidden":"true",focusable:"false","pointer-events":"none"}),r={group:g,animations:[],mutations:null,intersection:null,timer:0};y=r,e.append(g);let k=L.matches||n.matches||typeof g.animate!="function",B=n.matches?"currentColor":"#cf577b",q=()=>{let l=o.getPointAtLength(p*.54);g.append(V("circle",{cx:l.x,cy:l.y,r:1.65,fill:B,opacity:.9})),r.timer=setTimeout(()=>f(r),185)};try{if(k)q();else{let l=!!e.closest('[data-mood-tone="dark"]'),U=Math.floor(Math.random()*(Z.length-(A<0?0:1)));A=U>=A&&A>=0?U+1:U;let Q=Z[A],$=s=>l?s.dark:s.light,[ft,lt]=$(Q);g.setAttribute("data-pair-pulse-tone",Q.id);let K=b>=96?810:780,tt=(s,h,z,F,N)=>{let m=V("path",{d:c,fill:"none",stroke:z,"stroke-width":s,"stroke-linecap":"butt","stroke-linejoin":"round","stroke-dasharray":h+" "+(p+h+2)});m.style.opacity="0",g.append(m),r.animations.push(m.animate([{strokeDashoffset:h+"px",opacity:0,offset:0},{strokeDashoffset:h-(p+h)*.11+"px",opacity:F,offset:.11},{strokeDashoffset:h-(p+h)*.87+"px",opacity:F,offset:.87},{strokeDashoffset:-p+"px",opacity:0,offset:1}],{duration:K,delay:N,easing:"linear",fill:"both"}))},et=Math.max(5.5,Math.min(28,p*.19));tt(3.28,et,ft,.99,0),tt(1.54,et*.72,lt,.99,12);let I=b<30,nt=I?10:b<85?11:12,P=Z.slice();for(let s=P.length-1;s>0;s--){let h=Math.floor(Math.random()*(s+1));[P[s],P[h]]=[P[h],P[s]]}for(let s=0;s<nt;s++){let h=.2+(s+.24+.44*Math.random())/nt*.74,z=o.getPointAtLength(p*h),F=(I?.71:.85)+Math.random()*(I?.33:.56),N=.48,m=F+N/2+1.05,X=G(z.x,m,b-m),j=G(z.y,m,J-m),ut=(s%2?1:-1)*(1.35+Math.random()*(I?2.1:5.7)),dt=(s%4===2||j-m<2.7?1:-1)*(2.75+Math.random()*4.5),ht=G(ut,m-X,b-m-X),mt=G(dt,m-j,J-m-j),Y=it=>"translate("+ht*it+"px, "+mt*it+"px)",ot=Math.round(K*h-28+Math.random()*18),pt=Math.min((I?119:153)+Math.round(Math.random()*64),K+16-ot),rt=P[s%P.length],[bt,,gt]=$(rt),H=V("circle",{"data-pair-pulse-particle":rt.id,cx:X,cy:j,r:F,fill:gt,stroke:bt,"stroke-width":N});H.style.transformBox="fill-box",H.style.transformOrigin="center",H.style.opacity="0",g.append(H),r.animations.push(H.animate([{opacity:0,transform:"scale(.42)",offset:0},{opacity:1,transform:Y(.24)+" scale(1)",offset:.24},{opacity:.82,transform:Y(.6)+" scale(.84)",offset:.59},{opacity:0,transform:Y(1)+" scale(.32)",offset:1}],{duration:pt,delay:ot,easing:"ease-out",fill:"both"}))}Promise.allSettled(r.animations.map(s=>s.finished)).then(()=>f(r)),r.timer=setTimeout(()=>f(r),1060)}}catch{for(let l of r.animations.splice(0))l.cancel();g.replaceChildren();try{q()}catch{f(r);return}}let ct=()=>{y===r&&(!i.contains(e)||o.parentElement!==e||d.parentElement!==e||!at(e,t,i))&&f(r)};if(typeof MutationObserver=="function"){r.mutations=new MutationObserver(ct),r.mutations.observe(e,{childList:!0,attributes:!0,attributeFilter:["hidden","style","class"]});for(let l=i;l&&(r.mutations.observe(l,{childList:!0,attributes:!0,attributeFilter:["hidden","inert","style","class"]}),l!==t);l=l.parentElement);}typeof IntersectionObserver=="function"&&(r.intersection=new IntersectionObserver(([l])=>{y===r&&!l.isIntersecting&&f(r)}),r.intersection.observe(e))}function R(){D.get(t)===R&&(O.abort(),T?.disconnect(),W?.disconnect(),L.removeEventListener?.("change",M),n.removeEventListener?.("change",M),f(),D.delete(t))}function M(){f()}return t.addEventListener(yt,_,{signal:x}),document.addEventListener("visibilitychange",()=>{document.hidden&&f()},{signal:x}),window.addEventListener("pagehide",M,{signal:x}),L.addEventListener?.("change",M),n.addEventListener?.("change",M),D.set(t,R),R}st();})();
/* End generated pair heartbeat motion. */
