// FocusBlur Online: local, lightweight depth-guided renderer.
export const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export function canvas(w,h){return new OffscreenCanvas(w,h);}
export function size(w,h,maxSide=2048,maxPixels=4194304){const s=Math.min(1,maxSide/Math.max(w,h),Math.sqrt(maxPixels/(w*h)));return [Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s))];}
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
function context(c){return c.getContext('2d',{willReadFrequently:true});}
function pixels(c){return context(c).getImageData(0,0,c.width,c.height);}
export function depthCanvas(raw){const c=canvas(raw.width,raw.height),ctx=context(c),im=ctx.createImageData(c.width,c.height);for(let i=0;i<c.width*c.height;i++){const v=255-raw.data[i*raw.channels];im.data.set([v,v,v,255],i*4);}ctx.putImageData(im,0,0);return c;}
function focusDepth(d,w,h,point){const [u,v]=point||[.5,.5],xs=Math.round(clamp(u)*(w-1)),ys=Math.round(clamp(v)*(h-1)),r=Math.max(1,Math.round(Math.min(w,h)*(point ? .012 : .12))),hist=new Uint32Array(256);let count=0;for(let y=Math.max(0,ys-r);y<=Math.min(h-1,ys+r);y++)for(let x=Math.max(0,xs-r);x<=Math.min(w-1,xs+r);x++){hist[d[(y*w+x)*4]]++;count++;}let n=0;for(let i=0;i<256;i++){n+=hist[i];if(n>=count/2)return i/255;}return .5;}
function mask(w,h,strokes,scale){const c=canvas(w,h),ctx=context(c);for(const s of strokes||[]){if(!s.points?.length)continue;const r=Math.max(.5,s.radius*scale);ctx.globalCompositeOperation='source-over';ctx.strokeStyle=ctx.fillStyle=s.tool==='add'?'#ff0000':'#0000ff';ctx.lineWidth=r*2;ctx.lineCap=ctx.lineJoin='round';ctx.beginPath();s.points.forEach(([u,v],i)=>{if(i)ctx.lineTo(u*w,v*h);else ctx.moveTo(u*w,v*h);});ctx.stroke();const [u,v]=s.points[0];ctx.beginPath();ctx.arc(u*w,v*h,r,0,Math.PI*2);ctx.fill();}return pixels(c).data;}
// Separable running box filter, with replicated edges. Two passes approximate Gaussian.
function boxBlur(src,w,h,r){r=Math.max(1,Math.round(r));const tmp=new Float32Array(src.length),dst=new Float32Array(src.length),den=2*r+1;for(let y=0;y<h;y++){const base=y*w*4;for(let k=0;k<4;k++){let sum=0;for(let j=-r;j<=r;j++)sum+=src[base+clamp(j,0,w-1)*4+k];for(let x=0;x<w;x++){tmp[base+x*4+k]=sum/den;sum+=src[base+clamp(x+r+1,0,w-1)*4+k]-src[base+clamp(x-r,0,w-1)*4+k];}}}for(let x=0;x<w;x++)for(let k=0;k<4;k++){const base=x*4+k;let sum=0;for(let j=-r;j<=r;j++)sum+=tmp[base+clamp(j,0,h-1)*w*4];for(let y=0;y<h;y++){dst[base+y*w*4]=sum/den;sum+=tmp[base+clamp(y+r+1,0,h-1)*w*4]-tmp[base+clamp(y-r,0,h-1)*w*4];}}return dst;}
export function render(source,depth,controls,mode='preview'){
 const [w,h]=size(source.width,source.height,mode==='preview'?1000:2048),out=canvas(w,h),ctx=context(out);ctx.drawImage(source,0,0,w,h);
 const c=controls||{};if(mode!=='depth'&&(c.original||(c.blur<=-100&&!c.highlight)))return out;
 if(!depth)throw Error('Depth map is not available.');
 const dc=canvas(w,h),dx=context(dc);dx.drawImage(depth,0,0,w,h);const d=pixels(dc).data,im=pixels(out),rgb=im.data;
 const f=clamp(focusDepth(d,w,h,c.focus)+(c.offset||0)/500),band=.075*2**((c.band||0)/100),m=mask(w,h,c.strokes,w/source.width);
 if(mode==='depth'){for(let i=0;i<d.length;i+=4){const a=m[i+3]/255;const target=m[i]>m[i+2]?f:clamp(f<.5?f+.45:f-.45);const z=Math.round(d[i]*(1-a)+target*255*a);rgb[i]=rgb[i+1]=rgb[i+2]=z;rgb[i+3]=255;}ctx.putImageData(im,0,0);return out;}
 const amount=Math.max(0,1+(c.blur||0)/100),highlight=(c.highlight||0)/100;
 // Weight blurred background samples away from in-focus foreground to reduce halos.
 const small=canvas(...size(w,h,850)),sw=small.width,sh=small.height,sx=context(small);sx.drawImage(out,0,0,sw,sh);const sr=pixels(small).data,sd=canvas(sw,sh);context(sd).drawImage(dc,0,0,sw,sh);const dd=pixels(sd).data,sm=mask(sw,sh,c.strokes,sw/source.width);
 const weight=(z,i,mm)=>{const a=mm[i+3]/255,base=smooth(band,band+.24,Math.abs(z-f));return clamp(base*(1-a)+(mm[i]>mm[i+2]?0:1)*a);};
 const base=new Float32Array(sr.length);for(let i=0;i<sr.length;i+=4){const a=weight(dd[i]/255,i,sm);for(let k=0;k<3;k++)base[i+k]=sr[i+k]*a;base[i+3]=a;}
 const radius=Math.max(1,Math.round(Math.max(sw,sh)*.022*amount));let layers=[];
 if(amount>0){for(const factor of [.35,.7,1])layers.push(boxBlur(base,sw,sh,radius*factor));}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;let b=weight(d[i]/255,i,m);const level=b*3;const ix=Math.min(sw-1,Math.floor((x+.5)*sw/w)),iy=Math.min(sh-1,Math.floor((y+.5)*sh/h)),j=(iy*sw+ix)*4;
 for(let k=0;k<3;k++){let val=rgb[i+k];if(amount>0&&level>0){const hi=Math.min(2,Math.ceil(level)-1),lo=hi-1,t=level-hi;const L=layers[hi],H=lo<0?null:layers[lo];const a=L[j+3]>.0001?L[j+k]/L[j+3]:val;const prev=H&&H[j+3]>.0001?H[j+k]/H[j+3]:val;val=prev+(a-prev)*clamp(t);}
 if(highlight){const v=val/255;val=255*clamp(v-highlight*.32*smooth(.55,1,v)*(highlight>0?v-.55:1-v));}rgb[i+k]=val;}
 }
 ctx.putImageData(im,0,0);return out;
}
