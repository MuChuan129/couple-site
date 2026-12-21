'use strict';

const { randomUUID } = require('node:crypto');

const MAX_SLOTS=24;
const ACTIONS=new Set(['renameTheme','toggleTheme','reorderThemes','createSlot','updateSlot','deleteSlot','reorderSlots']);

// Source order: the slot nearest 12 o'clock, then clockwise, for each supplied wheel.
// verified = readable reference/clip; completed = naturally finished from a visible fragment;
// adapted = voluntary safer activity in the same slot, not claimed as original wording.
const SEED=[
  ["neon","惩罚男友大作战",[
    ["给我买个小蛋糕"],
    ["给我买一只口红"],
    ["请我吃一顿烧烤"],
    ["给我买一个散粉"],
    ["给我捶背10分钟"],
    ["两个人愿意就牵着手散步一百米。不方便走路，就一起坐一会儿。","adapted"],
    ["送对方一张写着「100分心意」的手绘卡，不用付款或转账。","adapted"],
    ["写500字检讨书"],
    ["在纸上添十根歪歪的毛，再画一只搞怪的毛绒小怪。","adapted"],
    ["倒一杯热水吹凉"],
    ["面壁思过10分钟"],
    ["给我买个手机壳"],
    ["学青蛙呱呱叫三声，不用跳，逗笑对方就好。","adapted"],
    ["给我买鸭脖吃"],
    ["请我吃一顿火锅"],
    ["买一杯奶茶"],
    ["双方都愿意的话，轻轻击掌十下；也可以隔空比划。","adapted"],
    ["今天吃饭可以试试用勺子，不方便就照常吃。","adapted"],
    ["陪我做一次美甲"],
    ["今晚由抽中的人选一个双方都同意的小活动，另一方随时可以换题。","adapted"],
  ]],
  ["castle","女友心事悄悄话",[
    ["有多喜欢我？"],
    ["对我有没有结婚的想法？"],
    ["跟我在一起最喜欢做的事情是什么？","completed"],
    ["最近有没有什么事情让你想和我慢慢聊？","completed"],
    ["最喜欢的我们之间的回忆是什么？","completed"],
    ["有没有内心想实践的小愿望，想不想和我一起实现？","completed"],
    ["愿不愿意陪我一起看电影？我们可以各选一部。","completed"],
    ["对我说的哪些话比较敏感，希望我下次怎么说比较好？","completed"],
    ["喜欢我对你说什么？"],
    ["愿不愿意跟我有更新鲜的共同体验，比如试一种新的约会方式？","completed"],
    ["愿不愿意在不同的地方约会？说一个想去的地方。","completed"],
    ["有没有想过用其他的方式告诉我，你喜欢和我待在一起？","completed"],
    ["是否愿意因为我尝试一些以前没做过的事？比如一起学个新动作。","completed"],
    ["最喜欢我亲吻你哪里？"],
    ["喜欢我抚摸你的脸颊吗？"],
    ["愿不愿意一直跟我在一起，慢慢实现我们的计划？","completed"],
    ["喜不喜欢伴随着音乐？"],
    ["自己有没有偷偷做过不想让对方提前知道的小惊喜？","completed"],
    ["想不想扮演某个角色？"],
    ["感觉自己哪个地方最怕痒？说出来就好，不用试。","completed"],
  ]],
  ["dream","情侣小冒险",[
    ["把饼干托在手里，给对方演一段夸张的饼干广告，别叼在嘴里。","adapted"],
    ["像一只猫一样朝对方撒个娇，例如喵一声；如果两人都愿意，可以轻轻贴一下肩膀。","completed"],
    ["选一首歌，让对方在歌曲里挑喜欢的一句跟唱。","completed"],
    ["让对方当模特，摆出一个随机的小姿势，另一半来猜。","completed"],
    ["两人把枕头当队旗，来一轮猜拳。输的人摆个好笑的姿势，不挥打。","adapted"],
    ["双方都愿意就把被子松松披在肩上数十秒，不遮脸也不限制动作。","adapted"],
    ["从背后抱住对方"],
    ["让对方拿着枕头跳舞给你看，十几秒就好。","completed"],
    ["给对方脸上贴上一张小贴纸，先问对方愿不愿意，也可以贴在自己袖子上。","completed"],
    ["先让对方喝一口水，自己给这杯水起一个好笑的名字。","completed"],
    ["两个人都愿意的话，在对方手掌心用指尖画个小图，让对方猜。可以举手跳过。","adapted"],
    ["离开身体，在空气里比划轻轻挠痒痒的动作，请对方猜比划的是什么。","adapted"],
    ["先问对方同不同意，再轻轻碰一下肩膀；也可以隔空挥手。","adapted"],
    ["让对方冲自己抛个媚眼"],
    ["接下来的一分钟，由对方选一段小表演：讲笑话、哼首歌，或比一个手势。","completed"],
    ["用手传一张纸片，约好不说话，看能不能默契接住。不要把纸放进嘴里。","adapted"],
    ["对对方撒个娇卖个萌"],
    ["隔空用鼻尖画一颗爱心，请对方猜你画的方向，不往脸上夹物品。","adapted"],
    ["双方都愿意的话，坐好后让对方轻轻捧一下自己的脸，互相微笑。","completed"],
    ["先问对方愿不愿意，再靠近说句悄悄话，不搂住脖子。","adapted"],
  ]],
  ["mint","情侣闹翻天",[
    ["模仿电影中的动作"],
    ["先把水喝完，再深情地看着对方十秒；笑了也算过关。","adapted"],
    ["用口红在纸上写下对方的名字，再画一个你们才懂的记号。","adapted"],
    ["把一点奶油放在甜点上送给对方；不吃甜食就用空勺演一下。","adapted"],
    ["亲吻对方的耳朵"],
    ["拿毛绒玩具向对方招手。对方愿意的话，可以轻碰一下手背。","adapted"],
    ["双方愿意就轻轻握住对方的双手十秒，随时都可以松开。","adapted"],
    ["请对方自愿闭一下眼睛，猜猜你发出了什么声音，不蒙眼、不绑布条。","adapted"],
    ["对对方说一些自己感受很深的话，可以从最近一个小瞬间说起。","completed"],
    ["说出自己怕痒的地方让对方亲吻"],
    ["播放一首音乐继续转"],
    ["角色互换，用对方的语气说一句你们熟悉的口头禅。","completed"],
    ["说一些让对方脸红的话"],
    ["给对方跳一支舞"],
    ["亲吻对方的后背"],
    ["跪着深情的看着对方"],
    ["并排坐好，双方都愿意就轻轻靠肩三十秒，不压住对方。","adapted"],
    ["亲吻对方的肚子"],
    ["贴贴对方的脸颊"],
    ["温柔的抚摸对方的脸颊"],
  ]],
];

function refused(error,status=400,code) { throw Object.assign(new Error(error),{status,...(code?{code}:{})}); }
function must(ok,error,status,code){if(!ok)refused(error,status,code);}
function conflict(){refused('内容刚被更新了，请刷新后重试。',409,'couple-wheel-conflict');}
function record(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function plain(v,limit,label,multiline=false){
  must(typeof v==='string'&&v.length<=limit*4,label+'需要 1–'+limit+' 个字。');
  const s=v.replace(/\r\n?/g,'\n').trim().normalize('NFC');
  const visible=s.replace(multiline?/[\n\t\u200d]/g:/\u200d/g,'');
  must(s&&[...s].length<=limit&&!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(visible),label+'需要 1–'+limit+' 个可见文字。');
  return s;
}

module.exports=function createCoupleWheel(db,transaction,{id=randomUUID}={}){
  db.exec(`
    CREATE TABLE IF NOT EXISTS couple_wheel_themes (
      id TEXT PRIMARY KEY CHECK(id IN ('neon','castle','dream','mint')),
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),
      sort_order INTEGER NOT NULL,
      slots_json TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 0
    );
  `);
  const insert=db.prepare('INSERT INTO couple_wheel_themes(id,name,sort_order,slots_json) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING');
  const all=db.prepare('SELECT id,name,enabled,sort_order,slots_json,version FROM couple_wheel_themes ORDER BY sort_order,id');
  const find=db.prepare('SELECT id,name,enabled,sort_order,slots_json,version FROM couple_wheel_themes WHERE id=?');
  const setTheme=db.prepare('UPDATE couple_wheel_themes SET name=?,enabled=?,slots_json=?,version=version+1 WHERE id=? AND version=?');
  const setRank=db.prepare('UPDATE couple_wheel_themes SET sort_order=?,version=version+1 WHERE id=? AND version=?');
  transaction(()=>{
    SEED.forEach(([theme,name,entries],index)=>{
      const slots=entries.map(([fullText,source='verified'],i)=>({
        id:theme+'-'+String(i+1).padStart(2,'0'),fullText,source
      }));
      insert.run(theme,name,index,JSON.stringify(slots));
    });
  });
  function read(admin=false){
    const themes=all.all().map(row=>{
      const slots=JSON.parse(row.slots_json).map(({id,fullText,source})=>({id,fullText,...(admin?{source}:{})}));
      const entry={id:row.id,name:row.name,enabled:Boolean(row.enabled),slots};
      return admin?{...entry,version:row.version}:entry;
    });
    return {themes:admin?themes:themes.filter(t=>t.enabled&&t.slots.length)};
  }
  function reorder(body){
    const rows=all.all(), items=body.themes;
    must(Array.isArray(items)&&items.length===rows.length&&items.every(i=>record(i)&&typeof i.id==='string')&&
      new Set(items.map(i=>i.id)).size===items.length,'需要按顺序提供全部主题。');
    const byId=new Map(rows.map(r=>[r.id,r]));
    for(const item of items){
      must(byId.has(item.id),'找不到这个主题。',404);
      if(byId.get(item.id).version!==item.version)conflict();
    }
    items.forEach((item,i)=>{
      const row=byId.get(item.id);
      if(row.sort_order!==i && !setRank.run(i,row.id,row.version).changes)conflict();
    });
  }
  function oneTheme(body){
    must(typeof body.themeId==='string'&&body.themeId.length<=32,'需要提供转盘主题。');
    const row=find.get(body.themeId);
    must(row,'找不到这个主题。',404);
    if(row.version!==body.version)conflict();
    const original=JSON.parse(row.slots_json);
    let slots=original.slice(),name=row.name,enabled=row.enabled;
    if(body.action==='renameTheme')name=plain(body.name,24,'主题名称');
    if(body.action==='toggleTheme'){
      must(typeof body.enabled==='boolean','请选择是否在前台显示主题。');
      enabled=Number(body.enabled);
    }
    if(body.action==='createSlot'||body.action==='updateSlot'){
      const fullText=plain(body.fullText,160,'转盘内容',true);
      // Older clients may repeat the same literal, never submit a second caption.
      must(!Object.hasOwn(body,'shortLabel')||body.shortLabel===body.fullText,'转盘只使用同一份内容，不再另存标签。');
      if(body.action==='createSlot'){
        must(slots.length<MAX_SLOTS,'一个转盘最多 24 项。');
        slots.push({id:id(),fullText,source:'custom'});
      }else{
        const index=slots.findIndex(s=>s.id===body.slotId);
        must(index>=0,'找不到这个转盘项。',404);
        const old=slots[index];
        // Keep any legacy stored fields, but do not use them for display or new writes.
        if(fullText!==old.fullText)slots[index]={...old,fullText,source:'custom'};
      }
    }
    if(body.action==='deleteSlot'){
      const index=slots.findIndex(s=>s.id===body.slotId);
      must(index>=0,'找不到这个转盘项。',404);
      slots.splice(index,1);
    }
    if(body.action==='reorderSlots'){
      const ids=body.slotIds,byId=new Map(slots.map(s=>[s.id,s]));
      must(Array.isArray(ids)&&ids.length===slots.length&&new Set(ids).size===slots.length&&
        ids.every(id=>byId.has(id)),'需要按顺序提供当前主题的全部转盘项。');
      slots=ids.map(id=>byId.get(id));
    }
    const next=JSON.stringify(slots);
    if((name!==row.name||enabled!==row.enabled||next!==row.slots_json)&&
      !setTheme.run(name,enabled,next,row.id,row.version).changes)conflict();
  }
  return Object.freeze({
    player:()=>read(),
    defaults:()=>({themes:SEED.map(([id,name,entries])=>({id,name,enabled:true,
      slots:entries.map(([fullText],i)=>({id:id+'-'+String(i+1).padStart(2,'0'),fullText}))}))}),
    admin:()=>read(true),
    change(body){
      must(record(body)&&ACTIONS.has(body.action),'无法识别这个转盘操作。');
      let snapshot;
      transaction(()=>{
        if(body.action==='reorderThemes')reorder(body);
        else oneTheme(body);
        snapshot=read(true);
      });
      return snapshot;
    }
  });
};
