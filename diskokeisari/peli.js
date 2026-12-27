'use strict';
const $=s=>document.querySelector(s), ctx=$('canvas').getContext('2d',{alpha:false});
const go=$('#go'), menu=$('#menu'), pause=$('#pause'), sound=$('#sound'), music=$('#gameMusic'), menuMusic=$('#menuMusic');
music.volume=menuMusic.volume=.55;
let audioRevision=0, blocked=false;
const laserPath='assets/Laser1.mp3';
// Separate voices keep the tail of each shot audible during bursts and local file playback.
const voices=Array.from({length:6},()=>{
 const a=new Audio(laserPath);a.preload='auto';a.volume=.32;return a;
});
let voice=0;
function laserSound(){
 if(!pref.fx)return;
 const a=voices[voice];voice=(voice+1)%voices.length;
 a.currentTime=0;
 a.play().catch(err=>{
   if(err.name!=='AbortError'&&state==='play')$('#note').textContent='Laukausäänen toisto ei onnistunut.';
 });
}
const W=1920,H=1080,keys=new Set(), shots=[];
let state='loading',x=240,y=468,time=0,flight=0,fire=0,next=0,last=0;
let sky,city,normal,attack,laser;
function layer(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c.getContext('2d');
}
const near=layer(W,370), middle=layer(W,650), logo=layer(1440,240);
let seed=53;
function random(){seed=(seed*16807)%2147483647;return seed/2147483647}
const stars=Array.from({length:155},()=>[random()*W,random()*780,random()*6]);
function buildings(g,count,front){
  const w=W/count,h=g.canvas.height;
  for(let i=0;i<count;i++){
    const a=i*w,b=Math.floor(random()*(h-90)), base=front?'#030414':'#100d32';
    g.fillStyle=base;g.fillRect(a,b,w,h-b);
    g.fillRect(a+10,b-13,w/2,15);
    if(random()<.37){
      g.fillRect(a+17,b-54,4,50);g.fillStyle='#ff377d';g.fillRect(a+17,b-55,4,5);
    }
    const hue=['#7061ff','#22cbff','#ff4186','#ffc252'][Math.floor(random()*4)];
    g.fillStyle=hue;g.globalAlpha=.52;g.fillRect(a,b,w,3);
    for(let j=b+14;j<h;j+=18)for(let k=a+7;k<a+w-10;k+=15){
      g.globalAlpha=random()<.22?.28+random()*.57:.07;g.fillRect(k,j,9,7);
    }
    g.globalAlpha=1;
  }
}
buildings(middle,32,false);buildings(near,20,true);
// Hand-set arcade lettering. Each row is a seven-bit mask.
const glyph={
 D:[126,127,99,99,99,99,99,127,126],I:[31,31,14,14,14,14,14,31,31],
 S:[63,127,96,126,63,3,3,127,126],K:[99,103,110,124,120,124,110,103,99],
 O:[62,127,99,99,99,99,99,127,62],E:[127,127,96,126,126,96,96,127,127],
 A:[28,62,119,99,99,127,127,99,99],R:[126,127,99,99,127,126,108,102,99]
};
function lettering(){
 const g=logo,mask=layer(1440,240);let a=49;
 for(const c of 'DISKOKEISARI'){
   const width=c==='I'?5:7;
   glyph[c].forEach((bits,j)=>{for(let k=0;k<width;k++)if(bits&(1<<(width-k-1)))
     mask.fillRect(a+k*14+(8-j)*3,20+j*19,14,19)});
   a+=(width+1)*14;
 }
 for(const [color,r,dy] of [['#07041e',10,26],['#07041e',10,12],['#ff47a7',6,24],['#921057',4,18],['#470f40',4,6],['#190727',5,0]]){
   g.fillStyle=color;mask.globalCompositeOperation='source-in';mask.fillStyle=color;mask.fillRect(0,0,1440,240);
   for(const dx of [-r,0,r])for(const v of [-r,0,r])g.drawImage(mask.canvas,dx,dy+v);
 }
 const gradient=mask.createLinearGradient(0,20,0,191);
 ['#fffdeb','#fff085','#ffd029','#ffad0a','#ff6c17','#ffcf33'].forEach((c,i)=>gradient.addColorStop([0,.09,.43,.49,.5,1][i],c));
 mask.fillStyle=gradient;mask.fillRect(0,0,1440,240);g.drawImage(mask.canvas,0,0);
}
lettering();
const defaults=()=>({sync:true,bg:55,fx:32,bind:['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyP','KeyM','KeyF']});
const names=['Ylös','Alas','Vasemmalle','Oikealle','Ammu','Tauko','Musiikki','Koko näyttö'];
const prefKey='diskokeisari.settings.1',scoreKey='diskokeisari.scores.1';
function read(key){try{return JSON.parse(localStorage.getItem(key))}catch{return null}}
function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}}
let pref=read(prefKey),scores=read(scoreKey),page='home',capture=-1,elapsed=0;
if(!pref||typeof pref.sync!=='boolean'||![pref.bg,pref.fx].every(v=>Number.isInteger(v)&&v>=0&&v<=100)||
 !Array.isArray(pref.bind)||pref.bind.length!==8||new Set(pref.bind).size!==8||!pref.bind.every(k=>typeof k==='string'&&k.length))pref=defaults();
scores=Array.isArray(scores)?scores.filter(v=>Number.isSafeInteger(v)&&v>=0).slice(0,5):[];
const statusLine=$('#status');
const pretty=k=>({ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Space:'Välilyönti'}[k]||k.replace(/^(Key|Digit)/,''));
function volumes(){
 music.volume=menuMusic.volume=pref.bg/100;
 for(const a of voices)a.volume=pref.fx/100;
 for(const [id,out] of [['bg','mv'],['fx','sv']]){
   $('#'+id).value=pref[id];$('#'+out).textContent=pref[id]+' %';
 }
}
function play(){
 if(introActive)return;
 const revision=++audioRevision,track=state==='play'?music:menuMusic;
 (track===music?menuMusic:music).pause();
 blocked=false;$('#note').textContent='';
 if(document.hidden||music.muted){track.pause();return}
 track.play().catch(err=>{
   if(revision!==audioRevision||err.name==='AbortError')return;
   blocked=err.name==='NotAllowedError';
   $('#note').textContent=blocked?'':'Musiikin toisto ei onnistunut.';
 });
}
const film=$('#intro'),shout=$('#shout'),stage=$('main'),cue=260;
let introActive=true,shoutPending=false,filmFrame=0;
const clicks=Array.from({length:5},()=>new Audio('assets/select.mp3'));
let clickIndex=0,selected=null;
function selectSound(){
 if(!pref.fx)return;
 const a=clicks[clickIndex++%clicks.length];
 a.volume=pref.fx/100;a.currentTime=0;a.play().catch(()=>{});
}
function choices(){
 return [...menu.querySelectorAll('button,input')].filter(el=>!el.closest('[hidden]')&&!el.disabled);
}
function choose(el,beep=false,focus=false){
 if(!el)return;
 const changed=selected!==el;
 selected?.closest('label,button')?.classList.remove('chosen');
 selected=el;el.closest('label,button').classList.add('chosen');
 if(focus)el.focus({preventScroll:true});
 if(changed&&beep)selectSound();
}
function point(e){
 const el=e.target.closest('button,input');
 if(el&&!el.disabled&&capture<0&&selected!==el)choose(el);
}
menu.addEventListener('pointermove',point);
menu.addEventListener('focusin',point);
function soundTail(){
 if(!shoutPending)return;
 shoutPending=false;
 shout.play().catch(err=>{if(err.name==='NotAllowedError')shoutPending=true});
}
function enterMenu(skip){
 if(!introActive)return;
 introActive=false;cancelAnimationFrame(filmFrame);
 // Keep the original audio running through the echo on normal playback.
 if(skip||film.muted){
   film.pause();film.removeAttribute('src');film.load();
   shoutPending=true;soundTail();
 }
 if(state==='title')draw();
 stage.classList.remove('intro');menu.inert=false;
 show('home');play();
}
function checkCue(){
 if(!introActive)return;
 if(film.currentTime>=cue)return enterMenu(false);
 filmFrame=requestAnimationFrame(checkCue);
}
function runIntro(){
 menu.inert=true;
 film.onended=()=>enterMenu(false);
 film.onerror=()=>enterMenu(true);
 if(film.error)return enterMenu(true);
 film.play().catch(err=>{
   if(!introActive||err.name==='AbortError')return;
   if(err.name!=='NotAllowedError')return enterMenu(true);
   film.muted=true;
   film.play().catch(()=>{if(introActive)enterMenu(true)});
 });
 checkCue();
}
function unlockMusic(e){
 if(introActive){
   if(film.muted&&!['Enter','NumpadEnter'].includes(e.code)){
     film.muted=false;film.play().catch(()=>{if(introActive){film.muted=true;film.play().catch(()=>enterMenu(true))}});
   }
   return;
 }
 soundTail();
 if(blocked||(!music.muted&&(state==='play'?music:menuMusic).paused))play();
}
for(const event of ['pointerdown','keydown','click'])addEventListener(event,unlockMusic,true);
volumes();
const buttons=names.map((name,i)=>{
 const b=document.createElement('button');b.append(name,document.createElement('b'));$('#binds').append(b);
 b.onclick=()=>{capture=i;refresh();statusLine.textContent='Paina uutta näppäintä. Esc peruu.'};
 return b;
});
function refresh(){
 buttons.forEach((b,i)=>b.lastChild.textContent=capture===i?'…':pretty(pref.bind[i]));
 $('#sync').textContent='V-sync  ·  '+(pref.sync?'Päällä':'Pois');
 $('#sync').setAttribute('aria-pressed',String(pref.sync));
 pause.title='Tauko ('+pretty(pref.bind[5])+')';
 sound.title='Musiikki ('+pretty(pref.bind[6])+')';
 $('#full').title='Koko näyttö ('+pretty(pref.bind[7])+')';
 volumes();
}
function show(id,msg=''){
 page=id;capture=-1;
 for(const section of menu.querySelectorAll(':scope > div'))section.hidden=section.id!==page;
 $('#resume').hidden=state!=='pause';$('#back').hidden=id==='home';
 statusLine.textContent=msg;
 if(id==='scores'){
   $('#current').textContent=state==='pause'?'Nykyinen peli · '+Math.floor(elapsed)+' p':scores.length?'Parhaat tulokset':'Ei vielä tuloksia';
   $('#top').replaceChildren(...scores.map(n=>{const li=document.createElement('li');li.textContent=n+' p';return li}));
 }
 refresh();
 choose(choices()[0]);
}
for(const b of menu.querySelectorAll('[data-page]'))b.onclick=()=>show(b.dataset.page);
$('#back').onclick=()=>show(['video','audio','controls'].includes(page)?'settings':'home');
$('#sync').onclick=()=>{pref.sync=!pref.sync;refresh()};
$('#save').onclick=()=>statusLine.textContent=write(prefKey,pref)?'Asetukset tallennettu.':'Tallennus selaimeen epäonnistui.';
$('#reset').onclick=()=>{
 pref=defaults();music.muted=menuMusic.muted=false;sound.classList.toggle('muted',false);sound.setAttribute('aria-pressed','true');
 refresh();play();statusLine.textContent='Oletukset palautettu. Tallenna säilyttääksesi ne.';
};
for(const id of ['bg','fx'])$('#'+id).oninput=e=>{
 pref[id]=Number(e.target.value);volumes();
 if(id==='bg'&&music.muted)sound.click();
};
$('#fx').onchange=()=>{if(pref.fx)laserSound()};
function finish(){
 if(state!=='pause')return '';
 scores.push(Math.floor(elapsed));scores.sort((a,b)=>b-a);scores.length=Math.min(5,scores.length);
 shots.length=0;keys.clear();state='title';
 return write(scoreKey,scores)?'Peli päättyi · '+Math.floor(elapsed)+' p':'Peli päättyi. Tulos säilyy vain tämän istunnon.';
}
function start(fresh){
 if(state==='loading'||state==='play')return;
 if(fresh){
   finish();x=240;y=468;flight=fire=next=elapsed=0;shots.length=0;music.currentTime=0;
 }
 keys.clear();state='play';menu.hidden=true;pause.hidden=false;$('#points').hidden=false;
 document.activeElement?.blur();last=performance.now();play();
}
function stop(){
 if(state!=='play')return;
 state='pause';keys.clear();menu.hidden=false;pause.hidden=true;$('#points').hidden=true;show('home');play();
}
$('#quit').onclick=()=>show('home',finish()||'Ei käynnissä olevaa peliä.');
go.onclick=()=>start(true);$('#resume').onclick=()=>start(false);pause.onclick=stop;
show('home');
runIntro();
sound.onclick=()=>{
 menuMusic.muted=music.muted=!music.muted;sound.classList.toggle('muted',music.muted);
 sound.setAttribute('aria-pressed',String(!music.muted));play();
};
$('#full').onclick=async()=>{
 try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
 catch{$('#full').hidden=true}
};
if(!document.fullscreenEnabled)$('#full').hidden=true;
function shoot(){
 laserSound();
 shots.push({x:x+229,y:y+70,age:0});
}
addEventListener('keydown',e=>{
 const k=e.code;
 if(introActive){
   if(['Enter','NumpadEnter'].includes(k)){e.preventDefault();if(!e.repeat)enterMenu(film.currentTime<cue)}
   return;
 }
 if(!k||e.altKey||e.ctrlKey||e.metaKey||state==='loading')return;
 if(capture>=0){
   e.preventDefault();if(e.repeat)return;
   if(k==='Escape'){capture=-1;refresh();statusLine.textContent='';return}
   if(/^(Shift|Alt|Control|Meta|Tab|CapsLock|Unidentified)/.test(k)){statusLine.textContent='Valitse toinen näppäin.';return}
   if(pref.bind.some((key,i)=>i!==capture&&key===k)){statusLine.textContent='Näppäin on jo käytössä. Valitse toinen.';return}
   pref.bind[capture]=k;capture=-1;refresh();statusLine.textContent='Muutos käytössä. Tallenna asetuksissa.';return;
 }
 const action=pref.bind.indexOf(k);
 if(state!=='play'){
   if(k==='Escape'){e.preventDefault();if(!e.repeat){if(page!=='home')$('#back').click();else if(state==='pause')start(false)}return}
   const list=choices();
   if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(k)){
     e.preventDefault();
     const horizontal=k==='ArrowLeft'||k==='ArrowRight';
     const inc=(k==='ArrowDown'||k==='ArrowRight')?1:-1;
     if(horizontal&&selected?.matches('input')){
       selected.value=Number(selected.value)+inc*5;
       selected.dispatchEvent(new Event('input'));
       if(!e.repeat)selected.dispatchEvent(new Event('change'));
     }else if(list.length){
       const i=list.indexOf(selected);
       choose(list[(i+inc+list.length)%list.length],true,true);
     }
     return;
   }
   if(['Enter','NumpadEnter','Space'].includes(k)){
     e.preventDefault();if(e.repeat)return;
     if(!menu.contains(e.target)&&e.target.matches('button'))return e.target.click();
     if(selected?.matches('input'))return selected.focus();
     if(list.includes(selected))selected.click();
     return;
   }
   if(page!=='home')return;
   if(action===5&&state==='pause'){e.preventDefault();if(!e.repeat)start(false);return}
   if(action<6)return;

 }
 if(k==='Escape'||action>=0)e.preventDefault();
 if(e.repeat)return;
 if(k==='Escape'||action===5)return stop();
 if(action===6)return sound.click();
 if(action===7)return $('#full').click();
 if(action===4&&!keys.has(k)){fire=0;next=.105;shoot()}
 if(action>=0)keys.add(k);
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',stop);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='play')stop();else play()});
function update(dt){
 time+=dt;flight+=dt;
 if(state!=='play')return;
 elapsed+=dt;$('#points').textContent=Math.floor(elapsed)+' p';
 const dx=keys.has(pref.bind[3])-keys.has(pref.bind[2]),dy=keys.has(pref.bind[1])-keys.has(pref.bind[0]);
 const step=dt*670/(Math.hypot(dx,dy)||1);
 x=Math.max(0,Math.min(W-256,x+step*dx));y=Math.max(0,Math.min(H-144,y+step*dy));
 for(let i=shots.length-1;i>=0;i--){
   const s=shots[i];s.x+=dt*2580;s.age+=dt;if(s.x>W)shots.splice(i,1);
 }
 if(keys.has(pref.bind[4])){
   fire+=dt;next-=dt;
   if(next<=0){shoot();next+=.105}
 }
}
function scroll(img,speed,top){
 const offset=Math.floor(time*speed)%W;
 ctx.drawImage(img,-offset,top);ctx.drawImage(img,W-offset,top);
}
function sparkle(a,b,r){
 ctx.fillStyle='#fff';ctx.fillRect(a-r,b-2,r*2,4);ctx.fillRect(a-2,b-r,4,r*2);
 ctx.fillRect(a-5,b-5,10,10);
}
function draw(){
 ctx.imageSmoothingEnabled=false;
 ctx.drawImage(sky,0,0);
 for(const [a,b,p] of stars){
   ctx.globalAlpha=.61+.34*Math.sin(time*2+p*7);
   ctx.fillStyle=p<3?'#7cdcff':'#ffb3ea';
   if(p>5.6)sparkle(a,b,9);else ctx.fillRect(a,b,p<3?2:4,p<3?2:4);
 }
 ctx.globalAlpha=1;
 scroll(city,12,0);scroll(middle.canvas,49,430);scroll(near.canvas,140,710);
 const title=state!=='play', shooting=keys.has(pref.bind[4]);
 if(title){
   ctx.fillStyle='#05022066';ctx.fillRect(0,0,W,H);
   ctx.drawImage(logo.canvas,45,190,1152,192);
   sparkle(111,208,23);sparkle(1100,335,17);sparkle(687,209,14);
 }
 const frame=shooting?Math.floor(fire*15)%3:Math.floor(flight*12)%8;
 const size=title?3:1;
 ctx.drawImage(shooting?attack:normal,frame%4*256,Math.floor(frame/4)*144,256,144,
   title?215:Math.round(x),title?Math.round(400+10*Math.sin(time*3)):Math.round(y),256*size,144*size);
 if(!title)for(const s of shots){
   ctx.drawImage(laser,Math.floor(s.age*24)%4*104,0,104,64,Math.round(s.x)-6,Math.round(s.y)-32,104,64);
 }
}
function tick(now){
 const dt=Math.max(0,Math.min(.05,(now-last)/1000));last=now;
 if(introActive){requestAnimationFrame(tick);return}
 if(state!=='pause')update(dt);
 draw();
 if(pref.sync||document.hidden)requestAnimationFrame(tick);
 else setTimeout(()=>tick(performance.now()),8);
}
Promise.all(['tausta1.webp','tausta1_kaukainen.webp','lento_normaali.png','lento_ammunta.png','laser1.png'].map(file=>new Promise((resolve,reject)=>{
 const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(file);img.src='assets/'+file;
}))).then(images=>{
 [sky,city,normal,attack,laser]=images;
 const extended=layer(W,H);extended.drawImage(city,0,700,W,1,0,700,W,380);extended.drawImage(city,0,0);city=extended.canvas;
 state='title';go.disabled=false;if(page==='home')show('home');draw();
 requestAnimationFrame(tick);
}).catch(file=>{enterMenu(true);go.textContent='LATAUSVIRHE';$('#note').textContent='Tarkista assets/'+file});
