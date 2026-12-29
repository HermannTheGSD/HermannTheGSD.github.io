'use strict';
// Talot, tähdet, kattopaikat ja pikseliotsikko. 
function createScenery(W,layer,cfg){
const near=layer(W,370), middle=layer(W,650), logo=layer(1440,240);
const parkingRoofs=[],midRoofs=[];
const roofCar=new Image();
roofCar.src='assets/'+cfg.kuvat.auto;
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
    else if(!front&&b>64&&b<249){
      midRoofs.push({left:a,top:b,width:w});
    }
    else if(front&&b>=145&&b<=240){
      parkingRoofs.push({left:a,top:b,width:w});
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
// Quantize the logo to a 4x pixel grid before the final nearest-neighbour blit.
const pixelLogo=layer(288,48);
pixelLogo.imageSmoothingEnabled=false;
pixelLogo.drawImage(logo.canvas,0,0,288,48);
return {near,middle,stars,parkingRoofs,midRoofs,roofCar,pixelLogo,glyph};
}
