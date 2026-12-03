/* Browser adapter for the original ShepRestore C++ engine. No network image processing. */
'use strict';
(() => {
const round = x => {const a=Math.floor(x), d=x-a;return d===.5?a+(a%2):Math.round(x)};
function curve(stats,auto,ev,shadows,lights,contrast){
 const table=new Uint8Array(256), exponent=2**(.85*contrast), gain=2**(ev+.55*auto*stats[1]);
 for(let i=0;i<256;i++){
  let x=(i/255)**(1+.55*stats[4]*auto), linear=x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  linear=linear*gain/(1+linear*(gain-1));x=linear<=.0031308?12.92*linear:1.055*linear**(1/2.4)-.055;
  x=Math.max(0,Math.min(1,x)); const g=2**(2.2*(shadows*(1-x)**2+lights*x*x));x=x*g/(1+x*(g-1));
  const left=x**exponent;table[i]=round(255*left/(left+(1-x)**exponent));
 }return table;
}
function number(q,k,min,max,integer=false){const v=Number(q[k]);if(q[k]==null||!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))throw Error('Invalid '+k);return v}
class Engine {
 constructor(module){this.module=module;this.frame=null;this.e=null;}
 alloc(bytes){const ptr=Math.ceil(this.top/16)*16,end=ptr+bytes;if(!Number.isSafeInteger(end)||end>1073741824)throw Error('Image exceeds available processing memory.'); const memory=this.e.memory;
 if(end>memory.buffer.byteLength){try{memory.grow(Math.ceil((end-memory.buffer.byteLength)/65536))}catch{throw Error('Not enough browser memory. Try a smaller image.')}}this.top=end;return ptr;}
 b(p,n){return new Uint8Array(this.e.memory.buffer,p,n)}
 f(p,n){return new Float32Array(this.e.memory.buffer,p,n)}
 open(w,h,raw){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>16384||h>16384||w*h>16000000||!(raw instanceof Uint8Array)||raw.length!==3*w*h)throw Error('Invalid image dimensions or maximum 16 MP exceeded.');
  // New instance on image replacement: memory can be reclaimed and never grows across images.
  this.frame=null;this.e=null;this.e=new WebAssembly.Instance(this.module,{}).exports;this.top=this.e.__heap_base.value;
  const n=w*h, lw=Math.max(1,round(w*Math.min(1,120/Math.max(w,h)))),lh=Math.max(1,round(h*Math.min(1,120/Math.max(w,h)))),gw=Math.ceil(w/4),gh=Math.ceil(h/4),m=gw*gh,lm=lw*lh;
  const alloc=k=>this.alloc(k),src=alloc(3*n),clean=alloc(3*n),detail=alloc(3*n),example=alloc(3*n),imported=alloc(3*n),stats=alloc(20),light=alloc(4*lm),balance=alloc(8),grid=alloc(3*m),lut=alloc(768);
  const base=this.top, y=alloc(4*n),work=alloc(28*n);this.b(src,3*n).set(raw);
  this.e.prepare(src,w,h,clean,detail,y,stats);this.e.refine(clean,detail,w,h,this.f(stats,5)[0],y,work);
  this.top=base;const thumb=alloc(3*lm),lwk=alloc(12*lm);this.e.gridrgb(src,w,h,thumb,lw,lh);this.e.analyzeLight(thumb,lw,lh,light,balance,lwk);this.e.gridrgb(src,w,h,grid,gw,gh);
  for(let i=0;i<768;i++)this.b(lut,768)[i]=i%256;
  this.top=base;this.frame={w,h,n,lw,lh,gw,gh,m,src,clean,detail,example,imported,stats,light,balance,grid,lut,base,hasExample:false,hasImport:false};return {noise:round(this.f(stats,5)[0]*10)/10};
 }
 import(raw){const f=this.frame;if(!f||!(raw instanceof Uint8Array)||raw.length!==3*f.n)throw Error('Imported texture must match the source dimensions.');this.b(f.imported,raw.length).set(raw);f.hasImport=true;}
 render(q,data){
  const f=this.frame;if(!f)throw Error('Open an image first.');const {w,h,n,lw,lh,gw,gh,m,src,clean,detail,example,imported,stats,light,balance,grid,lut,base}=f;
  const p=(k,a,b,i=false)=>number(q,k,a,b,i), den=p('den',0,1),texture=p('texture',0,1),sat=p('sat',0,2),sharp=p('sharp',0,1.5),radius=p('blur',0,32,true),mode=p('mode',0,2,true),auto=p('auto',0,1),ev=p('ev',-2,2),temp=p('temp',-1,1),shadow=p('shadow',-1,1),lights=p('light',-1,1),contrast=p('contrast',-1,1),method=p('gan',0,2,true),fx=p('fx',0,1),fy=p('fy',0,1),band=p('band',.02,.9);
  if(!(data instanceof Uint8Array)||data.length!==n+m)throw Error('Invalid mask dimensions.');if(method===1&&!f.hasImport)throw Error('Import a detail image first.');
  if(radius&&mode===1&&!data.subarray(n).includes(1))throw Error('Paint the subject before applying Background blur.');
  const a=k=>this.alloc(k), floats=(count,size)=>Array.from({length:count},()=>a(size*4)), e=this.e;
  this.top=base;try{
   if(method===2&&!f.hasExample){const scratch=floats(4,n);e.synthesize(clean,detail,w,h,example,...scratch);f.hasExample=true;this.top=base;}
   const mask=a(n),dst=a(3*n);this.b(mask,n).set(data.subarray(0,n));e.render(src,clean,[detail,imported,example][method],mask,n,lut,den,texture,1,dst);
   const checkpoint=this.top;
   if(auto||ev||temp||shadow||lights||contrast||sat!==1){const table=a(256),s=this.f(stats,5),b=this.f(balance,2);this.b(table,256).set(curve(s,auto,ev,shadow,lights,contrast));e.grade(dst,w,h,table,light,lw,lh,auto,auto*(s[2]*.65+b[0])+.32*temp,auto*(s[3]*.65+b[1])-.32*temp,sat);this.top=checkpoint;}
   if(sharp){e.sharpen(dst,w,h,sharp,a(4*n));this.top=checkpoint;}
   if(radius&&mode){const fg=a(n),hold=this.top;
    if(mode===1){const small=a(m),seeds=a(m),near=floats(2,m);this.b(seeds,m).set(data.subarray(n));e.segment(grid,seeds,gw,gh,...near,small);e.focusmap(src,w,h,small,grid,gw,gh,fg);this.top=hold;e.defocus(dst,fg,w,h,radius,...floats(3,n));}
    else{e.radial(w,h,fx*w,fy*h,band*Math.min(w,h),fg);e.variableblur(dst,fg,w,h,radius,...floats(4,n));}
   }
   return this.b(dst,3*n).slice();
  }finally{this.top=base;}
 }
}
 globalThis.ShepEngine={Engine,curve};
})();
