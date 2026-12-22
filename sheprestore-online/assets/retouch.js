'use strict';
const dialog=$('retouchDialog'), selectionCanvas=$('rtMask');
let activeMark=null, working=false, zoomed=false, inference=null, stopFill=null;
let visionModule, visionFiles, detector, segmenter;
const tip=msg=>{$('rtInfo').textContent=msg};
const selection=()=>frame.selection||(frame.selection=[]);
const photo=()=>frame.base||frame.src;
function controls(){
  for(const el of dialog.querySelectorAll('button,select,input'))el.disabled=working;
  $('rtUndo').disabled=$('rtClear').disabled=working||!selection().length;
  $('rtApply').disabled=working||!selection().length;
  $('rtCancel').hidden=!stopFill;$('rtCancel').disabled=!stopFill;
}
function fitSelection(){
  if(!dialog.open||!frame)return;
  const scale=zoomed?1:Math.min(1,$('rtStage').clientWidth/frame.w,$('rtStage').clientHeight/frame.h);
  Object.assign($('rtStack').style,{width:Math.max(1,Math.floor(frame.w*scale))+'px',height:Math.max(1,Math.floor(frame.h*scale))+'px'});
  $('rtZoom').textContent=zoomed?'Fit image':'100%';
}
new ResizeObserver(fitSelection).observe($('rtStage'));
function paintMark(mark){
  const g=ctx(selectionCanvas);g.save();
  if(mark.bitmap)g.drawImage(mark.bitmap,...mark.box);
  else{
    g.globalCompositeOperation=mark.kind==='erase'?'destination-out':'source-over';
    path(g,mark.points,mark.size,'#ff468d');
  }
  g.restore();
}
function repaint(){
  ctx(selectionCanvas).clearRect(0,0,frame.w,frame.h);
  selection().forEach(paintMark);
  if(activeMark)paintMark(activeMark);
  controls();
}
function openSelection(){
  activeMark=null;zoomed=false;
  for(const id of ['rtPhoto','rtMask']){$(id).width=frame.w;$(id).height=frame.h}
  ctx($('rtPhoto')).drawImage(photo(),0,0);$('rtObjects').replaceChildren();dialog.showModal();fitSelection();repaint();
  tip('Paint each object and its shadow, or click an object to select its outline.');
}
$('retouch').onclick=openSelection;
function closeSelection(){
  if(working)return;
  activeMark=null;dialog.close();for(const id of ['rtPhoto','rtMask']){$(id).width=$(id).height=1}
}
$('rtClose').onclick=closeSelection;dialog.oncancel=e=>{e.preventDefault();closeSelection()};
$('rtZoom').onclick=()=>{zoomed=!zoomed;fitSelection()};
$('rtSize').oninput=()=>$('rtSizeVal').textContent=$('rtSize').value+' px';
function locationOnPhoto(e){
  const r=selectionCanvas.getBoundingClientRect();
  return [Math.max(0,Math.min(frame.w-1,(e.clientX-r.left)*frame.w/r.width)),Math.max(0,Math.min(frame.h-1,(e.clientY-r.top)*frame.h/r.height))];
}
selectionCanvas.onpointerdown=e=>{
  if(working||activeMark||e.button!==0)return;
  const pt=locationOnPhoto(e),kind=$('rtMode').value;
  if(kind==='smart'){task(()=>smartSelect(pt));return}
  selectionCanvas.setPointerCapture(e.pointerId);
  activeMark={kind,id:e.pointerId,size:+$('rtSize').value,points:[pt]};paintMark(activeMark);
};
selectionCanvas.onpointermove=e=>{
  if(!activeMark||activeMark.id!==e.pointerId)return;
  const samples=e.getCoalescedEvents?.()||[], pts=[activeMark.points.at(-1)];
  for(const event of samples.length?samples:[e])pts.push(locationOnPhoto(event));
  activeMark.points.push(...pts.slice(1));paintMark({...activeMark,points:pts});
};
selectionCanvas.onpointerup=e=>{
  if(!activeMark||activeMark.id!==e.pointerId)return;
  activeMark.points.push(locationOnPhoto(e));selection().push(activeMark);activeMark=null;repaint();
};
selectionCanvas.onlostpointercapture=selectionCanvas.onpointercancel=()=>{if(activeMark){activeMark=null;repaint()}};
$('rtUndo').onclick=()=>{selection().pop();repaint()};$('rtClear').onclick=()=>{frame.selection=[];repaint()};
async function task(fn){
  if(working)return;working=true;controls();
  try{await fn()}catch(err){tip(err.message||String(err))}finally{working=false;controls()}
}
async function vision(){
  if (!visionModule) visionModule = await import('./ai/vision/vision_bundle.mjs');
  if (!visionFiles) visionFiles = await visionModule.FilesetResolver.forVisionTasks(new URL('assets/ai/vision/wasm',document.baseURI).href);
}
function inputCrop(box){
  const [x,y,w,h]=box,s=Math.min(1,1024/Math.max(w,h)),c=canvas(Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)));
  ctx(c).drawImage(photo(),x,y,w,h,0,0,c.width,c.height);return c;
}
async function smartSelect(point,box=[0,0,frame.w,frame.h]){
  tip('Tracing object outline…');await vision();
  if (!segmenter) segmenter = await visionModule.InteractiveSegmenter.createFromOptions(visionFiles,{baseOptions:{modelAssetPath:'assets/ai/model/magic.tflite'},outputCategoryMask:true,outputConfidenceMasks:false});
  const image=inputCrop(box),x=(point[0]-box[0])/box[2],y=(point[1]-box[1])/box[3];
  segmenter.segment(image,{keypoint:{x,y}},r=>{
    const m=r.categoryMask,a=m.getAsUint8Array(),c=canvas(m.width,m.height),g=ctx(c),p=g.createImageData(c.width,c.height);
    let count=0;
    // Magic Touch encodes the prompted foreground as category zero.
    for(let i=0;i<a.length;i++)if(a[i]===0){
      const offset=4*i;p.data[offset]=255;p.data[offset+1]=70;p.data[offset+2]=141;p.data[offset+3]=255;count++;
    }
    if(!count||count>a.length*.99)throw Error('No distinct outline found. Click inside the object or paint it.');
    g.putImageData(p,0,0);selection().push({bitmap:c,box});
  });
  repaint();tip('Outline added. Paint missing areas or erase excess before removal.');
}
$('rtDetect').onclick=()=>task(async()=>{
  tip('Looking for people and objects…');await vision();
  if (!detector) detector = await visionModule.ObjectDetector.createFromOptions(visionFiles,{baseOptions:{modelAssetPath:'assets/ai/model/detect.tflite'},scoreThreshold:.32,maxResults:20});
  const image=inputCrop([0,0,frame.w,frame.h]),found=detector.detect(image).detections,host=$('rtObjects');
  host.replaceChildren();
  for(const [i,d] of found.entries()){
    const b=d.boundingBox,sx=frame.w/image.width,sy=frame.h/image.height;
    const px=(b.originX+b.width/2)*sx,py=(b.originY+b.height/2)*sy;
    const x=Math.max(0,(b.originX-b.width*.18)*sx),y=Math.max(0,(b.originY-b.height*.18)*sy);
    const endX=Math.min(frame.w,(b.originX+b.width*1.18)*sx),endY=Math.min(frame.h,(b.originY+b.height*1.18)*sy);
    const button=document.createElement('button');button.textContent=(i+1)+'. '+d.categories[0].categoryName+' '+Math.round(d.categories[0].score*100)+'%';
    const outline=()=>{const g=ctx($('rtPhoto'));g.drawImage(photo(),0,0);g.save();g.strokeStyle='#ff468d';g.lineWidth=Math.max(2,frame.w/300);g.strokeRect(b.originX*sx,b.originY*sy,b.width*sx,b.height*sy);g.restore()};
    button.onpointerenter=button.onfocus=outline;
    button.onpointerleave=button.onblur=()=>{if(dialog.open)ctx($('rtPhoto')).drawImage(photo(),0,0)};
    button.onclick=()=>task(()=>smartSelect([px,py],[x,y,endX-x,endY-y]));host.append(button);
  }
  tip(found.length?'Click a suggestion to add its outline. You can select several.':'No suggestions. Try Click an object or Paint.');
});
let releaseTimer;
function releaseAI(){
  clearTimeout(releaseTimer);inference?.terminate();inference=null;
  detector?.close();segmenter?.close();detector=null;segmenter=null;
}
function predict(image,alpha,margin){
  clearTimeout(releaseTimer);
  if (!inference) inference = new Worker('assets/ai/fill.js');
  return new Promise((resolve,reject)=>{
    const done=()=>{stopFill=null;controls();releaseTimer=setTimeout(()=>{inference?.terminate();inference=null},120000)};
    const abort=message=>{inference.terminate();inference=null;done();reject(Error(message))};
    stopFill=()=>abort('Processing cancelled. Your selection is ready to edit.');controls();
    inference.onerror=e=>abort(e.message||'The removal worker stopped. Try again with a smaller image.');
    inference.onmessageerror=()=>abort('The removal worker returned unreadable data.');
    inference.onmessage=({data})=>{
      if(data.message){tip(data.message);return}
      done();data.error?reject(Error(data.error)):resolve(data.image);
    };
    try{inference.postMessage({image,alpha,margin,contextScale:+$('rtContext').value,texture:$('rtTexture').checked},[image.data.buffer,alpha.buffer])}catch(e){abort(e.message)}
  });
}
$('rtCancel').onclick=()=>stopFill?.();
async function installBase(base,imported=frame.imported){
  await ask('open',{w:frame.w,h:frame.h},rgb(base));
  if(imported)await ask('import',{},rgb(imported));
}
async function switchBase(base,imported){
  const old=photo(),oldImported=frame.imported;
  try{await installBase(base,imported);frame.base=base;frame.imported=imported;await render()}
  catch(e){frame.base=old;frame.imported=oldImported;await installBase(old,oldImported);await render();throw e}
}
$('rtApply').onclick=()=>task(async()=>{
  if(activeMark)return;
  const {w,h}=frame,prev=photo(),mg=ctx(selectionCanvas),data=mg.getImageData(0,0,w,h).data;
  const margin=Math.max(0,Math.min(24,Math.round(+$('rtMargin').value)||0)),alpha=new Uint8Array(w*h);
  for(let i=0;i<alpha.length;i++)alpha[i]=data[i*4+3];
  const before=ctx(prev).getImageData(0,0,w,h);
  const image=await predict(before,alpha,margin);
  const next=canvas(w,h,true);ctx(next).putImageData(image,0,0);
  const oldImported=frame.imported;let imported=oldImported;
  if(oldImported){
    const original=ctx(prev).getImageData(0,0,w,h).data,detail=ctx(oldImported).getImageData(0,0,w,h);
    for(let i=0;i<original.length;i+=4)if(image.data[i]!==original[i]||image.data[i+1]!==original[i+1]||image.data[i+2]!==original[i+2])detail.data.set(image.data.subarray(i,i+3),i);
    imported=canvas(w,h);ctx(imported).putImageData(detail,0,0);
  }
  tip('Applying restoration settings…');
  await switchBase(next,imported);frame.lastBase={base:prev,imported:oldImported,marks:selection()};frame.selection=[];
  working=false;closeSelection();available();$('status').textContent='Objects removed · '+frame.caption;
});
$('undoFill').onclick=()=>run('Undoing removal',async()=>{
  const last=frame.lastBase;await switchBase(last.base,last.imported);frame.selection=last.marks;frame.lastBase=null;
});
