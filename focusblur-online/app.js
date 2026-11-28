"use strict";
const el=id=>document.getElementById(id);
const labels={blur:"Background blur",band:"Focus range",offset:"Focus offset",highlight:"Highlight roll-off"};
const tabs=[];
let nextKey=0,opening=false;
let current=null, comparing=false, activeStroke=null, directory=null, pending=0, queue=Promise.resolve(), exporting=false;
const defaults=()=>({blur:0,band:0,offset:0,highlight:0,focus:null,strokes:[],original:false});
const status=message=>el("status").textContent=message;
function enqueue(task){
  const next=queue.then(task);
  queue=next.catch(()=>{});
  return next;
}
function report(error){status(error.message||String(error));}
let worker=null,requestId=0;const waiting=new Map();
function getWorker(){
 if(worker)return worker;
 if(!window.Worker||!window.OffscreenCanvas||!window.isSecureContext)throw Error("Use a current browser via HTTPS or localhost.");
 worker=new Worker(new URL("./depth-worker.js",location.href),{type:"module"});
 worker.onmessage=({data})=>{const job=waiting.get(data.id);if(!job)return;if(data.message){status(data.message);const p=el("progress");if(Number.isFinite(data.percent)){p.max=100;p.value=data.percent;}else p.removeAttribute("value");return;}waiting.delete(data.id);clearTimeout(job.timer);if(data.error)job.reject(Error(data.error));else job.resolve(data.result);};
 worker.onerror=()=>failWorker("Processing worker failed. Reload the page to retry.");return worker;
}
function failWorker(message){worker?.terminate();worker=null;for(const j of waiting.values()){clearTimeout(j.timer);j.reject(Error(message));}waiting.clear();for(const t of tabs)t.closed=true;while(tabs.length){const t=tabs.pop();URL.revokeObjectURL(t.source);if(t.result)URL.revokeObjectURL(t.result);}select(null);status(message);}
async function request(tab,mode,controls){
 const w=getWorker(),id=++requestId,p=el("progress");pending++;p.hidden=false;p.removeAttribute("value");
 try{return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>failWorker("Processing timed out. Try again with a smaller photo or reload."),600000);waiting.set(id,{resolve,reject,timer});try{w.postMessage({id,key:tab.key,mode,controls:structuredClone(controls),file:mode==="source"?tab.file:undefined});}catch(e){clearTimeout(timer);waiting.delete(id);reject(e);}});}finally{p.hidden=--pending===0;}
}
function redrawTabs(){
  el("tabs").replaceChildren();
  for(const t of tabs){
    const box=document.createElement("div");box.className="tab";
    const button=document.createElement("button"),thumb=new Image();
    thumb.alt="";thumb.src=t.source;button.append(thumb,document.createTextNode(t.file.name));
    button.setAttribute("aria-pressed",String(t===current));button.onclick=()=>select(t);
    const close=document.createElement("button");close.textContent="×";close.setAttribute("aria-label","Close "+t.file.name);
    close.onclick=()=>{if(exporting){status("Please finish the current export first.");return;}t.closed=true;worker?.postMessage({mode:"close",key:t.key});clearTimeout(t.timer);tabs.splice(tabs.indexOf(t),1);if(current===t)select(tabs.at(-1)||null);else redrawTabs();URL.revokeObjectURL(t.source);if(t.result)URL.revokeObjectURL(t.result);};
    box.append(button,close);el("tabs").append(box);
  }
}
function select(t){
  current=t;comparing=false;activeStroke=null;redrawTabs();
  el("adjust").disabled=!t;el("frame").hidden=!t;el("empty").hidden=!!t;
  for(const id of ["save","compare","preview","minus","plus","zoom","large"])el(id).disabled=!t;
  el("title").textContent=t?t.file.name:"Preview";
  if(!t){el("photo").removeAttribute("src");return;}
  for(const key of Object.keys(labels)){el(key).value=t.c[key];el(key+"Value").textContent=t.c[key]+"%";}
  el("tool").value=t.tool;el("brush").value=t.radius;el("brushValue").textContent=t.radius+" px";el("showMask").checked=t.overlay;
  display();
}
function display(){
  if(!current)return;
  const t=current;
  el("photo").src=comparing?t.source:t.result||t.source;
  const fit=Math.min(1,el("view").clientWidth/t.w,el("view").clientHeight/t.h);
  el("frame").style.width=Math.max(1,Math.round(t.w*fit*t.zoom))+"px";
  el("frame").style.height=Math.max(1,Math.round(t.h*fit*t.zoom))+"px";
  el("zoom").textContent=Math.round(t.zoom*100)+"%";
  const canvas=el("overlay"),k=Math.min(1,1050/t.w,650/t.h);
  canvas.width=Math.max(1,Math.round(t.w*k));canvas.height=Math.max(1,Math.round(t.h*k));
  if(comparing)return;
  const ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height;
  if(t.overlay){
    for(const s of t.c.strokes){
      const color=s.tool==="add"?"#00ff5a":"#ff4848";ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=Math.max(.3,s.radius*2*k);ctx.lineCap="round";ctx.lineJoin="round";
      ctx.beginPath();s.points.forEach(([u,v],i)=>i?ctx.lineTo(u*w,v*h):ctx.moveTo(u*w,v*h));ctx.stroke();
      const [u,v]=s.points[0];ctx.beginPath();ctx.arc(u*w,v*h,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();
    }
  }
  canvas.style.opacity=".42";
  if(t.c.focus){const [u,v]=t.c.focus,x=u*w,y=v*h;ctx.strokeStyle="#afff74";ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,8,0,Math.PI*2);ctx.moveTo(x-12,y);ctx.lineTo(x+12,y);ctx.moveTo(x,y-12);ctx.lineTo(x,y+12);ctx.stroke();}
}
function preview(t){
  if(!t)return;
  clearTimeout(t.timer);const revision=++t.rev;
  enqueue(async()=>{
    if(t.closed||revision!==t.rev)return;
    status("Rendering "+t.file.name+"…");
    const {blob}=await request(t,"preview",t.c);
    if(t.closed||revision!==t.rev)return;
    if(t.result)URL.revokeObjectURL(t.result);
    t.result=URL.createObjectURL(blob);if(current===t)display();status("Preview ready · "+t.file.name);
  }).catch(report);
}
function changed(t){t.rev++;clearTimeout(t.timer);if(el("auto").checked)t.timer=setTimeout(()=>preview(t),180);}
for(const [key,name] of Object.entries(labels)){
  const label=document.createElement("label");label.className="control";
  const output=document.createElement("output");output.id=key+"Value";output.textContent="0%";
  const input=document.createElement("input");input.id=key;input.type="range";input.min=-100;input.max=100;input.value=0;
  input.oninput=()=>{current.c[key]=Number(input.value);current.c.original=false;output.textContent=input.value+"%";changed(current);};
  label.append(name,output,input);el("sliders").append(label);
}
el("open").onclick=el("browse").onclick=()=>el("files").click();
el("files").onchange=async()=>{
  const files=Array.from(el("files").files);el("files").value="";if(opening)return;opening=true;
  try{
  for(const file of files){
    if(tabs.length>=6){status("Maximum 6 photos. Close a tab to open more.");break;}
    try{
      status("Opening "+file.name+"…");
      const key=++nextKey;const {blob,w,h,scaled}=await enqueue(()=>request({file,key},"source",{}));
      if(!w||!h)throw new Error("Could not determine image dimensions.");
      const t={file,key,w,h,c:defaults(),source:URL.createObjectURL(blob),result:null,zoom:1,radius:28,overlay:true,tool:"focus",rev:0};
      tabs.push(t);select(t);status("Opened "+file.name+(scaled?" · resized to "+w+" × "+h:""));if(el("auto").checked)preview(t);
    }catch(error){report(error);}
  }
  }finally{opening=false;}
};
el("preview").onclick=()=>preview(current);
el("auto").onchange=()=>{if(el("auto").checked)preview(current);else for(const t of tabs){clearTimeout(t.timer);t.rev++;}};
el("reset").onclick=()=>{const t=current;t.c=defaults();t.c.original=true;clearTimeout(t.timer);t.rev++;if(t.result)URL.revokeObjectURL(t.result);t.result=null;select(t);status("Original restored.");};
el("clear").onclick=()=>{current.c.strokes=[];current.c.original=false;display();changed(current);};
el("tool").onchange=e=>current.tool=e.target.value;
el("brush").oninput=e=>{current.radius=Number(e.target.value);el("brushValue").textContent=current.radius+" px";};
el("showMask").onchange=e=>{current.overlay=e.target.checked;display();};
function uv(e){const r=el("overlay").getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))];}
el("overlay").onpointerdown=e=>{
  if(!current||e.button!==0)return;
  const t=current;t.c.original=false;const p=uv(e);
  if(t.tool==="focus"){t.c.focus=p;changed(t);}
  else{activeStroke={tool:t.tool,radius:t.radius,points:[p]};t.c.strokes.push(activeStroke);el("overlay").setPointerCapture(e.pointerId);}
  display();
};
el("overlay").onpointermove=e=>{if(activeStroke){activeStroke.points.push(uv(e));display();}};
el("overlay").onpointerup=el("overlay").onpointercancel=()=>{if(activeStroke){activeStroke=null;changed(current);}};
function compare(value){comparing=value;display();}
el("compare").onpointerdown=e=>{el("compare").setPointerCapture(e.pointerId);compare(true);};
el("compare").onlostpointercapture=el("compare").onpointerup=el("compare").onpointercancel=()=>compare(false);
el("compare").onkeydown=e=>{if(e.key===" "||e.key==="Enter"){e.preventDefault();compare(true);}};
el("compare").onkeyup=el("compare").onblur=()=>compare(false);
function zoom(factor){if(current){current.zoom=factor?Math.max(.25,Math.min(8,current.zoom*factor)):1;display();}}
el("plus").onclick=()=>zoom(1.2);el("minus").onclick=()=>zoom(1/1.2);el("zoom").onclick=()=>zoom(0);
el("view").addEventListener("wheel",e=>{if(current){e.preventDefault();zoom(e.deltaY<0?1.2:1/1.2);}},{passive:false});
new ResizeObserver(display).observe(el("view"));
el("large").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await el("viewer").requestFullscreen();}catch{status("Fullscreen is unavailable in this window.");}};
el("folder").onclick=async()=>{try{if(!window.showDirectoryPicker){status("This browser uses its normal downloads folder.");return;}directory=await showDirectoryPicker({mode:"readwrite"});status("Save folder · "+directory.name);}catch(e){if(e.name!=="AbortError")status("Folder selection unavailable. Downloads will use the browser.");}};
async function saveBlob(blob,name){
  if(directory){
    const stem=name.slice(0,-4);let n=1;
    while(true){try{await directory.getFileHandle(name);name=stem+" ("+(++n)+").jpg";}catch(e){if(e.name==="NotFoundError")break;throw e;}}
    const handle=await directory.getFileHandle(name,{create:true});const writer=await handle.createWritable();await writer.write(blob);await writer.close();
  }else{const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
}
async function exportImages(mode){
  if(exporting||!current)return;
  exporting=true;
  const jobs=(mode==="depth"?[current]:tabs.slice()).map(t=>({t,c:structuredClone(t.c)}));
  try{
    for(const [i,{t,c}] of jobs.entries()){
      status("Exporting "+(i+1)+"/"+jobs.length+" · "+t.file.name);
      const {blob}=await enqueue(()=>request(t,mode,c));
      if(blob.type!=="image/jpeg")throw new Error("Invalid JPG response.");
      await saveBlob(blob,t.file.name.replace(/\.[^.]*$/,"")+(mode==="depth"?"_depth":"_lensblur")+".jpg");
    }
    status("Export complete · "+jobs.length+" JPG");
  }catch(error){report(error);}finally{exporting=false;}
}
el("depth").onclick=()=>exportImages("depth");el("save").onclick=()=>exportImages("photo");
el("info").onclick=()=>el("about").showModal();el("closeInfo").onclick=()=>el("about").close();
el("updates").onclick=()=>el("updateStatus").textContent="This online version is updated when the website is published. Reload the page to get the latest version.";
document.addEventListener("keydown",e=>{
  if(el("about").open)return;
  const key=e.key.toLowerCase();
  if(e.ctrlKey&&["o","s","r","+","=","-","0"].includes(key)){
    e.preventDefault();if(key==="o")el("files").click();else if(key==="s")exportImages("photo");else if(key==="r"&&current)el("reset").click();else if(key==="-")zoom(1/1.2);else if(key==="0")zoom(0);else if(key==="+"||key==="=")zoom(1.2);
  }else if(key==="f1"){e.preventDefault();el("info").click();}
});
const menuGroups={
  File:[["Load images…","open"],["Save all JPGs","save"],["Save folder…","folder"],["Export depth JPG","depth"],["Close current image","closeTab"]],
  Edit:[["Restore original","reset"],["Reset mask","clear"]],
  View:[["Auto preview","auto"],["Show mask overlay","showMask"],["Zoom in","plus"],["Zoom out","minus"],["Reset zoom","zoom"],["Enlarge","large"]],
  Tools:[["Focus point","focus"],["Add to subject","add"],["Remove from subject","remove"]],
  Help:[["Info","info"]]
};
for(const [name,items] of Object.entries(menuGroups)){
  const group=document.createElement("details"),summary=document.createElement("summary"),list=document.createElement("div");
  group.name="app-menu";summary.textContent=name;list.className="items";group.append(summary,list);
  for(const [label,action] of items){
    const button=document.createElement("button");button.textContent=label;
    button.onclick=()=>{
      group.open=false;
      if(action==="closeTab"){el("tabs").querySelector("[aria-pressed=true]")?.nextElementSibling.click();return;}
      if(["focus","add","remove"].includes(action)){if(current){current.tool=action;el("tool").value=action;}return;}
      el(action).click();
    };
    list.append(button);
  }
  el("menus").append(group);
}
document.addEventListener("pointerdown",e=>{if(!e.target.closest("#menus"))for(const menu of el("menus").children)menu.open=false;});
select(null);
