'use strict';
const cfg=peliAsetukset;
const foes=[], hats=[], sparks=[], impacts=[], smoke=[];
let lives,energy,shield,fall,waveDelay,previousRoute,overAge;
const between=(lo,hi)=>lo+Math.random()*(hi-lo);
let pickup,pickupDelay,healFlash;
function pickupInterval(){
 return between(cfg.tolkki.valiMin,cfg.tolkki.valiMax);
}
function updatePickup(dt){
 healFlash=Math.max(0,healFlash-dt);
 pickupDelay-=dt;
 if(!pickup&&pickupDelay<=0){
   const base=between(115,H-140);
   pickup={x:W+30,y:base,base,age:0};
   pickupDelay=pickupInterval();
 }
 if(!pickup)return;
 const item=pickup;
 item.x-=cfg.tolkki.nopeus*dt;
 item.age+=dt;
 item.y=item.base+24*Math.sin(item.age*3);
 if(item.x < -30){pickup=null;return}
 // Collect with the rider or can, excluding the rocket flame and laser.
 const dx=item.x-x,dy=item.y-y;
 if((dx>=60&&dx<=236&&dy>=36&&dy<=180)||(dx>=70&&dx<=203&&dy>=-35&&dy<=120)){
   pickup=null;
   energy=Math.min(cfg.energia,energy+cfg.energia*cfg.tolkki.osuus);
   healFlash=.45;
   effects.juoma.trigger();effects.gem.trigger();
 }
}
function drawPickup(){
 if(!pickup)return;
 const cx=Math.round(pickup.x),cy=Math.round(pickup.y);
 ctx.save();
 // A smooth 1.5-second pulse, always fully visible.
 const pulse=.5-.5*Math.cos(pickup.age*2*Math.PI/1.5);
 ctx.shadowColor='#62ff80';ctx.shadowBlur=8+4*pulse;
 ctx.filter='brightness('+(1+.09*pulse)+')';
 ctx.drawImage(healthPic,cx-28,cy-50,56,100);
 ctx.restore();
}
function resetBattle(keepPlayer=false){
 pickup=null;pickupDelay=pickupInterval();healFlash=0;
 foes.length=hats.length=sparks.length=impacts.length=smoke.length=0;
 if(!keepPlayer){lives=cfg.varaelamat;energy=cfg.energia}
 shield=0;fall=null;
 waveDelay=.65;previousRoute=-1;overAge=0;fire=0;
}
function spawnWave(){
 const count=Math.floor(between(cfg.ryhmaMin,cfg.ryhmaMax+1));
 const type=(previousRoute+1+Math.floor(Math.random()*(previousRoute<0?4:3)))%4;
 previousRoute=type;
 const mode=cfg.vaikeudet[difficulty];
 const speed=between(cfg.vihollisNopeusMin,cfg.vihollisNopeusMax)*mode.nopeus;
 const amp=between(105,245),base=between(amp+110,H-amp-110);
 const phase=between(0,Math.PI*2),period=between(690,1250);
 const route={type,speed,base,amp,phase,period,sign:Math.random()<.5?1:-1};
 const looper=Math.random()<cfg.silmukka?Math.floor(Math.random()*count):-1;
 for(let i=0;i<count;i++){
   const distance=-330-i*180;
   foes.push({variant:Math.random()<cfg.vihu2Osuus[level-1]?2:1,route,distance,x:W+82-distance,y:base,frame:Math.random()*5,
     fireAt:Math.random()<cfg.ennakkoHeitto?between(-290,-155):between(320,930),
     fired:false,extra:mode.lisa,interval:mode.vali,seen:false,
     canLoop:i===looper||(mode.paluu>0&&Math.random()<mode.paluu)});
 }
 waveDelay=between(cfg.ryhmaValiMin,cfg.ryhmaValiMax);
}
// A returning rider traces two half circles connected by a straight pass.
function turnBack(f,dt){
 const l=f.loop;
 l.distance+=dt*f.route.speed;
 const d=l.distance,r=l.radius,arc=Math.PI*r,span=l.front-l.left;
 if(d<arc){
   f.x=l.left-r*Math.sin(d/r);
   f.y=l.y+l.side*r*(1-Math.cos(d/r));
   f.right=d>arc/2;
 }else if(d<arc+span){
   f.x=l.left+d-arc;f.y=l.y+l.side*2*r;f.right=true;
 }else if(d<2*arc+span){
   const t=(d-arc-span)/r;
   f.x=l.front+r*Math.sin(t);
   f.y=l.y+l.side*r*(1+Math.cos(t));
   f.right=t<Math.PI/2;
 }else{
   f.x=l.front-(d-2*arc-span);f.y=l.y;f.right=false;
 }
}
function moveFoe(f,dt){
 if(f.loop){f.frame+=dt*10;turnBack(f,dt);return}
 const r=f.route;
 f.distance+=dt*r.speed;
 const d=f.distance,t=d/r.period*2*Math.PI+r.phase;
 f.x=W+82-d;
 let z;
 switch(r.type){
   case 0:z=Math.sin(t);break;
   case 1:z=.7*Math.sin(t*.64)+.30*Math.sin(t*1.6);break;
   case 2:z=Math.tanh(2.1*Math.sin(t*.71));break;
   default:z=Math.cos(t*.8);f.x+=65*Math.sin(t*.8);break;
 }
 // Keep the formation's horizontal speed and vertical limits.
 if(f.variant===2)z=.62*z+.38*Math.sin(1.35*t+Math.PI/2);
 f.y=r.base+r.sign*r.amp*z;f.frame+=dt*10;
 if(f.canLoop&&f.seen&&f.x<x+65&&f.x>50&&x<W-380){
   f.canLoop=false;
   f.loop={left:f.x,radius:Math.min(106,f.x-10),front:Math.min(W-180,x+between(385,570)),
           y:f.y,side:f.y<H/2?1:-1,distance:0};
 }
 // Aim once at release. The group stays on its own course.
 if(!f.fired&&d>=f.fireAt&&f.x>x+345){
   if(f.extra>0){
     f.extra--;
     f.fireAt=d+f.interval*r.speed;
   }else f.fired=true;
   effects.whip.trigger();
   const angle=Math.atan2(y+79-(f.y-42),x+137-(f.x-35));
   hats.push({variant:f.variant,x:f.x-35,y:f.y-42,vx:cfg.hattuNopeus*Math.cos(angle),
     vy:cfg.hattuNopeus*Math.sin(angle),age:0});
 }
}
function burst(cx,cy){
 effects.explosion.trigger();
 for(let i=0;i<16;i++){
   const a=between(0,6.284),speed=between(45,305);
   sparks.push({x:cx,y:cy,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,
     color:['#ffea54','#91faff','#ff54cf','#fff'][i%4],enemy:true,life:between(.66,.92)});
 }
}
function hurt(amount){
 if(shield>0||fall||state!=='play')return;
 effects.hero.trigger();
 energy=Math.max(0,energy-amount);
 if(energy){shield=cfg.osumaSuoja;return}
 effects.crash.trigger();
 keys.clear();fire=0;
 fall={age:0,px:x,py:y,angle:0,puff:0};
}
function endFlight(){
 if(lives>0){
   lives--;energy=cfg.energia;shield=cfg.paluuSuoja;keys.clear();
   fall=null;smoke.length=0;
 }else{
   state='over';overAge=0;keys.clear();$('#points').hidden=true;
   const saved=recordScore();
   numberText($('#finalScore'),score+' p'+(saved?'':' · Tallennus epäonnistui'));
   $('#over').hidden=false;play();
 }
}
function crashStep(dt){
 // Freeze the world and retain x/y for the exact return position.
 const c=fall;
 c.age+=dt;
 c.angle=Math.min(1.38,c.age*2.35);
 c.px=x+Math.min(135,W-256-x)*(1-Math.exp(-4*c.age));
 c.py=y-175*c.age+1060*c.age*c.age;
 c.puff-=dt;
 if(c.puff<=0){
   c.puff+=.026;
   smoke.push({x:c.px+128-49*Math.cos(c.angle)-36*Math.sin(c.angle),
    y:c.py+72-49*Math.sin(c.angle)+36*Math.cos(c.angle),age:0,drift:between(-90,-25)});
 }
 for(const p of smoke){p.age+=dt;p.x+=p.drift*dt;p.y-=95*dt}
 while(smoke.length&&smoke[0].age>.7)smoke.shift();
 if(c.py>=H+70)endFlight();
}
const impactDuration=.48, enemyImpactDuration=impactDuration+.5;
// Older saves have no duration and retain their original timing.
function impactLifetime(p){return p.duration||impactDuration}
function createImpact(hit,projectile){
 const count=projectile?7:11, size=projectile?75:125;
 const rotation=between(0,2*Math.PI);
 // Pick directions once so pausing and redrawing never shuffle the sparks.
 const rays=Array.from({length:count},(_,i)=>{
   const angle=rotation+(i+between(-.18,.18))*2*Math.PI/count;
   const radius=size*between(.7,1.04)*(projectile?1:2);
   return {dx:radius*Math.cos(angle),dy:radius*Math.sin(angle),phase:i*3%8};
 });
 impacts.push({x:Math.min(W-1,hit.x),y:hit.y,age:0,size,rays,duration:projectile?impactDuration:enemyImpactDuration});
}
function drawImpact(p){
 const t=p.age/impactLifetime(p),frame=p.age*24/impactDuration;
 const fade=Math.min(1,(1-t)*1.8);
 // Fast initial expansion, gradually slowing with a slight downward arc.
 const spread=t*(2-t),drop=p.size*.18*t*t;
 const width=Math.round(p.size*(.29-.14*t));
 for(const ray of p.rays){
   const cx=p.x+ray.dx*spread,cy=p.y+ray.dy*spread+drop;
   ctx.globalAlpha=fade*.85;
   strip(particlePic,8,frame+ray.phase,cx,cy,width,width);
 }
 ctx.globalAlpha=fade;
 strip(particlePic,8,frame,p.x,p.y,p.size,p.size);
}
function combatStep(dt){
 for(let i=impacts.length-1;i>=0;i--){
   if((impacts[i].age+=dt)>=impactLifetime(impacts[i]))impacts.splice(i,1);
 }
 updatePickup(dt);
 shield=Math.max(0,shield-dt);
 fire=Math.max(0,fire-dt);
 waveDelay-=dt;if(waveDelay<=0)spawnWave();
 for(const f of foes)moveFoe(f,dt);
 for(let i=shots.length-1;i>=0;i--){
   const s=shots[i],tail=s.x;
   s.x+=dt*cfg.laserNopeus;s.age+=dt;
   // Only the visible part of the laser can hit. Resolve the closest target first.
   const tip=Math.min(W,s.x+88);
   let hit=null,edge=Infinity,projectile=false;
   for(const f of foes){
     const left=f.x-43;
     if(f.seen&&left<edge&&left<tip&&f.x+43>=tail&&Math.abs(f.y-s.y)<72){
       hit=f;edge=left;
     }
   }
   for(const a of hats){
     const left=a.x-23;
     if(left<edge&&left<tip&&a.x+23>=tail&&Math.abs(a.y-s.y)<24){
       hit=a;edge=left;projectile=true;
     }
   }
   if(hit){
     createImpact(hit,projectile);
     if(projectile){
       hats.splice(hats.indexOf(hit),1);
       for(let j=0;j<7;j++){
         const angle=j*2*Math.PI/7;
         sparks.push({x:hit.x,y:hit.y,vx:150*Math.cos(angle),vy:150*Math.sin(angle),life:.16,color:'#88faff'});
       }
     }else{
       burst(hit.x,hit.y);foes.splice(foes.indexOf(hit),1);
       levelKills++;score+=cfg.vihollisPisteet;creditPoints(cfg.vihollisPisteet);
       // Resolve victory before any other hits or damage in this step.
       if(levelPoints()>=cfg.tasoPisteet){completeLevel();return}
       refreshScore();
     }
   }
   if(hit||s.x>W)shots.splice(i,1);
 }
 for(let i=foes.length-1;i>=0;i--){
   const f=foes[i];
   if(f.x < -90){foes.splice(i,1);continue}
   if(!shield&&Math.abs(f.x-x-141)<107&&Math.abs(f.y-y-74)<112){
     burst(f.x,f.y);foes.splice(i,1);hurt(cfg.tormaysVahinko);if(fall)return;
   }
 }
 for(let i=hats.length-1;i>=0;i--){
   const a=hats[i];a.age+=dt;a.x+=dt*a.vx;a.y+=dt*a.vy;
   // Only the rider and the can are vulnerable. Exclude flame and sceptre.
   const dx=a.x-x,dy=a.y-y;
   const hit=(dx>78&&dx<221&&dy>78&&dy<139)||(dx>90&&dx<185&&dy>9&&dy<=78);
   if(hit||a.x< -40||a.y< -40||a.y>H+40)hats.splice(i,1);
   if(hit){hurt(cfg.hattuVahinko);if(fall)return}
 }
 for(let i=sparks.length-1;i>=0;i--){
   const a=sparks[i];a.life-=dt;a.x+=a.vx*dt;a.y+=a.vy*dt;a.vy+=(a.enemy?200:380)*dt;
   if(a.life<=0)sparks.splice(i,1);
 }
}
function strip(img,n,frame,cx,cy,w,h){
 const j=Math.floor(frame)%n,left=Math.round(img.naturalWidth*j/n);
 const right=Math.round(img.naturalWidth*(j+1)/n);
 ctx.drawImage(img,left,0,right-left,img.naturalHeight,Math.round(cx-w/2),Math.round(cy-h/2),w,h);
}
// Cache outlined frames. The second sheet has extra padding around each sprite.
let projectileTiles;
function outlinedFrames(pic,count,size){
 return Array.from({length:count},(_,frame)=>{
   const g=layer(76,76);
   const left=Math.round(pic.naturalWidth*frame/count);
   const right=Math.round(pic.naturalWidth*(frame+1)/count);
   const offset=Math.round((76-size)/2);
   g.imageSmoothingEnabled=false;
   const blit=(dx,dy)=>g.drawImage(pic,left,0,right-left,pic.naturalHeight,
     offset+dx,offset+dy,size,size);
   for(const [dx,dy] of [[-3,0],[3,0],[0,-3],[0,3],[-2,-2],[-2,2],[2,-2],[2,2]])blit(dx,dy);
   g.globalCompositeOperation='source-in';g.fillStyle='#ff88df';g.fillRect(0,0,76,76);
   g.globalCompositeOperation='source-over';blit(0,0);
   return g.canvas;
 });
}
function drawEnemies(){
 if(!projectileTiles)projectileTiles={
   1:outlinedFrames(hatPic,cfg.hattuRuutuja,66),
   2:outlinedFrames(shot2Pic,cfg.ammus2Ruutuja,125)
 };
 for(const f of foes){
   if(f.x-43<W&&f.x+43>0)f.seen=true;
   if(f.right){ctx.save();ctx.translate(Math.round(f.x),0);ctx.scale(-1,1)}
   strip(f.variant===2?enemy2Pic:enemyPic,cfg.vihollisRuutuja,f.frame,f.right?0:f.x,f.y,126,210);
   if(f.right)ctx.restore();
 }
 for(const a of hats){

   const hatTiles=projectileTiles[a.variant||1];
   const frame=Math.floor(a.age*15)%hatTiles.length;
   ctx.drawImage(hatTiles[frame],Math.round(a.x)-38,Math.round(a.y)-38);
 }
 for(const p of impacts)drawImpact(p);
 ctx.globalAlpha=1;
 for(const p of sparks){
   ctx.globalAlpha=p.enemy?Math.min(1,p.life/.4):1;
   ctx.fillStyle=p.color;ctx.fillRect(Math.round(p.x),Math.round(p.y),6,6);
 }
 ctx.globalAlpha=1;
}
function drawCrash(){
 for(const p of smoke){
   const w=Math.round(34+p.age*90);
   ctx.globalAlpha=Math.min(1,(.7-p.age)*3);
   ctx.drawImage(smokePic,Math.round(p.x-w/2),Math.round(p.y-w/2),w,w);
 }
 ctx.globalAlpha=1;
 ctx.save();ctx.translate(fall.px+128,fall.py+72);ctx.rotate(fall.angle);
 ctx.translate(-128,-72);
 if(ship===1){ctx.drawImage(carCrash,0,0,256,144,0,0,256,144);ctx.restore();return}
 // Use frame zero, clipping away the flame below the cape.
 ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(256,0);ctx.lineTo(256,144);
 ctx.lineTo(84,144);ctx.lineTo(77,111);ctx.lineTo(83,88);ctx.lineTo(0,88);ctx.closePath();ctx.clip();
 ctx.drawImage(normal,0,0,256,144,0,0,256,144);ctx.restore();
}
function drawVitals(){
 ctx.save();
 ctx.globalAlpha=x<270&&y>800&&!fall?0.6:1;
 ctx.fillStyle='#06031cdd';ctx.fillRect(22,920,254,138);
 ctx.drawImage(lifePic,32,925,84,84);
 drawDigits(lives,126,936,63);
 const ratio=energy/cfg.energia;
 ctx.fillStyle=healFlash>0?'#64ff84':'#cbd3ff';ctx.fillRect(34,1016,230,30);
 ctx.fillStyle='#150c24';ctx.fillRect(37,1019,224,24);
 ctx.fillStyle='hsl('+Math.round(120*ratio)+',95%,51%)';
 ctx.fillRect(40,1022,Math.round(218*ratio),18);
 ctx.fillStyle='#ffffff55';ctx.fillRect(40,1022,Math.round(218*ratio),4);
 ctx.restore();
}
