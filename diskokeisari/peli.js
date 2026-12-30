'use strict';
const $=s=>document.querySelector(s), ctx=$('canvas').getContext('2d',{alpha:false});
const go=$('#go'), menu=$('#menu'), music=$('#gameMusic'), menuMusic=$('#menuMusic');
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
   audioFailure(err);
 });
}
const W=1920,H=1080,keys=new Set(), shots=[];
let state='loading',x=240,y=468,time=0,flight=0,fire=0,last=0;
let sky,city,normal,attack,laser,lifePic,enemyPic,hatPic,enemy2Pic,shot2Pic,smokePic,healthPic,particlePic;
function layer(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c.getContext('2d');
}
const {near,middle,stars,parkingRoofs,midRoofs,roofCar,pixelLogo,glyph}=createScenery(W,layer,cfg);
const defaults=()=>({sync:true,bg:55,fx:32,bind:['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyP','KeyM','KeyF']});
const names=['Ylös','Alas','Vasemmalle','Oikealle','Ammu','Tauko','Musiikki','Koko näyttö'];
const prefKey='diskokeisari.settings.1',scoreKey='diskokeisari.scores.kills.1';
function read(key){try{return JSON.parse(localStorage.getItem(key))}catch{return null}}
function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}}
let pref=read(prefKey),scores=read(scoreKey),page='home',capture=-1,elapsed=0;
if(!pref||typeof pref.sync!=='boolean'||![pref.bg,pref.fx].every(v=>Number.isInteger(v)&&v>=0&&v<=100)||
 !Array.isArray(pref.bind)||pref.bind.length!==8||new Set(pref.bind).size!==8||!pref.bind.every(k=>typeof k==='string'&&k.length))pref=defaults();
scores=Array.isArray(scores)?scores.filter(v=>Number.isSafeInteger(v)&&v>=0).slice(0,5):[];
const lifetimeKey='diskokeisari.total.1',savedTotal=read(lifetimeKey);
let lifetime=Number.isSafeInteger(savedTotal)&&savedTotal>=0?savedTotal:scores.reduce((a,b)=>a+b,0);
let ship=0,difficulty=0,carNormal,carAttack,carCrash,garageCar;
// Keep readable text in the DOM while displaying the corresponding sprite cell.
let digitSheet;
function numberText(node,value){
 const text=String(value);
 node.textContent='';
 for(const part of text.match(/[^0-9]+|[0-9]/g)||[]){
   if(part.length===1&&part>='0'&&part<='9'){
     const digit=document.createElement('i');
     digit.className='digit';digit.textContent=part;
     digit.style.backgroundPosition=(Number(part)*100/9)+'% 0';
     node.append(digit);
   }else node.append(document.createTextNode(part));
 }
}
function drawDigits(value,left,top,height){
 const width=Math.round(height*2/3);
 for(const d of String(value)){
   ctx.drawImage(digitSheet,Number(d)*100,0,100,150,left,top,width,height);
   left+=width;
 }
}
const pointsText=n=>n.toLocaleString('fi-FI');
function creditPoints(amount){
 const stored=read(lifetimeKey);
 if(Number.isSafeInteger(stored))lifetime=Math.max(lifetime,stored);
 lifetime+=amount;
 write(lifetimeKey,lifetime);
}
function setupLabels(){
 const available=lifetime>=cfg.autoRaja;
 $('#setupInfo').textContent=(ship?'It Getz It!':'BEER')+' · '+cfg.vaikeudet[difficulty].nimi;
 $('#canShip').setAttribute('aria-pressed',String(!ship));
 $('#carShip').setAttribute('aria-pressed',String(!!ship));
 $('#carShip').setAttribute('aria-disabled',String(!available));
 numberText($('#carShip .target'),pointsText(cfg.autoRaja));
 numberText($('#balance'),pointsText(lifetime));
 $('#balance').setAttribute('aria-label','Pistesaldo '+pointsText(lifetime));
 $('#carShip').setAttribute('aria-label','It Getz It! · Avausraja '+pointsText(cfg.autoRaja));
 cfg.vaikeudet.forEach((mode,i)=>$('#mode'+i).setAttribute('aria-pressed',String(i===difficulty)));
 $('#modeInfo').textContent='Valittu · '+cfg.vaikeudet[difficulty].nimi;
}
const statusLine=$('#status');
const pretty=k=>({ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Space:'Välilyönti'}[k]||k.replace(/^(Key|Digit)/,''));
// Separate voices let simultaneous throws and hits play independently.
function makeEffect([file,gain,offset,size]){
 const pool=Array.from({length:size},()=>{
   const audio=new Audio('assets/'+file);
   audio.preload='auto';
   return audio;
 });
 let cursor=0,fade=1;
 const suspended=new Set();
 function volume(scale=fade){
   fade=scale;
   for(const audio of pool)audio.volume=Math.min(1,Math.max(0,gain*fade*pref.fx/100));
 }
 function playVoice(audio){
   audio.play().catch(err=>{
     audioFailure(err);
   });
 }
 function stop(){
   suspended.clear();
   for(const audio of pool)audio.pause();
 }
 return {
   trigger(){
     if(!pref.fx)return;
     const audio=pool[cursor++%pool.length];
     volume(1);
     if(audio.readyState||offset)audio.currentTime=offset;
     playVoice(audio);
   },
   volume,stop,
   pause(){
     for(const audio of pool)if(!audio.paused&&!audio.ended){
       audio.pause();suspended.add(audio);
     }
   },
   resume(){
     if(pref.fx)for(const audio of suspended)playVoice(audio);
     suspended.clear();
   }
 };
}
const effects=Object.fromEntries(Object.entries(cfg.aanet).map(([id,spec])=>[id,makeEffect(spec)]));
const effectList=Object.values(effects);
function volumes(){
 for(const effect of effectList)effect.volume();
 music.volume=menuMusic.volume=pref.bg/100;
 for(const a of voices)a.volume=pref.fx/100;
 for(const [id,out] of [['bg','mv'],['fx','sv']]){
   $('#'+id+'Rail').style.setProperty('--value',pref[id]+'%');
   $('#'+id).value=pref[id];numberText($('#'+out),pref[id]+' %');
 }
}
function play(){
 if(introActive)return;
 const revision=++audioRevision,track=gameTrack()?music:menuMusic;
 (track===music?menuMusic:music).pause();
 blocked=false;numberText($('#note'),'');
 if(document.hidden||music.muted){track.pause();return}
 track.play().catch(err=>{
   if(revision!==audioRevision||err.name==='AbortError')return;
   blocked=err.name==='NotAllowedError';
   audioFailure(err);
 });
}
const film=$('#intro'),shout=$('#shout'),stage=$('main'),alertBox=$('#audioAlert');
function audioFailure(err){
 if(err.name==='AbortError')return;
 const policy=err.name==='NotAllowedError';
 alertBox.textContent=policy?'Äänet eivät toimi oikein. Ota äänet käyttöön painamalla välilyöntiä.':'Äänet eivät toimi oikein. Tarkista ääniasetukset ja lataa sivu uudelleen.';
 alertBox.hidden=false;
}
function audible(){alertBox.hidden=true}
let introActive=true,shoutPending=false;
const clicks=Array.from({length:5},()=>new Audio('assets/select.mp3'));
let clickIndex=0,selected=null;
function selectSound(){
 if(!pref.fx)return;
 const a=clicks[clickIndex++%clicks.length];
 a.volume=pref.fx/100;a.currentTime=0;a.play().catch(audioFailure);
}
function menuEffect(file){
 const pool=Array.from({length:4},()=>new Audio(file));
 let index=0;
 return ()=>{
   if(!pref.fx)return;
   const a=pool[index++%pool.length];
   a.volume=pref.fx/100;
   a.currentTime=0;
   a.play().catch(audioFailure);
 };
}
const ping=menuEffect('assets/ping.wav');
const backSound=menuEffect('assets/Laser2.wav');
const errorSound=menuEffect('assets/u_31vnwfmzt6-error-126627.mp3');
function unavailable(message=''){
 numberText(statusLine,message);
 errorSound();
}
// A button can only be released on the same screen and with the original key.
let heldButton=null;
function cancelPress(){
 if(!heldButton)return;
 heldButton.el.classList.remove('pressed');
 heldButton=null;
}
function releaseButton(e){
 keys.delete(e.code);
 if(!heldButton||heldButton.code!==e.code)return;
 e.preventDefault();
 const {el,screen}=heldButton;
 cancelPress();
 if(!document.hidden&&!menu.hidden&&page===screen&&selected===el&&choices().includes(el))el.activate();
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
// Keep selection under keyboard control even when a pointer moves over the game.
stage.addEventListener('contextmenu',e=>e.preventDefault());
stage.addEventListener('click',e=>{if(e.detail){e.preventDefault();e.stopImmediatePropagation()}},true);
function soundTail(){
 if(!shoutPending)return;
 shoutPending=false;
 shout.play().catch(err=>{shoutPending=err.name==='NotAllowedError';audioFailure(err)});
}
function enterMenu(){
 if(!introActive)return;
 introActive=false;
 film.onerror=null;film.pause();film.removeAttribute('src');film.load();
 if(state==='title')draw();
 stage.classList.remove('intro');menu.inert=false;
 show('home');audible();shoutPending=true;soundTail();play();
}
function tryFilm(){
 film.play().then(()=>{
   if(introActive&&!film.muted)audible();
 }).catch(err=>{
   if(!introActive||err.name==='AbortError'||err.name==='NotSupportedError')return;
   audioFailure(err);
   if(err.name==='NotAllowedError'){
     film.muted=true;
     film.play().catch(e=>{if(introActive&&e.name!=='AbortError')enterMenu()});
   }else enterMenu();
 });
}
function runIntro(){
 menu.inert=true;
 film.onended=enterMenu;
 const sources=['assets/intro1.mp4','assets/intro1.webm'];
 if(!film.canPlayType('video/mp4; codecs="avc1.64001f, mp4a.40.2"'))sources.reverse();
 function loadNext(){
   if(!introActive)return;
   if(!sources.length){
     enterMenu();audioFailure({name:'MediaError'});return;
   }
   film.src=sources.shift();tryFilm();
 }
 film.onerror=loadNext;
 loadNext();
}
function unlockMusic(e){
 if(page==='naming')return;
 if(introActive){
   if(film.muted&&!['Enter','NumpadEnter'].includes(e.code)){
     film.muted=false;tryFilm();
   }
   return;
 }
 if(!alertBox.hidden&&e.code==='Space'){
   e.preventDefault();e.stopImmediatePropagation();
   if(e.repeat)return;
   audible();
   if(!shoutPending)ping();
 }
 if(blocked||shoutPending)audible();
 soundTail();
 if(blocked||(!music.muted&&(gameTrack()?music:menuMusic).paused))play();
}
addEventListener('keydown',unlockMusic,true);
volumes();
const controlArt=['YLOS','ALAS','VASEN','OIKEA','AMMU','TAUKO','MUSIIKKI','KOKORUUTU'];
const buttons=names.map((name,i)=>{
 const b=document.createElement('button');const img=document.createElement('img');img.src='assets/'+controlArt[i]+'.png';img.alt=name;b.append(img,document.createElement('b'));$('#binds').append(b);
 b.activate=()=>{capture=i;refresh();numberText(statusLine,'Paina uutta näppäintä. Esc peruu.');};
 return b;
});
function refresh(){
 buttons.forEach((b,i)=>numberText(b.lastChild,capture===i?'…':pretty(pref.bind[i])));
 $('#syncValue').textContent=(pref.sync?'Päällä':'Pois');
 $('#sync').setAttribute('aria-pressed',String(pref.sync));
 volumes();
}
function show(id,msg=''){
 if(id==='home')menu.hidden=false;
 cancelPress();
 page=id;capture=-1;$('#authors').hidden=id!=='home'||state!=='title'||introActive;
 for(const section of menu.querySelectorAll(':scope > div'))section.hidden=section.id!==page;
 menu.classList.toggle('archive',isArchive(id));
 menu.classList.toggle('hangar',id==='ships');
 $('#back').hidden=isArchive(id)||['home','prepare','ships','difficulty'].includes(id)||state==='pause';
 if(['prepare','ships','difficulty'].includes(id))setupLabels();
 numberText(statusLine,msg);
 refresh();
 if(id==='naming'){
   selected=null;
   $('#saveName').focus({preventScroll:true});
   return;
 }
 if(id==='overwrite'){choose($('#keepSave'));return}
 const first=id==='confirm'?$('#no'):id==='ships'?$(ship?'#carShip':'#canShip'):
   id==='difficulty'?$('#mode'+difficulty):choices()[0];
 choose(first);
}
for(const b of menu.querySelectorAll('[data-page]'))b.activate=()=>{show(b.dataset.page);ping()};
$('#back').activate=()=>{
 if(page==='home')return;
 if(isArchive(page))return archiveBack();
 const from=page;
 show(['ships','difficulty'].includes(from)?'prepare':['video','audio','controls'].includes(from)?'settings':'home');
 if(from==='ships'||from==='difficulty')choose($(from==='ships'?'#pickShip':'#pickMode'));
 backSound();
};
$('#sync').activate=()=>{pref.sync=!pref.sync;refresh()};
$('#save').activate=()=>{
 const saved=write(prefKey,pref);
 numberText(statusLine,saved?'Asetukset tallennettu.':'Tallennus selaimeen epäonnistui.');
 if(saved)ping();else errorSound();
};
$('#reset').activate=()=>{
 pref=defaults();music.muted=menuMusic.muted=false;
 refresh();play();numberText(statusLine,'Oletukset palautettu. Tallenna säilyttääksesi ne.');
};
for(const id of ['bg','fx'])$('#'+id).oninput=e=>{
 pref[id]=Number(e.target.value);volumes();
 if(id==='bg'&&music.muted)toggleMusic();
};
$('#fx').onchange=()=>{if(pref.fx)laserSound()};
let level=1,score=0,levelKills=0;

// All enemies have the same point value. Existing saves already track kills per level.
function levelPoints(kills=levelKills){return kills*cfg.vihollisPisteet}
function refreshScore(){
 numberText($('#runScore'),pointsText(score)+' p');
 numberText($('#levelScore'),'Taso '+level+' · '+pointsText(levelPoints())+' / '+pointsText(cfg.tasoPisteet)+' p');
}
function completeLevel(){
 state='results';sceneTime=0;keys.clear();shots.length=0;fire=0;
 $('#points').hidden=true;
 numberText($('#stageName'),'Diskokaupunki · Taso '+level);
 $('#stageTitle').textContent=level===2?'PELI LÄPÄISTY':'TASO LÄPÄISTY';
 numberText($('#kills'),'Tuhotut viholliset: '+levelKills);
 numberText($('#earned'),'Tason pisteet: '+levelPoints());
 numberText($('#total'),'Yhteensä '+score+' p');
 numberText($('#continue'),level===1?'Seuraavaksi Diskokaupunki · Taso 2':'Enter · Päävalikko');
 if(level===2&&!recordScore())numberText($('#continue'),'Tallennus epäonnistui · Enter päävalikkoon');
 $('#results').hidden=false;
 play();
}
function nextLevel(){
 if(state!=='results')return;
 $('#results').hidden=true;keys.clear();sceneTime=0;
 if(level===2){state='title';show('home');play();return}
 level=2;levelKills=0;elapsed=0;x=240;y=468;resetBattle(true);
 state='level';music.currentTime=0;play();
}
function recordScore(){
 scores.push(score);scores.sort((a,b)=>b-a);scores.length=Math.min(5,scores.length);
 return write(scoreKey,scores);
}
function finish(){
 if(state!=='pause')return '';
 for(const effect of effectList)effect.stop();
 shots.length=0;keys.clear();state='title';
 return recordScore()?'Peli päättyi · '+score+' p':'Peli päättyi. Tulos säilyy vain tämän istunnon.';
}
// Timeline in seconds of visible, unpaused game time.
const exitTime=.60, returnTime=exitTime+2, flyEnd=returnTime+1.12;
const darkTime=flyEnd+.55, levelTime=5;
let sceneTime=0,resumeState='play';
function gameTrack(){return state==='level'||state==='play'}
function advanceScene(dt){
 sceneTime+=dt;
 if(state==='fly'&&sceneTime>flyEnd)effects.rocket.volume(Math.max(0,(darkTime-sceneTime)/(darkTime-flyEnd)));
 if(state==='fly'&&sceneTime>=darkTime){
   effects.rocket.stop();
   state='level';sceneTime-=darkTime;play();
 }
 if(state==='level'&&sceneTime>=levelTime){
   state='play';keys.clear();refreshScore();$('#points').hidden=false;
 }
}
function dim(amount){
 ctx.fillStyle='rgba(0,0,0,'+Math.min(1,Math.max(0,amount))+')';
 ctx.fillRect(0,0,W,H);
}
function distantFlight(){
 const p=(sceneTime-returnTime)/(flyEnd-returnTime);
 if(p<0||p>=1)return;
 // Face the travel direction. The rocket flame trails above and to the right.
 const frame=Math.floor(flight*16)%8;
 ctx.save();
 ctx.translate(Math.round(W+110-(W+220)*p),Math.round(-95+1270*p));
 ctx.rotate(-Math.atan2(1270,W+220));ctx.scale(-1,1);
 ctx.drawImage(ship?carNormal:normal,frame%4*256,Math.floor(frame/4)*144,256,144,-96,-54,192,108);
 ctx.restore();
}
function launch(){
 const p=Math.min(1,sceneTime/exitTime);
 if(p<1){
   const f=Math.floor(flight*16)%8;
   ctx.drawImage(ship?carNormal:normal,f%4*256,Math.floor(f/4)*144,256,144,
    Math.round(215+(W-215)*(.28*p+.72*p*p)),Math.round(400+10*Math.sin(flight*3)-134*p*p),768,432);
 }
 if(sceneTime>flyEnd)dim((sceneTime-flyEnd)/(darkTime-flyEnd));
}
// Bitmap capitals share the main logo's grid. Positions and cell sizes are integers.
Object.assign(glyph,{
 U:[99,99,99,99,99,99,99,127,62],
 P:[126,127,99,99,127,126,96,96,96],
 N:[99,115,123,123,111,111,103,99,99],
 T:[127,127,28,28,28,28,28,28,28],
});
// Match the 343 × 93 menu artwork using the game's own pixel alphabet.
Object.assign(glyph,{
 H:[99,99,99,127,127,99,99,99,99],
 V:[99,99,99,99,99,54,54,28,8],
 M:[99,119,127,127,107,99,99,99,99],
 L:[96,96,96,96,96,96,96,127,127],
 Y:[99,99,99,54,28,28,28,28,28],
 Ä:[54,0,62,99,99,127,127,99,99]
});
for(const id of ['replaceSave','keepSave','yes','no']){
 const button=$('#'+id),label=button.textContent;
 const g=layer(343,93);
 g.fillStyle='#000';g.fillRect(10,10,333,83);
 g.fillStyle='#ff00ff';g.fillRect(0,0,333,83);
 g.fillStyle='#ff9700';g.fillRect(5,5,323,73);
 const chars=[...label.toUpperCase()];
 const width=c=>c===' '?3:c==='I'?5:7;
 const units=chars.reduce((sum,c)=>sum+width(c)+1,0)-1;
 const scale=Math.min(4,Math.floor(290/units));
 for(const [offset,color] of [[3,'#ff00ff'],[0,'#000']]){
   g.fillStyle=color;
   let left=Math.floor((333-units*scale)/2)+offset;
   for(const c of chars){
     const n=width(c);
     if(c!==' ')glyph[c].forEach((bits,j)=>{
       for(let i=0;i<n;i++)if(bits&(1<<(n-i-1)))g.fillRect(left+i*scale+Math.min(0,j*4-8),17+j*5,scale,5);
     });
     left+=(n+1)*scale;
   }
 }
 button.setAttribute('aria-label',label);
 button.textContent='';button.append(g.canvas);
}
function pixelLine(text,top,unit,ink){
 const width=c=>c===' '?3:c==='I'?5:7;
 const start=Math.round((W-unit*([...text].reduce((n,c)=>n+width(c)+1,0)-1))/2);
 for(const [dy,color] of [[unit,'#150624'],[0,ink]]){
   ctx.fillStyle=color;
   let left=start;
   for(const c of text){
     const n=width(c);
     if(/[0-9]/.test(c)){
       if(dy===0)drawDigits(c,left,top-unit,unit*11);
     }else if(c!==' ')glyph[c].forEach((bits,j)=>{
       for(let i=0;i<n;i++)if(bits&(1<<(n-i-1)))ctx.fillRect(left+i*unit,top+dy+j*unit,unit,unit);
     });
     left+=(n+1)*unit;
   }
 }
}
function levelCard(){
 dim(.35);
 ctx.globalAlpha=Math.min(1,sceneTime/.28,(levelTime-sceneTime)/.35);
 pixelLine('DISKOKAUPUNKI',405,13,'#ffdf45');
 pixelLine('TASO '+level,579,9,'#ffffff');
 ctx.globalAlpha=1;
 dim(1-sceneTime/.36);
}

function start(fresh){
 if(state!=='title'&&state!=='pause')return;
 if(fresh){
   finish();nextShot=0;level=1;score=0;levelKills=0;x=240;y=468;sceneTime=fire=elapsed=0;resetBattle();shots.length=0;music.currentTime=0;
 }
 keys.clear();state=fresh?'fly':resumeState;menu.hidden=true;$('#authors').hidden=true;
 $('#points').hidden=state!=='play';
 if(fresh)effects.rocket.trigger();
 else {flight=pausedFlight;nextShot=performance.now()+pausedCooldown;for(const effect of effectList)effect.resume()}
 document.activeElement?.blur();last=performance.now();play();
}
function stop(){
 if(!['fly','level','play'].includes(state))return;
 for(const effect of effectList)effect.pause();
 pausedCooldown=Math.max(0,nextShot-performance.now());pausedFlight=flight;
 resumeState=state;state='pause';keys.clear();menu.hidden=false;$('#points').hidden=true;show('pause');play();
}
$('#endRun').activate=()=>{show('confirm');ping()};
$('#no').activate=()=>{show('pause');backSound()};
$('#yes').activate=()=>{const result=finish();show('home',result);play();ping()};
$('#quit').activate=()=>{
 if(state!=='pause'){show('home');unavailable('Ei käynnissä olevaa peliä.');return}
 show('home',finish());
};
go.activate=()=>{show('prepare');ping()};
$('#launchGame').activate=()=>start(true);
for(const id of ['returnHome','cancelShip','cancelMode'])$('#'+id).activate=()=>$('#back').activate();
for(const [i,id] of ['canShip','carShip'].entries()){
 $('#'+id).activate=()=>{
   if(i===1&&lifetime<cfg.autoRaja)return unavailable();
   ship=i;show('prepare');ping();
 };
}
cfg.vaikeudet.forEach((mode,i)=>{
 $('#mode'+i).activate=()=>{difficulty=i;show('prepare');ping()};
});
$('#resume').activate=()=>start(false);
initArchive();
show('home');
runIntro();
function toggleMusic(){
 menuMusic.muted=music.muted=!music.muted;play();
}
async function toggleFull(){
 if(!document.fullscreenEnabled)return errorSound();
 try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
 catch{errorSound()}
}
let nextShot=0,pausedCooldown=0,pausedFlight=0;
function shoot(){
 const now=performance.now();
 if(now<nextShot)return;
 nextShot=now+150;fire=.2;
 laserSound();
 shots.push({x:x+229,y:y+70,age:0});
}
addEventListener('keydown',e=>{
 const k=e.code;
 if(introActive){
   if(['Enter','NumpadEnter'].includes(k)){e.preventDefault();if(!e.repeat)enterMenu()}
   return;
 }
 if(page==='naming'&&state==='pause')return editName(e);
 if(!k||e.altKey||e.ctrlKey||e.metaKey||state==='loading')return;
 if(state==='results'){
   e.preventDefault();
   if(!e.repeat&&level===2&&sceneTime>=.5&&['Enter','NumpadEnter','Escape'].includes(k))nextLevel();
   return;
 }
 if(state==='over'){
   e.preventDefault();
   if(!e.repeat&&overAge>=.5&&['Enter','NumpadEnter','Escape'].includes(k)){
     for(const effect of effectList)effect.stop();
     state='title';$('#over').hidden=true;show('home');play();
   }
   return;
 }
 if(k==='Tab'&&capture<0){e.preventDefault();return}
 if(capture>=0){
   e.preventDefault();if(e.repeat)return;
   if(k==='Escape'){capture=-1;refresh();numberText(statusLine,'');return}
   if(/^(Shift|Alt|Control|Meta|Tab|CapsLock|Unidentified)/.test(k)){unavailable('Valitse toinen näppäin.');return}
   if(pref.bind.some((key,i)=>i!==capture&&key===k)){unavailable('Näppäin on jo käytössä. Valitse toinen.');return}
   pref.bind[capture]=k;capture=-1;refresh();numberText(statusLine,'Muutos käytössä. Tallenna asetuksissa.');return;
 }
 const action=pref.bind.indexOf(k);
 if(state==='fly'||state==='level'){
   e.preventDefault();
   if(e.repeat)return;
   if(k==='Escape'||action===5)stop();
   else if(action===6)toggleMusic();
   else if(action===7)toggleFull();
   return;
 }
 if(state!=='play'){
   if(heldButton){
     e.preventDefault();
     if(k==='Escape'&&!e.repeat)cancelPress();
     return;
   }
   if(k==='Escape'){e.preventDefault();if(!e.repeat){if(page==='confirm')$('#no').activate();else if(page==='pause')start(false);else if(page!=='home')$('#back').activate()}return}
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

     if(selected?.matches('input'))return selected.focus();
     if(list.includes(selected)){
       heldButton={code:k,el:selected,screen:page};
       selected.classList.add('pressed');
     }
     return;
   }
   if(action===6||action===7){e.preventDefault();if(!e.repeat)(action===6?toggleMusic:toggleFull)();return}
   if(action===5&&page==='pause'){e.preventDefault();if(!e.repeat)start(false);return}
   return;

 }
 if(k==='Escape'||action>=0)e.preventDefault();
 if(e.repeat)return;
 if(k==='Escape'||action===5)return stop();
 if(action===6)return toggleMusic();
 if(action===7)return toggleFull();
 if(fall)return;
 if(action===4&&!keys.has(k))shoot();
 if(action>=0)keys.add(k);
});
addEventListener('keyup',releaseButton);
addEventListener('blur',()=>{cancelPress();stop()});
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelPress();stop()}last=performance.now();play()});
function update(dt){
 if(state==='results'){
   sceneTime+=dt;
   if(level===1&&sceneTime>=cfg.yhteenvetoSekunnit)nextLevel();
   return;
 }
 if(state==='over'){overAge+=dt;return}
 if(state==='fly'||state==='level'){time+=dt;flight+=dt;advanceScene(dt);return}
 if(state!=='play'){time+=dt;flight+=dt;return}
 if(fall){crashStep(dt);return}
 if(levelPoints()>=cfg.tasoPisteet){completeLevel();return}
 // Small substeps prevent fast lasers crossing an enemy between frames.
 while(dt>0&&!fall){
   const stepTime=Math.min(dt,1/120);dt-=stepTime;
   time+=stepTime;flight+=stepTime;elapsed+=stepTime;
   const dx=keys.has(pref.bind[3])-keys.has(pref.bind[2]),dy=keys.has(pref.bind[1])-keys.has(pref.bind[0]);
   const step=stepTime*670/(Math.hypot(dx,dy)||1);
   x=Math.max(0,Math.min(W-256,x+step*dx));y=Math.max(0,Math.min(H-144,y+step*dy));
   combatStep(stepTime);
   if(state==='results')return;
 }
 // Use the same cooldown as single presses. Never replay missed shots after a slow frame.
 if(!fall&&keys.has(pref.bind[4]))shoot();
}
function scroll(img,speed,top){
 const offset=Math.floor(time*speed)%W;
 ctx.drawImage(img,-offset,top);ctx.drawImage(img,W-offset,top);
}
function rooftops(layer,speed,top,roofs,period,phase){
 const distance=Math.floor(time*speed),first=Math.floor(distance/W);
 for(let tile=first;tile<=first+1;tile++){
   const origin=tile*W-distance;
   ctx.drawImage(layer.canvas,origin,top);
   if(state!=='title'||page!=='home'||introActive||tile%period!==phase||
      !roofs.length||!roofCar.naturalWidth)continue;
   const roof=roofs[Math.floor(tile/period)%roofs.length];
   const left=origin+roof.left,deck=top+roof.top-13;
   if(left>=W||left+roof.width<=0)continue;
   const w=Math.round(roof.width*5/6),h=Math.round(w*roofCar.naturalHeight/roofCar.naturalWidth);
   ctx.fillStyle=layer===near?'#030414':'#100d32';ctx.fillRect(left+4,deck,roof.width-8,13);
   ctx.fillStyle='#59489c';ctx.fillRect(left+4,deck,roof.width-8,2);
   ctx.drawImage(roofCar,left+Math.round((roof.width-w)/2),deck-h+1,w,h);
 }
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
 scroll(city,12,0);
 if(state==='fly')distantFlight();
 rooftops(middle,49,430,midRoofs,3,0);rooftops(near,140,710,parkingRoofs,5,1);
 if(state==='fly'){launch();return}
 const title=state==='title'||state==='pause', shooting=state==='play'&&fire>0;
 if(state==='over'||state==='results'){dim(.74);return}
 if(state==='play'){drawPickup();drawEnemies()}
 if(title&&isArchive(page)){dim(.64);return}
 if(title&&page==='ships'){
   dim(.55);
   const f=Math.floor(flight*12)%8;
   for(const [id,pic] of [['canShip',normal],['carShip',garageCar]]){
     const g=$('#'+id+' canvas').getContext('2d');
     g.clearRect(0,0,256,144);
     if(pic===garageCar){
       g.imageSmoothingEnabled=false;
       const frame=Math.floor(flight*10)%5;
       g.drawImage(pic,frame*436,0,436,724,79,-16,98,163);
     }else g.drawImage(pic,f%4*256,Math.floor(f/4)*144,256,144,0,0,256,144);
   }
   return;
 }
 if(title){
   ctx.fillStyle='#05022066';ctx.fillRect(0,0,W,H);
   ctx.drawImage(pixelLogo.canvas,130,62,1152,192);
   sparkle(196,80,23);sparkle(1185,207,17);sparkle(772,81,14);
 }
 if(state==='play'&&fall){drawCrash();drawVitals();return}
 if(state==='play'&&shield>0&&Math.floor(shield*8)%2)ctx.globalAlpha=.24;
 const frame=shooting?Math.min(2,Math.floor((.2-fire)*15)):Math.floor(flight*12)%8;
 const size=title?3:1;
 ctx.drawImage(ship?(shooting?carAttack:carNormal):(shooting?attack:normal),frame%4*256,Math.floor(frame/4)*144,256,144,
   title?215:Math.round(x),title?Math.round(400+10*Math.sin(flight*3)):Math.round(y),256*size,144*size);
 ctx.globalAlpha=1;
 if(state==='level'){levelCard();return}
 if(!title)for(const s of shots){
   ctx.drawImage(laser,Math.floor(s.age*24)%4*104,0,104,64,Math.round(s.x)-6,Math.round(s.y)-32,104,64);
 }
 if(state==='play')drawVitals();
}
function tick(now){
 const delta=Math.max(0,(now-last)/1000);last=now;
 const dt=['fly','level','results'].includes(state)?delta:Math.min(.25,delta);
 if(introActive||document.hidden){requestAnimationFrame(tick);return}
 if(state==='pause')flight+=dt;else update(dt);
 draw();
 if(pref.sync||document.hidden)requestAnimationFrame(tick);
 else setTimeout(()=>tick(performance.now()),8);
}
// Build matching sheets once, retaining the original staff and its firing position.
function makeCarSheet(pic,count,car,exhaust=true){
 const g=layer(pic.naturalWidth,pic.naturalHeight);
 g.imageSmoothingEnabled=false;
 for(let i=0;i<count;i++){
   const a=i%4*256,b=Math.floor(i/4)*144;
   g.save();g.translate(a,b);
   if(exhaust)g.drawImage(pic,a,b+91,76,41,33,92,72,34);
   g.save();g.translate(211,0);g.scale(-1,1);
   g.drawImage(car,0,72,116,69);
   g.restore();
   g.drawImage(pic,a,b,256,81,0,0,256,81);
   g.restore();
 }
 return g.canvas;
}
const art=cfg.kuvat;
Promise.all([art.taivas,art.kaupunki,art.lento,art.ammunta,art.laser,art.elamat,art.vihollinen,art.hattu,art.vihollinen2,art.ammus2,art.savu,art.terveys,art.partikkelit,'luvut.png',art.auto,art.autoValikko].map(file=>new Promise((resolve,reject)=>{
 const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(file);img.src='assets/'+file;
}))).then(images=>{
 [sky,city,normal,attack,laser,lifePic,enemyPic,hatPic,enemy2Pic,shot2Pic,smokePic,healthPic,particlePic,digitSheet]=images;
 const car=images[images.length-2];garageCar=images[images.length-1];
 carNormal=makeCarSheet(normal,8,car);
 carAttack=makeCarSheet(attack,3,car);
 carCrash=makeCarSheet(normal,1,car,false);
 const extended=layer(W,H);extended.drawImage(city,0,700,W,1,0,700,W,380);extended.drawImage(city,0,0);city=extended.canvas;
 state='title';go.disabled=false;if(page==='home')show('home');draw();
 requestAnimationFrame(tick);
}).catch(file=>{enterMenu();go.textContent='LATAUSVIRHE';numberText($('#note'),'Tarkista assets/'+file)});
