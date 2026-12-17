'use strict';
const {randomUUID}=require('node:crypto');
const INPUTS=new Set(['left','right','jump','guard','crouch','light','heavy','special','kiss']);
const AUTH=250, TICK=1000/60, SEND=50, INVITE=45_000, RECONNECT=15_000, LIVE=1_700, HOLD=750, RESULT=35_000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const check=(cond,status,text)=>{if(!cond)throw fail(status,text);};
const exact=(value,keys)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const idOk=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
const sameUser=(a,b)=>a.userId===b.userId&&a.sessionId===b.sessionId;
const permissions=(status)=>status===403?'配对状态已变化，暂时不能联机':'邀请或对局已失效';

function createArcadeOnline({pairFor,sessionValid,createGame,now=Date.now,startTimers=true}){
  const slots=new Map(), feeds=new Map(), nextInvite=new Map();
  let lastTick=now(), lastCheck=lastTick, lastSend=lastTick, lastKeep=lastTick;
  function permit(actor){
    check(actor&&sessionValid(actor),401,'请先登录');
    const pair=pairFor(actor.userId);
    return pair&&pair.id&&pair.other&&['female','male'].includes(pair.gender)?pair:null;
  }
  function newSlot(pair){
    const found=slots.get(pair.id);
    if(found)return found;
    check(slots.size<96,503,'联机暂时忙，请稍后重试');
    const slot={pair:pair.id,invite:null,match:null};
    slots.set(pair.id,slot);return slot;
  }
  function pairCurrent(actor,pair,other){
    if(!sessionValid(actor))return false;
    const auth=pairFor(actor.userId);
    return auth?.id===pair&&auth.other===other;
  }
  function matchSide(match,actor){return match.participants.findIndex(member=>sameUser(member,actor));}
  function pack(actor,pair,time=now()){
    const state={eligible:!!pair,serverNow:time,invite:null,match:null,busy:false};
    if(!pair)return state;
    const slot=slots.get(pair.id);
    const invite=slot?.invite;
    if(invite&&invite.expiresAt>time&&(sameUser(invite.from,actor)||invite.to===actor.userId)){
      state.invite={id:invite.id,direction:invite.to===actor.userId?'incoming':'outgoing',expiresAt:invite.expiresAt};
    }
    const match=slot?.match;
    if(!match)return state;
    const side=matchSide(match,actor);
    if(side<0){state.busy=!match.reason;return state;}
    state.match={
      id:match.id,side,game:{...match.view,events:match.events.filter(entry=>time-entry.time<450).map(entry=>entry.event)},suspended:!match.reason&&match.suspended,
      reason:match.reason,winner:match.winner,nextSeq:match.input[side].seq+1,
      fighters:match.participants.map(({gender})=>({gender})),
    };
    return state;
  }
  function dropFeed(feed){
    feeds.delete(feed);
    try{feed.sink.close();}catch{}
  }
  function publish(filter,time){
    for(const feed of feeds.keys()){
      if(filter&&feed.pair?.id!==filter)continue;
      let state;
      if(feed.revoked){dropFeed(feed);continue;}
      try{state=pack(feed.actor,feed.pair,time);}
      catch{dropFeed(feed);continue;}
      if(!feed.sink.write(state))dropFeed(feed);
    }
  }
  function updatePermit(feed,time){
    try{
      const p=permit(feed.actor);
      if(feed.pair&&(!p||feed.pair.id!==p.id)){
        feed.sink.write({eligible:false,serverNow:time,invite:null,match:null,busy:false});
        feed.revoked=true;
      }
      feed.pair=p;
    }catch{feed.revoked=true;}
  }
  function live(match,index,time){
    const side=match.participants[index];
    return time-match.input[index].present<=LIVE||[...feeds.keys()].some(feed=>!feed.revoked&&feed.pair?.id===match.pair&&sameUser(feed.actor,side));
  }
  function clearInputs(match){for(const i of match.input){i.queue=[];i.held={};}}
  function end(slot,reason,time,winner=null){
    const game=slot.match;
    if(!game||game.reason)return;
    game.reason=reason;game.winner=winner;game.expiresAt=time+RESULT;
    game.suspended=false;clearInputs(game);
    publish(slot.pair,time);
  }
  function sweep(time,checkAuth){
    if(checkAuth)for(const feed of feeds.keys()){updatePermit(feed,time);if(feed.revoked)dropFeed(feed);}
    for(const slot of slots.values()){
      if(slot.invite&&(slot.invite.expiresAt<=time||(checkAuth&&!pairCurrent(slot.invite.from,slot.pair,slot.invite.to)))){
        slot.invite=null;publish(slot.pair,time);
      }
      const match=slot.match;
      if(match){
        if(checkAuth&&!match.participants.every((p,i)=>pairCurrent(p,slot.pair,match.participants[1-i].userId))){
          // Never serve the prior fight after pair change or session/account revocation.
          slot.match=null;publish(slot.pair,time);
        }else if(match.reason&&match.expiresAt<=time){slot.match=null;publish(slot.pair,time);}
      }
      if(!slot.invite&&!slot.match)slots.delete(slot.pair);
    }
    if(checkAuth)for(const [key,at] of nextInvite)if(at<=time)nextInvite.delete(key);
  }
  function tick(){
    const time=now();
    const elapsed=Math.max(0,Math.min(0.12,(time-lastTick)/1000));lastTick=time;
    const recheck=time-lastCheck>=AUTH;
    if(recheck){lastCheck=time;sweep(time,true);}
    const send=time-lastSend>=SEND;
    if(send)lastSend=time;
    for(const slot of slots.values()){
      const match=slot.match;
      if(!match||match.reason)continue;
      const pairLive=[live(match,0,time),live(match,1,time)];
      if(pairLive.some(state=>!state)){
        if(!match.suspended){match.suspended=true;match.waitSince=time;clearInputs(match);publish(slot.pair,time);}
        if(time-match.waitSince>=RECONNECT)end(slot,'disconnected',time,pairLive[0]?0:pairLive[1]?1:null);
        continue;
      }
      if(match.suspended){match.suspended=false;match.waitSince=null;clearInputs(match);}
      if(elapsed>0){
        const sample=match.input.map(i=>{
          if(time-i.last>HOLD){i.queue=[];i.held={};}
          if(i.queue.length)i.held=i.queue.shift();
          return i.held;
        });
        match.view=match.engine.step(elapsed,sample);
        match.events=match.events.filter(entry=>time-entry.time<450);
        for(const event of match.view.events||[])match.events.push({time,event:{...event,eventId:++match.eventSeq}});
        if(match.events.length>24)match.events.splice(0,match.events.length-24);
        if(match.view.phase==='matchEnd'){end(slot,'finished',time,match.view.winner);continue;}
      }
      if(send)publish(slot.pair,time);
    }
    if(time-lastKeep>=12_000){
      lastKeep=time;
      for(const feed of feeds.keys())if(feed.revoked||!feed.sink.keep())dropFeed(feed);
    }
    if(recheck)for(const feed of feeds.keys())if(feed.revoked)dropFeed(feed);
  }
  function pingPoll(actor,pair,time){
    const match=slots.get(pair.id)?.match;
    const index=match?matchSide(match,actor):-1;
    if(index>=0&&!match.reason)match.input[index].present=time;
  }
  function state(actor,{passive=false}={}){
    const pair=permit(actor),time=now();
    sweep(time,true);
    if(pair&&!passive)pingPoll(actor,pair,time);
    return pack(actor,pair,time);
  }
  function subscribe(actor,sink){
    const pair=permit(actor),time=now();
    sweep(time,true);
    const related=[...feeds.keys()].filter(feed=>sameUser(feed.actor,actor));
    check(related.length<3&&feeds.size<128,429,'打开的联机页面过多');
    const feed={actor,pair,sink,revoked:false};
    feeds.set(feed,true);
    if(pair)pingPoll(actor,pair,time);
    if(!sink.write(pack(actor,pair,time)))dropFeed(feed);
    return ()=>{feeds.delete(feed);};
  }

  async function act(actor,action,body){
    const pair=permit(actor),time=now();
    check(pair,403,permissions(403));
    // Every action validates its own current scope. Inputs avoid a global sweep at repeat rate.
    if(action!=='input')sweep(time,true);
    if(action==='invite'){
      check(exact(body,[]),400,'联机邀请不接受其他参数');
      const slot=newSlot(pair);
      check(!slot.match||slot.match.reason,409,'你们已经有一局正在进行');
      check(!slot.invite,409,'已经有一个等待回应的邀请');
      check(!(nextInvite.get(pair.id)>time),429,'请稍等一会儿再邀请');
      nextInvite.set(pair.id,time+4500);
      slot.match=null;
      slot.invite={id:randomUUID(),from:{...actor,gender:pair.gender},to:pair.other,expiresAt:time+INVITE};
      publish(pair.id,time);
      return pack(actor,pair,time);
    }
    check(idOk(body?.id),400,'联机标识无效');
    const slot=slots.get(pair.id);
    check(slot,409,permissions(409));
    if(action==='accept'||action==='decline'||action==='cancel'){
      check(exact(body,['id']),400,'联机回应格式无效');
      const invite=slot.invite;
      check(invite?.id===body.id&&invite.expiresAt>time,409,'邀请已失效');
      check(action==='cancel'?sameUser(invite.from,actor):invite.to===actor.userId,403,'不能处理此邀请');
      if(action==='accept'){
        const engine=await createGame();
        // Another request (or a relationship change) could happen during module load.
        const at=now();
        check(slot.invite===invite&&invite.expiresAt>at,409,'邀请已失效');
        check(pairCurrent(actor,pair.id,invite.from.userId)&&pairCurrent(invite.from,pair.id,actor.userId),403,permissions(403));
        const input=()=>({seq:0,last:at,present:at,queue:[],held:{},tokens:18,charged:at});
        slot.match={id:randomUUID(),pair:pair.id,participants:[invite.from,{...actor,gender:pair.gender}],
          engine,view:engine.state(),events:[],eventSeq:0,input:[input(),input()],suspended:false,waitSince:null,reason:null,winner:null};
      }
      slot.invite=null;publish(pair.id,now());
      if(!slot.match)slots.delete(pair.id);
      return pack(actor,pair);
    }
    const match=slot.match;
    check(match?.id===body.id,409,permissions(409));
    const index=matchSide(match,actor);
    check(index>=0,403,'这局联机属于另一登录会话');
    check(pairCurrent(match.participants[1-index],pair.id,actor.userId),403,permissions(403));
    if(action==='leave'){
      check(exact(body,['id']),400,'联机退出格式无效');
      end(slot,'left',time,1-index);
      return pack(actor,pair,time);
    }
    check(action==='input',404,'没有这个联机接口');
    check(exact(body,['id','seq','controls'])&&Number.isSafeInteger(body.seq)&&body.seq>0&&
      body.controls&&typeof body.controls==='object'&&!Array.isArray(body.controls)&&
      Object.entries(body.controls).every(([key,on])=>INPUTS.has(key)&&typeof on==='boolean'),400,'按键数据无效');
    const control=match.input[index];
    if(body.seq<=control.seq||match.reason)return {ok:true};
    check(body.seq-control.seq<=4096,409,'按键序号已变化，请同步当前对局');
    control.tokens=Math.min(18,control.tokens+Math.max(0,time-control.charged)/14);
    control.charged=time;
    check(control.tokens>=1,429,'按键提交太快');
    control.tokens--;control.seq=body.seq;
    control.last=time;control.present=time;
    if(!match.suspended){
      const prior=control.queue.at(-1)??control.held;
      const changed=[...INPUTS].some(key=>!!prior[key]!==!!body.controls[key]);
      if(changed){
        if(control.queue.length>=12)control.queue.shift();
        control.queue.push({...body.controls});
      }
    }
    return {ok:true};
  }

  const timer=startTimers?setInterval(tick,TICK):null;
  timer?.unref();
  return {state,subscribe,act,tick,recheck:()=>sweep(now(),true),close(){if(timer)clearInterval(timer);for(const feed of feeds.keys())dropFeed(feed);slots.clear();nextInvite.clear();}};
}
module.exports={createArcadeOnline};
