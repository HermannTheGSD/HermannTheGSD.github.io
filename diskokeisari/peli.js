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
function play(){
 const revision=++audioRevision;
 const track=state==='play'?music:menuMusic;
 (track===music?menuMusic:music).pause();
 blocked=false;
 if(state==='loading')return;
 $('#note').textContent='';
 if(document.hidden||music.muted){track.pause();return}
 track.play().catch(err=>{
   if(revision!==audioRevision||err.name==='AbortError')return;
   blocked=err.name==='NotAllowedError';
   $('#note').textContent=blocked?'Käynnistä musiikki napsauttamalla pelialuetta.':'Musiikin toisto ei onnistunut.';
 });
}
function unlockMusic(){if(blocked)play()}
$('canvas').addEventListener('click',unlockMusic);
addEventListener('keydown',unlockMusic);
function start(){
 if(state==='loading'||state==='play')return;
 state='play';menu.hidden=true;pause.hidden=false;go.blur();last=performance.now();play();
}
function stop(){
 if(state!=='play')return;
 state='pause';keys.clear();play();menu.hidden=false;pause.hidden=true;go.textContent='JATKA';
}
go.onclick=start;pause.onclick=stop;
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
 if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','Space','KeyM','KeyP','KeyF','Enter','Escape'].includes(k))return;
 if(k==='Enter'&&e.target.matches('button'))return;
 e.preventDefault();if(e.repeat)return;
 if(k==='KeyM')return sound.click();
 if(k==='KeyF')return $('#full').click();
 if(k==='Escape')return stop();
 if(k==='KeyP'&&state==='play')return stop();
 if(state!=='play'&&['Enter','Space','KeyP'].includes(k))start();
 if(state!=='play')return;
 if(k==='Space'&&!keys.has(k)){fire=0;next=.105;shoot()}
 keys.add(k);
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',stop);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='play')stop();else play()});
function update(dt){
 time+=dt;flight+=dt;
 if(state!=='play')return;
 const dx=keys.has('ArrowRight')-keys.has('ArrowLeft'),dy=keys.has('ArrowDown')-keys.has('ArrowUp');
 const step=dt*670/(Math.hypot(dx,dy)||1);
 x=Math.max(0,Math.min(W-256,x+step*dx));y=Math.max(0,Math.min(H-144,y+step*dy));
 for(let i=shots.length-1;i>=0;i--){
   const s=shots[i];s.x+=dt*2580;s.age+=dt;if(s.x>W)shots.splice(i,1);
 }
 if(keys.has('Space')){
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
 const title=state!=='play', shooting=keys.has('Space');
 if(title){
   ctx.fillStyle='#05022066';ctx.fillRect(0,0,W,H);
   ctx.drawImage(logo.canvas,257,103);
   sparkle(340,126,23);sparkle(1575,284,17);sparkle(1060,125,14);
 }
 const frame=shooting?Math.floor(fire*15)%3:Math.floor(flight*12)%8;
 const size=title?3:1;
 ctx.drawImage(shooting?attack:normal,frame%4*256,Math.floor(frame/4)*144,256,144,
   title?576:Math.round(x),title?Math.round(310+10*Math.sin(time*3)):Math.round(y),256*size,144*size);
 if(!title)for(const s of shots){
   ctx.drawImage(laser,Math.floor(s.age*24)%4*104,0,104,64,Math.round(s.x)-6,Math.round(s.y)-32,104,64);
 }
}
function tick(now){
 const dt=Math.max(0,Math.min(.05,(now-last)/1000));last=now;
 if(state!=='pause')update(dt);
 draw();requestAnimationFrame(tick);
}
Promise.all(['tausta1.webp','tausta1_kaukainen.webp','lento_normaali.png','lento_ammunta.png','laser1.png'].map(file=>new Promise((resolve,reject)=>{
 const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(file);img.src='assets/'+file;
}))).then(images=>{
 [sky,city,normal,attack,laser]=images;
 const extended=layer(W,H);extended.drawImage(city,0,700,W,1,0,700,W,380);extended.drawImage(city,0,0);city=extended.canvas;
 state='title';go.textContent='ALOITA';go.disabled=false;play();
 requestAnimationFrame(tick);
}).catch(file=>{go.textContent='LATAUSVIRHE';$('#note').textContent='Tarkista assets/'+file});
