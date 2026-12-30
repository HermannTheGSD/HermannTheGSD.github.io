'use strict';
// Each slot is an independent, atomic localStorage entry.
const slotKey=i=>'diskokeisari.save.1.'+(i+1);
const isArchive=id=>['slots','naming','overwrite'].includes(id);
const slotButtons=[];
let slotIndex=0,previousData=null;
const clockText=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
const slotDefault=()=> 'Diskokaupunki · Taso '+level+' · '+clockText(elapsed);

function snapshot(name){
 return {version:1,name,date:Date.now(),pref,muted:music.muted,ship,difficulty,
  score,lifetime,level,levelKills,elapsed,sceneTime,resumeState,time,
  x,y,flight:pausedFlight,fire,cooldown:pausedCooldown,musicTime:music.currentTime,
  lives,energy,shield,fall,waveDelay,previousRoute,pickup,pickupDelay,healFlash,
  shots,foes,hats,sparks,impacts,smoke};
}
function validGame(s){
 const range=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
 const numeric=(o,fields)=>o&&fields.every(k=>Number.isFinite(o[k]));
 const list=(a,fields)=>Array.isArray(a)&&a.length<=2048&&a.every(v=>numeric(v,fields));
 if(!s||s.version!==1||typeof s.name!=='string'||!s.name.trim()||s.name.length>32||
    !range(s.date,0,8640000000000000)||!['fly','level','play'].includes(s.resumeState)||
    ![1,2].includes(s.level)||![0,1].includes(s.ship)||![0,1,2,3].includes(s.difficulty)||
    ![s.score,s.lifetime,s.levelKills,s.lives].every(n=>Number.isSafeInteger(n)&&n>=0)||
    !range(s.energy,0,cfg.energia)||!range(s.x,0,W-256)||!range(s.y,0,H-144)||
    !range(s.elapsed,0,Number.MAX_SAFE_INTEGER)||!range(s.cooldown,0,151)||
    !numeric(s,['sceneTime','time','flight','fire','musicTime','shield','waveDelay','previousRoute','pickupDelay','healFlash']))return false;
 const p=s.pref;
 if(!p||typeof p.sync!=='boolean'||typeof s.muted!=='boolean'||!range(p.bg,0,100)||!range(p.fx,0,100)||
    !Array.isArray(p.bind)||p.bind.length!==8||new Set(p.bind).size!==8||
    !p.bind.every(k=>typeof k==='string'&&k.length>0&&k.length<=64))return false;
 return (s.fall===null||numeric(s.fall,['age','px','py','angle','puff']))&&
  (s.pickup===null||numeric(s.pickup,['x','y','age','base']))&&
  list(s.shots,['x','y','age'])&&list(s.hats,['x','y','age','vx','vy'])&&
  s.hats.every(h=>[1,2].includes(h.variant))&&list(s.sparks,['x','y','vx','vy','life'])&&
  list(s.smoke,['x','y','age','drift'])&&list(s.impacts,['x','y','size','age'])&&
  s.impacts.every(a=>list(a.rays,['dx','dy','phase']))&&
  list(s.foes,['x','y','distance','frame','fireAt'])&&s.foes.every(f=>
    [1,2].includes(f.variant)&&numeric(f.route,['speed','period','type','phase','amp','sign','base'])&&
    f.route.period>0&&(!f.loop||numeric(f.loop,['left','radius','front','y','side','distance'])));
}
function getSlot(i){
 let raw;
 try{raw=localStorage.getItem(slotKey(i))}catch{return {error:'Selaimen tallennustila ei ole käytettävissä.'}}
 if(raw===null)return {raw};
 try{
   const data=JSON.parse(raw);
   if(validGame(data))return {raw,data};
 }catch{}
 return {raw,error:'Virheellinen tallennus'};
}
function displayName(){
 const input=$('#saveName'),mirror=$('#nameMirror');
 numberText(mirror,input.value||input.placeholder);
 mirror.classList.toggle('hint',!input.value);
 mirror.scrollLeft=input.scrollLeft;
}
function initArchive(){
 $('#saveName').addEventListener('input',displayName);
 $('#saveName').addEventListener('scroll',()=>{$('#nameMirror').scrollLeft=$('#saveName').scrollLeft});
 for(let i=0;i<5;i++){
   const b=document.createElement('button');
   for(const tag of ['b','strong','em','span'])b.append(document.createElement(tag));
   numberText(b.firstChild,'0'+(i+1));
   b.activate=()=>openSlot(i);
   slotButtons.push(b);$('#slotList').append(b);
 }
 $('#saveRun').activate=$('#loadRun').activate=()=>{showSlots(0);ping()};
 $('#slotBack').activate=archiveBack;
 $('#keepSave').activate=archiveBack;
 $('#replaceSave').activate=storeGame;
}
function showSlots(i,msg=''){
 const saving=state==='pause';
 $('#slotTitle').textContent=saving?'Tallenna peli':'Lataa peli';
 slotButtons.forEach((b,j)=>{
   const {data:s,error}=getSlot(j);
   const [,name,points,details]=b.children;
   numberText(name,s?s.name:error||'Tyhjä paikka');
   numberText(points,s?pointsText(s.score)+' p':'');
   numberText(details,s?'Taso '+s.level+' · '+clockText(s.elapsed)+' · '+cfg.vaikeudet[s.difficulty].nimi+' · '+
     (s.ship?'It Getz It!':'BEER')+' · '+new Date(s.date).toLocaleString('fi-FI',{day:'numeric',month:'numeric',year:'2-digit',hour:'2-digit',minute:'2-digit'}):'');
   b.setAttribute('aria-disabled',String(!saving&&!s));
 });
 show('slots',msg);choose(slotButtons[i]);
}
function archiveBack(){
 if(page==='overwrite'||page==='naming')showSlots(slotIndex);
 else{
   const saving=state==='pause';
   show(saving?'pause':'home');choose($(saving?'#saveRun':'#loadRun'));
 }
 backSound();
}
function openSlot(i){
 const {data,raw,error}=getSlot(i);
 if(state==='title'){
   if(!data){unavailable(error||'Tämä paikka on tyhjä.');return}
   restoreGame(data);ping();return;
 }
 if(state!=='pause'||raw===undefined){unavailable(error);return}
 slotIndex=i;previousData=raw;
 const input=$('#saveName');
 input.value='';input.placeholder=slotDefault();
 numberText($('#nameLabel'),'Paikka 0'+(i+1)+' · Tallennuksen nimi');
 show('naming');displayName();ping();
}
function editName(e){
 if(e.isComposing)return;
 if(e.code==='Tab'){e.preventDefault();return}
 if(!['Escape','Enter','NumpadEnter'].includes(e.code))return;
 e.preventDefault();if(e.repeat)return;
 if(e.code==='Escape')return archiveBack();
 if(previousData!==null){
   const old=getSlot(slotIndex).data;
   numberText($('#oldSave'),'Paikka 0'+(slotIndex+1)+' · '+(old?old.name:'Virheellinen tallennus'));
   show('overwrite');ping();
 }else storeGame();
}
function storeGame(){
 if(state!=='pause')return;
 const s=snapshot($('#saveName').value.trim()||slotDefault());
 if(previousData!==getSlot(slotIndex).raw){errorSound();return showSlots(slotIndex,'Paikka muuttui. Valitse se uudelleen.')}
 if(!validGame(s)||!write(slotKey(slotIndex),s)){
   errorSound();showSlots(slotIndex,'Tallennus epäonnistui. Tarkista selaimen tallennustila.');return;
 }
 show('pause','Tallennettu paikkaan 0'+(slotIndex+1)+'.');ping();
}
function restoreGame(s){
 for(const effect of effectList)effect.stop();
 ({pref,ship,difficulty,score,level,levelKills,elapsed,sceneTime,resumeState,time,x,y,fire,
   lives,energy,shield,fall,waveDelay,previousRoute,pickup,pickupDelay,healFlash}=s);
 for(const [key,dest] of Object.entries({shots,foes,hats,sparks,impacts,smoke})){
   dest.length=0;dest.push(...s[key]);
 }
 // Unlock progress is shared across runs. Loading an older game never spends it.
 lifetime=Math.max(lifetime,s.lifetime);
 write(lifetimeKey,lifetime);write(prefKey,pref);
 music.muted=menuMusic.muted=s.muted;music.currentTime=Math.max(0,s.musicTime);
 pausedFlight=s.flight;pausedCooldown=s.cooldown;overAge=0;
 refreshScore();
 state='pause';show('pause');start(false);draw();
}
