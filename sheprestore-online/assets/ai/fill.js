'use strict';
importScripts('ort/ort.wasm.min.js');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('ort/',self.location.href).href;
const SIDE = 512;
const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
const progress = message => postMessage({message});
let network;
async function loadModel() {
  const size=208044816, partSize=16777216, bytes=new Uint8Array(size);
  for(let offset=0;offset<size;offset+=partSize){
    const part=offset/partSize;
    progress('Loading removal model · '+(part+1)+' / 13');
    const response=await fetch('model/lama.part'+String(part).padStart(2,'0'));
    if(!response.ok) throw Error('Removal model part '+part+' could not be loaded.');
    const data=new Uint8Array(await response.arrayBuffer());
    if(data.length!==Math.min(size-offset,partSize)) throw Error('Incomplete removal model. Check the published model files.');
    bytes.set(data,offset);
  }
  progress('Preparing removal model');
  return ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
}
// Truncated chamfer distance gives a hard interior and a narrow, antialiased outer seam.
function prepareMask(alpha,w,h,margin){
  const limit=3*(margin+4),d=new Uint8Array(w*h);
  let count=0;
  for(let i=0;i<d.length;i++){if(alpha[i]>=64)count++;else d[i]=limit}
  if(!count)throw Error('Select at least one object.');
  if(count===d.length)throw Error('Leave some background visible for the fill.');
  for(let y=0;y<h;y++)for(let x=0,i=y*w;x<w;x++,i++){
    if(x)d[i]=Math.min(d[i],d[i-1]+3);
    if(y)d[i]=Math.min(d[i],d[i-w]+3,x?d[i-w-1]+4:limit,x+1<w?d[i-w+1]+4:limit);
  }
  for(let y=h-1;y>=0;y--)for(let x=w-1,i=y*w+x;x>=0;x--,i--){
    if(x+1<w)d[i]=Math.min(d[i],d[i+1]+3);
    if(y+1<h)d[i]=Math.min(d[i],d[i+w]+3,x?d[i+w-1]+4:limit,x+1<w?d[i+w+1]+4:limit);
  }
  return d;
}
// Group touching occupied cells so distant brush marks retain their own context window.
function groups(d,w,h,cut){
  const cell=32,cols=Math.ceil(w/cell),rows=Math.ceil(h/cell),grid=new Int32Array(cols*rows);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(d[y*w+x]<cut)grid[(y>>5)*cols+(x>>5)]=-1;
  const boxes=[];
  for(let i=0;i<grid.length;i++)if(grid[i]===-1){
    const id=boxes.length+1,queue=[i];grid[i]=id;
    let left=w,top=h,right=0,bottom=0;
    for(let k=0;k<queue.length;k++){
      const n=queue[k],x=n%cols,y=Math.floor(n/cols);
      left=Math.min(left,x*cell);right=Math.max(right,(x+1)*cell);top=Math.min(top,y*cell);bottom=Math.max(bottom,(y+1)*cell);
      for(let yy=Math.max(0,y-1);yy<=Math.min(rows-1,y+1);yy++)
        for(let xx=Math.max(cols*yy,cols*yy+x-1);xx<=Math.min(cols*(yy+1)-1,cols*yy+x+1);xx++)
          if(grid[xx]===-1){grid[xx]=id;queue.push(xx)}
    }
    boxes.push({id,left,top,right:Math.min(w,right),bottom:Math.min(h,bottom)});
  }
  return {boxes,grid,cols};
}
function surface(w,h){return new OffscreenCanvas(w,h)}
function context(c){return c.getContext('2d',{willReadFrequently:true})}
function squareCrop(source,left,top,side){
  const dw=Math.min(source.width,side),dh=Math.min(source.height,side);
  const cw=Math.max(1,Math.round(SIDE*dw/side)),ch=Math.max(1,Math.round(SIDE*dh/side));
  const c=surface(cw,ch),g=context(c);g.imageSmoothingQuality='high';
  g.drawImage(source,left,top,dw,dh,0,0,cw,ch);
  return {data:g.getImageData(0,0,cw,ch).data,cw,ch,dw,dh};
}
function reflect(i,n){const p=i%(2*n);return p<n?p:2*n-1-p}
// Transfer only the fine luminance residual of nearby intact patches. The neural
// prediction supplies low frequencies and structure; overlapping windows prevent tile seams.
function matchFineTexture(source, patch, b, d, cut, w, h, downsample){
  if(downsample<1.12)return;
  const bw=b.right-b.left,bh=b.bottom-b.top,step=12,half=12;
  const sum=new Float32Array(bw*bh),weight=new Float32Array(bw*bh);
  const reach=Math.min(450,Math.max(80,Math.max(bw,bh)*.7)),donors=[];
  const fromX=Math.max(half+2,Math.floor(b.left-reach)),toX=Math.min(w-half-3,b.right+reach);
  const fromY=Math.max(half+2,Math.floor(b.top-reach)),toY=Math.min(h-half-3,b.bottom+reach);
  // Summed mask for constant-time rejection of any donor touching the removal.
  const stride=w+1,integral=new Uint32Array(stride*(h+1));
  for(let y=0;y<h;y++){let row=0;for(let x=0;x<w;x++){
    row+=d[y*w+x]<cut;integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+row;
  }}
  for(let y=fromY;y<=toY;y+=step)for(let x=fromX;x<=toX;x+=step){
    const l=x-half-2,r=x+half+3,t=(y-half-2)*stride,bt=(y+half+3)*stride;
    if(integral[bt+r]-integral[bt+l]-integral[t+r]+integral[t+l]===0)donors.push(y*w+x);
  }
  if(!donors.length)return;
  const amp=Math.min(.85,downsample-.70);
  const luminance=(buf,i)=>.24*buf[4*i]+.64*buf[4*i+1]+.12*buf[4*i+2];
  const probes=[[0,0],[-5,0],[5,0],[0,-5],[0,5]];
  for(let y=0;y<bh+half;y+=step)for(let x=0;x<bw+half;x+=step){
    const ax=Math.min(x,bw-1),ay=Math.min(y,bh-1);
    if(d[(b.top+ay)*w+b.left+ax]>=cut && !probes.some(([dx,dy])=>d[(b.top+clamp(ay+dy,0,bh-1))*w+b.left+clamp(ax+dx,0,bw-1)]<cut))continue;
    let state=(Math.imul(x+11,2654435761)^Math.imul(y+71,1597334677))>>>0,best=-1,bestCost=Infinity;
    for(let n=0;n<100;n++){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const pos=donors[Math.floor(state/4294967296*donors.length)],dx=pos%w-b.left-x,dy=Math.floor(pos/w)-b.top-y;
      let cost=(dx*dx+dy*dy)*.0004;
      for(const [ox,oy] of probes){
        const src=(pos+oy*w+ox)*4,dst=(clamp(y+oy,0,bh-1)*bw+clamp(x+ox,0,bw-1))*4;
        for(let k=0;k<3;k++)cost+=(source[src+k]-patch[dst+k])**2/15;
        if(cost>=bestCost)break;
      }
      if(cost<bestCost){bestCost=cost;best=pos}
    }
    const trust=amp/(1+bestCost/1400);
    for(let oy=-half+1;oy<half;oy++)for(let ox=-half+1;ox<half;ox++){
      if(x+ox<0||y+oy<0||x+ox>=bw||y+oy>=bh)continue;
      const i=(y+oy)*bw+x+ox,j=best+oy*w+ox;
      const detail=luminance(source,j)-(luminance(source,j-2)+luminance(source,j+2)+luminance(source,j-2*w)+luminance(source,j+2*w))*.25;
      const t=(1-Math.abs(ox)/half)*(1-Math.abs(oy)/half);
      sum[i]+=trust*t*clamp(detail,-40,40);weight[i]+=t;
    }
  }
  for(let i=0;i<weight.length;i++)if(weight[i])for(let k=0;k<3;k++)patch[4*i+k]+=sum[i]/weight[i];
}

async function fill({image,alpha,margin,contextScale=1.5,texture=true}){
  const {width:w,height:h}=image,d=prepareMask(alpha,w,h,margin),cut=3*(margin+2);
  const {boxes,grid,cols}=groups(d,w,h,cut);
  const src=surface(w,h);context(src).putImageData(image,0,0);
  const mask=surface(w,h),mg=context(mask),mp=mg.createImageData(w,h);
  for(let i=0;i<d.length;i++)if(d[i]<cut)mp.data[i*4+3]=255;
  mg.putImageData(mp,0,0);
  if(!network)network=await loadModel();
  const result=image.data;
  for(const [index,b] of boxes.entries()){
    progress('Rebuilding background · '+(index+1)+' / '+boxes.length);
    const span=Math.max(b.right-b.left,b.bottom-b.top);
    const side=Math.min(Math.max(w,h),Math.max(160,Math.ceil(span*contextScale)));
    const left=clamp(Math.round((b.left+b.right-side)/2),0,Math.max(0,w-side));
    const top=clamp(Math.round((b.top+b.bottom-side)/2),0,Math.max(0,h-side));
    const crop=squareCrop(src,left,top,side), mc=squareCrop(mask,left,top,side);
    const n=SIDE*SIDE,planes=new Float32Array(3*n),sel=new Float32Array(n);
    for(let y=0;y<SIDE;y++)for(let x=0;x<SIDE;x++){
      const p=y*SIDE+x,i=4*(reflect(y,crop.ch)*crop.cw+reflect(x,crop.cw));
      for(let k=0;k<3;k++)planes[p+k*n]=crop.data[i+k]/255;
      sel[p]=mc.data[i+3]>1?1:0;
    }
    const input=new ort.Tensor('float32',planes,[1,3,SIDE,SIDE]),maskTensor=new ort.Tensor('float32',sel,[1,1,SIDE,SIDE]);
    let output;
    try{
      output=Object.values(await network.run({image:input,mask:maskTensor}))[0];
      const out=surface(SIDE,SIDE),og=context(out),rgba=og.createImageData(SIDE,SIDE);
      for(let i=0;i<n;i++){for(let k=0;k<3;k++)rgba.data[4*i+k]=output.data[k*n+i];rgba.data[4*i+3]=255}
      og.putImageData(rgba,0,0);
      const bw=b.right-b.left,bh=b.bottom-b.top,patch=surface(bw,bh),pg=context(patch);
      pg.imageSmoothingQuality='high';
      pg.drawImage(out,0,0,crop.cw,crop.ch,left-b.left,top-b.top,crop.dw,crop.dh);
      const pixels=pg.getImageData(0,0,bw,bh).data;
      if(texture)matchFineTexture(image.data,pixels,b,d,cut,w,h,side/SIDE);
      for(let y=b.top;y<b.bottom;y++)for(let x=b.left;x<b.right;x++){
        const i=y*w+x;if(d[i]>=cut||grid[(y>>5)*cols+(x>>5)]!==b.id)continue;
        const a=clamp((cut-d[i])/6,0,1),p=((y-b.top)*bw+x-b.left)*4;
        for(let k=0;k<3;k++)result[4*i+k]+=a*(pixels[p+k]-result[4*i+k]);
      }
    }finally{input.dispose();maskTensor.dispose();output?.dispose()}
  }
  return image;
}
onmessage=async({data})=>{
  try{const image=await fill(data);postMessage({image},[image.data.buffer])}
  catch(e){postMessage({error:e.message||String(e)})}
};
