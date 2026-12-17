'use strict';
const Together = (() => {
  const titles = {pair:'邀请另一半', period:'姨妈助手', place:'点亮旅行地', sign:'我们的星座运势', presence:'近 3 天 · 站内活动'};
  const signs = '白羊 金牛 双子 巨蟹 狮子 处女 天秤 天蝎 射手 摩羯 水瓶 双鱼'.split(' ').map(s => s+'座');
  const dialog = document.querySelector('#dailyDialog');
  const body = dialog.querySelector('#dailyBody');
  let data, tool, started = false, busy = false, revision = 0, editing = '', lastPulse = 0;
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
      '<p>你们可以一起使用弹幕、'+(document.documentElement.dataset.travelChecklist==='ready'?'出行清单':'星座')+'和日常记录。经期分享由女方本人开启，在线记录需双方开启。</p></div>'+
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
  function logRows(records,readonly=false) {
    if (!records.length) return '<p>还没有经期记录。</p>';
    return records.map((row,index) => `<div class="line"><b>${row.start} 至 ${row.end || '今天'}</b>
      · ${days(row.end||localDay(),row.start)+1} 天${row.end?'':'（进行中）'}
      <small>${esc(row.note)}</small>${records[index+1] ? '<small>与上一次开始相隔 '+days(row.start,records[index+1].start)+' 天</small>' : ''}${readonly?'':button('edit',row.end?'编辑':'编辑 / 记录结束',row.id)+' '+button('removePeriod','删除',row.id,'link danger')}</div>`).join('');
  }
  let monthDelta = 0;
  // Estimate the next start from recorded intervals only, not a fertility forecast.
  function nextStart(records) {
    if (records.length < 3 || !records[0].end) return '';
    const intervals = records.slice(1,7).map((row,i) => days(records[i].start,row.start));
    const interval = Math.round(intervals.reduce((sum,v)=>sum+v,0) / intervals.length);
    const day = new Date(Date.parse(records[0].start) + interval*86400000).toISOString().slice(0,10);
    return day > records[0].end && day >= localDay() ? day : '';
  }
  function cycleCalendar(records) {
    const estimate=nextStart(records);
    const today = localDay(), date = new Date(today+'T12:00:00');
    date.setDate(1); date.setMonth(date.getMonth()+monthDelta);
    const year=date.getFullYear(), month=date.getMonth()+1;
    const first=(date.getDay()+6)%7, count=new Date(year,month,0).getDate();
    const prefix=year+'-'+String(month).padStart(2,'0')+'-';
    const headers='一 二 三 四 五 六 日'.split(' ');
    const cells=Array.from({length:first+count},(_,i)=>{
      if(i<first) return '<span aria-hidden="true"></span>';
      const day=i-first+1, iso=prefix+String(day).padStart(2,'0'),
        recorded=records.some(row=>iso>=row.start && iso<=(row.end||today));
      const label=month+'月'+day+'日'+(recorded?'，经期记录':iso===estimate?'，估算开始日期':'');
      const tile=iso>today ? day : '<button type="button" aria-pressed="false" data-action="cycleDay" data-value="'+iso+'" aria-label="'+label+'">'+day+'</button>';
      return '<time datetime="'+iso+'" class="tool-cal-day'+(recorded?' recorded':iso===estimate?' estimated':'')+'"'+(iso===today?' aria-current="date"':'')+' aria-label="'+label+'">'+tile+'</time>';
    }).join('');
    return '<section class="well rose tool-calendar"><div class="inline">'+button('cycleMonth','上个月','-1',quiet)+
      '<h3 tabindex="-1" id="cycleMonthTitle" aria-live="polite">'+year+'年'+month+'月</h3>'+
      button('cycleMonth','下个月','1',quiet)+'</div><div class="tool-cal-grid">'+
      headers.map(s=>'<small aria-hidden="true">'+s+'</small>').join('')+cells+'</div>'+
      '<div id="cycleSelection" role="status" hidden></div>'+
      button('cycleToday','回今天','',quiet)+
      '<small>实色为已记录的经期。'+(estimate ? '虚线为估算开始日：'+estimate+'，按近期平均间隔推算，仅供记录参考，不用于避孕。' : '记录三次完整经期后可估算下次开始日。')+'</small></section>';
  }
  function readonlyPeriod() {
    const {periodAccess,pairEligibility,shared}=data;
    if(periodAccess!=='read'){
      return '<section class="well tool-period-readonly"><h3>先完善个人资料</h3><p>填写后，女方可以记自己的经期；男方只能查看对方主动分享的内容。</p>'+
        button('profile','打开个人资料','',quiet)+'</section>';
    }
    if(pairEligibility==='active' && Array.isArray(shared)){
      return '<section class="well tool-period-readonly"><h3>对方分享的经期 · 只读</h3><p>这些记录由对方主动分享，只有对方可以修改或撤回。</p>'+
        logRows(shared,true)+'</section>';
    }
    return '<section class="well tool-period-readonly"><h3>经期记录 · 只读</h3><p>只有女方主动分享后，你才能查看她的记录；你无法添加或修改。</p></section>';
  }
  function period() {
    if(data.periodAccess!=='write')return readonlyPeriod();
    const {periods,shared,sharing,partner} = data;
    const latest = periods[0], entry = periods.find(row => row.id===editing);
    const today = localDay();
    const cycle = periods.length>1 ? `上次周期 ${days(latest.start,periods[1].start)} 天` : '记录两次开始日期后显示周期间隔';
    const status = latest ? (latest.end ? `上次经期共 ${days(latest.end,latest.start)+1} 天` : `本次经期第 ${days(today,latest.start)+1} 天`) : '从第一条记录开始';
    return `${cycleCalendar(periods)}<div class="well rose"><h3>${status}</h3><p>${cycle} · 仅作记录</p>
      ${latest && !latest.end && !entry ? button('finish','今天结束',latest.id,quiet):''}</div>
      <form class="space-event-form" data-action="period">
        <h3>${entry?'编辑经期':'记录经期'}</h3>
        <input type="hidden" name="id" value="${entry?.id||''}">
        <div class="two"><label>开始日期<input type="date" name="start" required max="${today}" value="${entry?.start||today}"></label>
        <label>结束日期（可留空）<input type="date" name="end" max="${today}" value="${entry?.end||''}"></label></div>
        <label>备注（选填）<input name="note" maxlength="200" value="${esc(entry?.note||'')}" placeholder="记下今天的感受"></label>
        <small>${sharing && partner ? '所有日期和备注已分享给 '+name(partner) : '仅自己可见'}</small>
        ${submit(entry?'保存修改':'保存记录')}${entry?button('edit','取消编辑'):''}
      </form>
      <div class="inline">${partner && (partner.active || sharing) ? button('share',sharing?'撤回全部分享':'分享给 '+name(partner),sharing?'off':'on',quiet) : '<p>有另一半后可选择分享。</p>'}</div>
      
      <div><h3>经期历史（${periods.length}）</h3>${logRows(periods)}</div>`;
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
  // Local schematic rather than an external geocoder: travel notes never leave this page.
  // [grid row, column, abbreviation, province-level name, common city aliases]
  const regions = [
    [1,9,'黑','黑龙江','哈尔滨 齐齐哈尔 大庆 漠河 牡丹江 佳木斯'],
    [2,8,'蒙','内蒙古','呼和浩特 包头 呼伦贝尔 鄂尔多斯 赤峰 满洲里'],
    [2,9,'吉','吉林','长春 延边 白山 长白山'],
    [3,1,'新','新疆','乌鲁木齐 喀什 伊犁 阿勒泰 伊宁 吐鲁番 库尔勒 克拉玛依'],
    [3,3,'甘','甘肃','兰州 天水 张掖 敦煌 酒泉 嘉峪关'],
    [3,4,'宁','宁夏','银川 中卫 石嘴山 吴忠 固原'],
    [3,6,'京','北京',''],[3,7,'津','天津',''],
    [3,8,'辽','辽宁','沈阳 大连 鞍山 丹东 盘锦 锦州 本溪'],
    [4,2,'青','青海','西宁 格尔木 海西 玉树'],
    [4,4,'陕','陕西','西安 宝鸡 咸阳 渭南 延安 汉中 榆林 安康'],
    [4,5,'晋','山西','太原 大同 晋中 运城 临汾 平遥 忻州 长治'],
    [4,6,'冀','河北','石家庄 保定 唐山 秦皇岛 邯郸 张家口 承德 沧州 廊坊 邢台 衡水'],
    [4,7,'鲁','山东','济南 青岛 济宁 烟台 淄博 枣庄 东营 潍坊 泰安 威海 日照 临沂 德州 聊城 滨州 菏泽'],
    [5,1,'藏','西藏','拉萨 日喀则 林芝 那曲 阿里'],
    [5,3,'川','四川','成都 乐山 绵阳 宜宾 眉山 泸州 自贡 广元 攀枝花 南充 甘孜 阿坝 九寨沟'],
    [5,4,'渝','重庆',''],[5,5,'豫','河南','郑州 开封 洛阳 平顶山 安阳 鹤壁 新乡 焦作 濮阳 许昌 漯河 三门峡 南阳 商丘 信阳 周口 驻马店 济源'],
    [5,6,'皖','安徽','合肥 芜湖 蚌埠 淮南 马鞍山 淮北 铜陵 安庆 黄山 滁州 阜阳 宿州 六安 亳州 池州 宣城'],
    [5,7,'苏','江苏','南京 无锡 徐州 常州 苏州 南通 连云港 淮安 盐城 扬州 镇江 泰州 宿迁'],
    [5,8,'沪','上海',''],
    [6,3,'贵','贵州','贵阳 遵义 安顺 黔东南 毕节 铜仁 六盘水'],
    [6,5,'鄂','湖北','武汉 宜昌 襄阳 恩施 荆州 十堰 黄石 荆门 孝感 黄冈'],
    [6,6,'赣','江西','南昌 九江 景德镇 上饶 赣州 吉安 宜春 婺源 萍乡 鹰潭'],
    [6,7,'浙','浙江','杭州 宁波 温州 嘉兴 湖州 绍兴 金华 衢州 舟山 台州 丽水 义乌'],
    [7,2,'云','云南','昆明 大理 丽江 西双版纳 景洪 腾冲 香格里拉 红河 德宏 曲靖 普洱 玉溪'],
    [7,4,'桂','广西','南宁 桂林 阳朔 柳州 北海 崇左 玉林 防城港 梧州'],
    [7,5,'湘','湖南','长沙 株洲 湘潭 衡阳 岳阳 张家界 常德 湘西 郴州 邵阳 怀化'],
    [7,7,'闽','福建','福州 厦门 泉州 漳州 莆田 三明 南平 龙岩 宁德 武夷山'],
    [7,9,'台','台湾','台北 台中 台南 高雄 花莲 新北'],
    [8,5,'粤','广东','广州 深圳 珠海 汕头 佛山 韶关 湛江 肇庆 江门 茂名 惠州 梅州 汕尾 河源 阳江 清远 东莞 中山 潮州 揭阳 云浮'],
    [8,6,'澳','澳门',''],[8,7,'港','香港',''],[9,4,'琼','海南','海口 三亚 儋州 琼海 万宁 陵水 文昌']
  ];
  const regionLookup = new Map(regions.flatMap(([, , ,name,aliases])=>
    [name,...aliases.split(' ').filter(Boolean)].map(key=>[key,name])));
  function regionFor(place) {
    const city=place.trim().replace(/市$/,'');
    const region=regionLookup.get(city);
    if (region) return region;
    // A province prefix also works for small towns and landmarks, e.g. 云南 · 洱海.
    return regions.find(([, , ,name])=>city.startsWith(name) && /^(省|市|自治区|特别行政区|壮族自治区|回族自治区|维吾尔自治区|[ ·/])/.test(city.slice(name.length)))?.[3] || '';
  }
  function travelMap(places) {
    const cities = [...new Set(places.map(p=>p.city))];
    const visited = new Set(cities.map(regionFor).filter(Boolean));
    const unknown = cities.filter(city=>!regionFor(city)).length;
    return '<section class="tool-map" aria-label="点亮旅行地，省级地区示意图">'+
      '<h3 class="tool-map-summary"><span>已点亮 '+visited.size+' 个省级地区</span><span>'+cities.length+' 个地方</span><span>'+places.length+' 次出行</span></h3>'+
      '<div class="tool-provinces">'+regions.map(([row,col,label,name])=>{
        const lit=visited.has(name);
        return '<button type="button" class="tool-province'+(lit?' lit':'')+'" style="grid-area:'+row+' / '+col+
          '" data-action="region" data-value="'+name+'" aria-label="'+name+(lit?'，筛选足迹':'，尚未点亮')+'" title="'+name+
          '" aria-pressed="false"'+(lit?'':' disabled')+'>'+label+'</button>';
      }).join('')+'</div>'+
      '<p class="tool-map-note" role="status">点亮的地区可以筛选下方足迹。</p>'+
      '<small>方格位置仅作示意。'+(unknown?unknown+' 个地点尚未匹配，仍保留在时间线。':'')+
      '小镇或景点可填写“云南 · 洱海”这样的地名。</small></section>';
  }
  function albumDates() {
    if(typeof space==='undefined' || !space.photos?.length) return '';
    return '<details><summary>从相册选日期</summary><p>仅带入照片的上传日期，不读取定位。请核对实际到访日期。</p>'+
      '<label>相册照片<select id="travelPhoto"><option value="">选择照片</option>'+
      space.photos.map((photo,index)=>{
        const stamp=new Date(photo.createdAt);
        if(!Number.isFinite(+stamp)) return '';
        const day=new Date(+stamp-stamp.getTimezoneOffset()*60000).toISOString().slice(0,10);
        return '<option value="'+day+'">'+day+' · '+esc(photo.name||'照片 '+(index+1))+'</option>';
      }).join('')+'</select></label></details>';
  }
  function travelReport(places) {
    if (!places.length) return '';
    const counts=new Map();
    for (const item of places) counts.set(item.city,(counts.get(item.city)||0)+1);
    const favorite=[...counts].sort((a,b)=>b[1]-a[1])[0];
    const first=places[places.length-1], latest=places[0];
    return '<details class="well"><summary>足迹报告 · 共 '+new Set(places.map(p=>p.visited)).size+' 个出行日</summary>'+
      '<p>最早一站：'+first.visited+' · '+esc(first.city)+'</p>'+
      (places.length>1 ? '<p>最近一站：'+latest.visited+' · '+esc(latest.city)+'</p>' : '')+
      (favorite[1]>1 ? '<p>常去的地方：'+esc(favorite[0])+' · '+favorite[1]+' 次</p>' : '')+'</details>';
  }
  function place() {
    const {places,partner} = data;
    const today = localDay();
    return `${travelMap(places)}
      ${route(places)}
      ${travelReport(places)}
      <form class="space-event-form" data-action="place">
        ${albumDates()}
        <div class="two"><label>旅行地<input name="city" placeholder="例如，大理" maxlength="40" required></label>
        <label>到访日期<input name="visited" type="date" value="${today}" max="${today}" required></label></div>
        <label>旅行手记（选填）<input name="note" maxlength="200" placeholder="记住那天的风景"></label>
        <small>${partner?.active?'这次足迹将与 '+name(partner)+' 共享。':'这次足迹仅自己可见，建立关联后新增的足迹会与另一半共享。'}</small>
        ${submit('点亮这一站')}
      </form>
      <div class="inline"><h3>旅行时间线</h3></div>
      ${places.length?'<label class="space-event-form">搜索旅行地<input type="search" id="placeSearch" placeholder="输入省份、城市或旅行手记" autocomplete="off"></label><p id="placeSearchStatus" role="status" hidden></p>':''}
      <div>${places.map(p=>`<div class="line" data-place-row data-region="${regionFor(p.city)}"><div class="inline"><b>${esc(p.city)}</b>${p.mine?button('removePlace','删除',p.id,'link danger'):''}</div>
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
  const facets=['爱情','财运','事业','健康'];
  const ratings=(day,sign)=>facets.map((_,index)=>{
    let hash = 2166136261;
    for (const char of [day,sign,index].join(':')) hash = Math.imul(hash ^ char.charCodeAt(0),16777619);
    return 6 + ((hash ^ (hash>>>16))>>>0)%5;
  });
  const facetsText = [
    '把一句“辛苦啦”换成一个具体的小举动。带上一杯喜欢的饮料，或提前留一把伞，比猜测对方的心思更有用。',
    '把想去的地方和愿意花的时间一起写下来。也许最喜欢的那份浪漫，恰好是绕路去看一场免费的晚霞。',
    '先给手边最难开始的事情留出十分钟。等忙完，记得跟对方分享一个今天终于想通的小细节。',
    '忙里偷闲也值得认真安排。晚饭后关掉一会儿消息提醒，慢慢散一段步，交换今天看到的有趣小事。'
  ];
  function comparison(n,sign,otherSign,partner) {
    const columns = [];
    if (Number.isInteger(sign)) columns.push({title:'我',values:ratings(n,sign)});
    if (partner && Number.isInteger(otherSign)) columns.push({title:esc(partner.name),values:ratings(n,otherSign)});
    if (!columns.length) return '<section class="well tool-compare"><h3>今天的星运</h3><p>选好星座，就能看到总分和爱情、财运、事业、健康四项娱乐评分。</p></section>';
    const total = values=>Math.round(values.reduce((a,b)=>a+b,0)*2.5);
    const cells = format => columns.map(format).join('');
    return `<section class="well tool-compare"><h3>${columns.length===2?'今日星运对照':'今天的星运'}</h3>
      <table class="tool-scores"><caption>每日娱乐评分 · 总分 100，单项满分 10</caption>
        <thead><tr><th scope="col">项目</th>${cells(c=>'<th scope="col">'+c.title+'</th>')}</tr></thead>
        <tbody><tr><th scope="row">总分</th>${cells(c=>'<td>'+total(c.values)+'</td>')}</tr>
          ${facets.map((label,i)=>'<tr><th scope="row">'+label+'</th>'+cells(c=>'<td style="--score:'+c.values[i]*10+'%">'+c.values[i]+'</td>')+'</tr>').join('')}
        </tbody>
      </table></section>`;
  }
  function stars() {
    const {sign,otherSign,partner} = data;
    const today = localDay(), n = Date.parse(today)/86400000;
    const reading = (who,s) => {
      const i = (n+s*5)%12, values=ratings(n,s), focus=values.indexOf(Math.max(...values));
      return `<div class="stars">${today} · ${who}
        <svg viewBox="0 0 160 90" aria-hidden="true">
          <path stroke="currentColor" fill="none" d="M14 40 54 18 88 51 125 20 145 60"/>
          ${[[14,40],[54,18],[88,51],[125,20],[145,60]].map(([x,y])=>`<circle cx="${x}" cy="${y}" fill="currentColor" r="3"/>`).join('')}
        </svg><h3>${signs[s]} · ${moods[i]}</h3><p>${readings[i]}</p><p><b>${facets[focus]}精评</b> · ${facetsText[focus]}</p></div>`;
    };
    return `<p>每天一则星语 · 本地生成，仅供娱乐</p>
      ${comparison(n,sign,otherSign,partner)}
      ${sign!==null?reading('我',sign):''}
      ${otherSign!==null?reading(esc(partner.name),otherSign):''}
      ${sign!==null && otherSign!==null ? `<div class="well"><h3>今日双人运势 · ${moods[(n+sign+otherSign)%12]}</h3><p>${ideas[(n+sign+otherSign)%ideas.length]}</p></div>` : '<p>与另一半建立关联并分别选好星座，就能看到双人运势。</p>'}
      <form class="space-event-form" data-action="sign"><label>我的星座（另一半可见）
        <select name="sign" required><option value="">请选择星座</option>${signs.map((s,i)=>`<option value="${i}" ${i===sign?'selected':''}>${s}</option>`).join('')}</select></label>
        ${submit('保存星座')}</form>`;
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
    $('#placeHint').textContent = data.cityCount?'地图 · '+data.cityCount+' 个地方':'地图与足迹';
    $('#signHint').textContent = data.sign===null?'选星座看评分':signs[data.sign]+(Number.isInteger(data.otherSign)?' · 双人对照':' · 今日评分');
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
    body.innerHTML=({pair:pairing,period,place,sign:stars,presence})[tool]();
    const trail = body.querySelector('.trail');
    if (trail) trail.scrollLeft=trail.scrollWidth;
    Motion.reveal(body);
  }
  function open(key) {
    editing=''; monthDelta=0; tool=key; message('');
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
    const changed = !before || before.pair!==next.pair || before.pairEligibility!==next.pairEligibility || before.periodAccess!==next.periodAccess || before.canPair!==next.canPair || before.partner?.active!==next.partner?.active;
    if (changed || force || body.querySelector('.loading,[data-action=refresh]:only-child') || (tool==='presence' && (next.mutual!==before.mutual || next.enabled!==before.enabled || next.otherEnabled!==before.otherEnabled || next.activityEnabled!==before.activityEnabled || next.activityMutual!==before.activityMutual || next.otherActivityEnabled!==before.otherActivityEnabled)) ||
        (tool==='pair' && JSON.stringify([before.me.username,before.me.name,before.me.publicId,before.partner?.username,before.partner?.name,before.partner?.publicId,before.incoming,before.outgoing])!==JSON.stringify([next.me.username,next.me.name,next.me.publicId,next.partner?.username,next.partner?.name,next.partner?.publicId,next.incoming,next.outgoing])) ||
        (tool==='sign' && next.otherSign!==before.otherSign) ||
        (tool==='period' && (JSON.stringify(before.shared)!==JSON.stringify(next.shared) || before.sharing!==next.sharing)) ||
        (tool==='place' && JSON.stringify(before.places)!==JSON.stringify(next.places))) {
      const form = body.querySelector('form');
      const draft = !force && !changed && form ? new FormData(form) : null;
      const search = body.querySelector('#placeSearch')?.value;
      const region = selectedRegion();
      const openedInfo=tool==='presence'&&body.querySelector('.tool-presence-explainer')?.open;
      const focused=tool==='presence'&&body.contains(document.activeElement)?document.activeElement:null;
      const focusedSwitch=focused?.getAttribute('role')==='switch'?focused.dataset.action:null;
      if (changed) editing='';
      draw();
      if(openedInfo){const details=body.querySelector('.tool-presence-explainer');if(details)details.open=true;}
      if(!force&&focusedSwitch)body.querySelector('button[data-action="'+focusedSwitch+'"]:enabled')?.focus({preventScroll:true});
      if(!force&&focused?.matches('.tool-presence-explainer summary'))body.querySelector('.tool-presence-explainer summary')?.focus({preventScroll:true});
      if (!changed && body.querySelector('#placeSearch')) {
        body.querySelector('#placeSearch').value=search||'';
        if(region) body.querySelector('.tool-province.lit[data-value="'+region+'"]')?.setAttribute('aria-pressed','true');
        filterPlaces(search||'');
      }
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
    removePlace:{title:'删除旅行足迹？',copy:'这次旅行足迹会从旅行记录中移除。此操作不能撤销。',accept:'删除足迹'}
  };
  async function act(trigger,fields) {
    if (busy||!data||!trigger)return;
    const action=fields.action, current=tool, expectedPair=data.pair;
    let prompt=confirms[action];
    if(action==='share'&&fields.on){
      const partner=data.partner;
      if(!partner)return;
      prompt={title:'分享经期记录？',copy:'将过去和之后的经期日期及备注只读分享给 '+partner.name+'（@'+partner.username+'）。你可以随时撤回。',accept:'开启只读分享',variant:'standard'};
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
    editing='';
    if(action==='presence'||action==='activityConsent'||action==='unlink')lastPulse=0;
    if(tool===current)update(next,true);
    else{data=next;summary();}
    if(dialog.open&&current===tool){
      message(({invite:'邀请已发送',accept:'已互为另一半',place:'已点亮旅行地',period:'经期记录已保存',sign:'今日星语已更新',share:fields.on?'已分享':'已撤回分享',removePeriod:'记录已删除',removePlace:'足迹已删除'})[action]||'设置已更新');
      dialog.scrollTop=0;
      const toggled=(action==='presence'||action==='activityConsent')?body.querySelector('button[data-action="'+action+'"]'):null;
      if(toggled){
        toggled.dataset.justSwitched=fields.on?'on':'off';
        toggled.querySelector('.couple-switch-track')?.addEventListener('animationend',()=>delete toggled.dataset.justSwitched,{once:true});
      }
      (toggled&&!toggled.disabled?toggled:$('#dailyTitle')).focus({preventScroll:true});
    }
    if(current!==tool||(data.mutual&&!lastPulse))sync();
  }
  document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>open(b.dataset.tool));
  body.addEventListener('input',e=>{
    if(e.target.id!=='placeSearch') return;
    filterPlaces(e.target.value);
  });
  body.addEventListener('change',e=>{
    if(e.target.id==='visitDay') return updateVisits();
    if(e.target.id==='travelPhoto' && e.target.value) {
      body.querySelector('input[name=visited]').value=e.target.value;
      body.querySelector('input[name=city]').focus();
    }
  });
  const selectedRegion = () => body.querySelector('.tool-province[aria-pressed=true]')?.dataset.value || '';
  function filterPlaces(text) {
    const region=selectedRegion();
    const query=text.trim().toLocaleLowerCase();
    let found=0;
    for(const row of body.querySelectorAll('[data-place-row]')){
      const fields = row.querySelector('b').textContent+' '+row.querySelector('p').textContent+' '+row.dataset.region;
      row.hidden=!!(region && row.dataset.region!==region || query && !fields.toLocaleLowerCase().includes(query));
      if(!row.hidden) found++;
    }
    const note=body.querySelector('.tool-map-note');
    if(note) note.textContent=region ? region+' · '+found+' 次出行，再点一次显示全部地区。' : '点亮的地区可以筛选下方足迹。';
    const status=body.querySelector('#placeSearchStatus');
    if(status){status.hidden=!query;status.textContent=found?'找到 '+found+' 次旅行':'没有找到匹配的旅行。';}
  }
  body.addEventListener('submit',e=>{
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.target));
    if ('sign' in fields) fields.sign=Number(fields.sign);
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
    if(action==='region') {
      const selected=selectedRegion();
      for(const tile of body.querySelectorAll('.tool-province.lit')) {
        tile.setAttribute('aria-pressed',String(tile===btn && selected!==value));
      }
      filterPlaces(body.querySelector('#placeSearch')?.value||'');
      return;
    }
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
    if(action==='cycleStart') {
      const start=body.querySelector('form[data-action=period] [name=start]');
      start.value=value;
      start.focus();
      return;
    }
    if(action==='cycleMonth' || action==='cycleToday') {
      monthDelta=action==='cycleToday'?0:Math.max(-120,Math.min(12,monthDelta+Number(value)));
      const calendar = body.querySelector('.tool-calendar');
      calendar.outerHTML = cycleCalendar(data.periods);
      body.querySelector('[data-action="'+action+'"][data-value="'+value+'"]')?.focus({preventScroll:true});
      return;
    }
    if(action==='edit') { editing=value; message(''); draw(); body.querySelector('[name=start]').focus(); return }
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
    if(data) {data.periods=[];data.shared=null;data.places=[];data.presence=null}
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
