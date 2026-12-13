import { EQ_MIN,EQ_MAX,EQ_DB,eqBands,eqLimits,activeEQ,eqResponse } from './eq.js';
const NS='http://www.w3.org/2000/svg', W=520,H=270,L=36,R=12,T=12,B=32, PW=W-L-R,PH=H-T-B,DB=24;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const xFor=f=>L+PW*Math.log(f/EQ_MIN)/Math.log(EQ_MAX/EQ_MIN), yFor=g=>T+PH*(DB-g)/(2*DB);
const freqFor=x=>Math.round(EQ_MIN*(EQ_MAX/EQ_MIN)**clamp((x-L)/PW,0,1)), gainFor=y=>Math.round(clamp(DB-(y-T)*2*DB/PH,-EQ_DB,EQ_DB)*10)/10;
const frequencies=Float32Array.from({length:PW+1},(_,i)=>EQ_MIN*(EQ_MAX/EQ_MIN)**(i/PW));
const colors=['#ffc86a','#74d9ff','#e1a3ff','#a1ff45','#71dfd0','#ffa0a7','#b3a5ff','#ffd58e','#87b8ff','#f4a8d7','#a8f0b0','#ffab7b','#7ee9ff','#c6bdff','#d7ed8e'];
const color=b=>colors[eqBands.indexOf(b)];
const selectedBySlot=new Map();
let editorSerial=0;
const html=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
function svg(tag,attrs={},text){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!==undefined)e.textContent=text;return e;}
export function eqEditor(parent,slot,api){
  const p=slot.params,root=html('div');root.className='parametric-eq';parent.append(root);
  const hint=html('p','Right-click to add · Left-drag to move · Wheel up narrows, down widens · Base response');hint.className='eq-hint';
  const graph=svg('svg',{viewBox:`0 0 ${W} ${H}`,class:'eq-graph',role:'group','aria-label':'Parametric EQ frequency response'});
  const grid=svg('g',{class:'eq-grid'}), curves=svg('g',{'pointer-events':'none'}),points=svg('g');
  graph.append(grid,curves,points);root.append(hint,graph);
  const clipId=`eq-clip-${++editorSerial}`;
  const clip=svg('clipPath',{id:clipId});clip.append(svg('rect',{x:L,y:T,width:PW,height:PH}));const defs=svg('defs');defs.append(clip);graph.prepend(defs);curves.setAttribute('clip-path',`url(#${clipId})`);
  grid.append(svg('rect',{x:L,y:T,width:PW,height:PH,class:'eq-plot-bg'}));
  for(const f of [20,30,50,100,200,300,500,1000,2000,3000,5000,10000,20000]){
    const x=xFor(f);grid.append(svg('line',{x1:x,x2:x,y1:T,y2:H-B,class:'eq-gridline'}));
    if([20,50,100,200,500,1000,2000,5000,10000,20000].includes(f))grid.append(svg('text',{x,y:H-15,'text-anchor':f===20?'start':f===20000?'end':'middle'},f>=1000?`${f/1000}k`:String(f)));
  }
  for(const d of [-24,-18,-12,-6,0,6,12,18,24]){const y=yFor(d);grid.append(svg('line',{x1:L,x2:W-R,y1:y,y2:y,class:d===0?'eq-zero':'eq-gridline'}),svg('text',{x:L-6,y:y+3,'text-anchor':'end'},(d>0?'+':'')+d));}
  grid.append(svg('text',{x:5,y:H-4},'dB'),svg('text',{x:W-R,y:H-3,'text-anchor':'end'},'Hz'));
  const tools=html('div');tools.className='eq-tools';const bandList=html('div');bandList.className='eq-band-list';const fields=html('div');fields.className='eq-fields';const status=html('small');status.className='eq-status';
  const add=html('button','＋ Add point'),remove=html('button','Delete point');add.type=remove.type='button';tools.append(add,remove);root.append(tools,bandList,fields,status);
  let selected=activeEQ(p).find(b=>b.id===selectedBySlot.get(slot.id))||activeEQ(p)[0],drag=null, wheelTime=0,wheelBand=null;
  const inputs=new Map();
  const current=()=>activeEQ(p);
  function repaint(){
    const sr=api.sampleRate(), valid=Float32Array.from(frequencies,f=>Math.min(f,sr*.49));
    const {total,curves:individual}=eqResponse(p,valid,sr);
    const path=a=>Array.from(a,(d,i)=>`${i?'L':'M'}${L+i},${yFor(clamp(d,-100,100)).toFixed(2)}`).join(' ');
    curves.replaceChildren();
    for(const c of individual)curves.append(svg('path',{d:path(c.db),class:'eq-individual',stroke:color(c.band),opacity:c.band===selected?.8:.32}));
    const d=path(total);curves.append(svg('path',{d:`${d} L${W-R},${yFor(0)} L${L},${yFor(0)} Z`,class:'eq-fill'}),svg('path',{d,class:'eq-total'}));
    points.replaceChildren();
    // Selected point is rendered last for overlapping bands.
    for(const b of [...current().filter(b=>b!==selected),...current().filter(b=>b===selected)]){
      const x=xFor(p[b.frequency]),y=yFor(p[b.gain]),g=svg('g',{'data-eq-band':b.id,class:'eq-point'+(b===selected?' selected':'')});
      g.append(svg('circle',{cx:x,cy:y,r:12,fill:'transparent'}),svg('circle',{cx:x,cy:y,r:b===selected?7:5.5,fill:color(b),class:'eq-handle'}),svg('title',{},`${b.label}: ${Math.round(p[b.frequency])} Hz, ${p[b.gain].toFixed(1)} dB`));points.append(g);
    }
    for(const [k,i] of inputs)if(document.activeElement!==i)i.value=String(Number(p[k].toFixed(3)));
    status.textContent=selected?`${selected.label} · ${Math.round(p[selected.frequency])} Hz · ${p[selected.gain].toFixed(1)} dB${selected.type==='peaking'?' · Q '+p[selected.q].toFixed(2):' · fixed shelf slope'}`:'No points — flat response';
    if(!slot.on)status.textContent+=' · Bypassed';
  }
  function select(b){selected=b;selectedBySlot.set(slot.id,b?.id);wheelTime=0;buildFields();repaint();}
  function buildFields(){
    bandList.replaceChildren();fields.replaceChildren();inputs.clear();
    for(const b of current()){
      const e=html('button',b.label);e.type='button';e.style.setProperty('--band-color',color(b));e.setAttribute('aria-pressed',String(b===selected));e.onclick=()=>select(b);bandList.append(e);
    }
    add.disabled=!eqBands.slice(3).some(b=>!p[b.active]);remove.disabled=!selected;
    if(!selected)return;
    for(const [key,label,unit] of [[selected.frequency,'Frequency','Hz'],[selected.gain,'Gain','dB'],...(selected.type==='peaking'?[[selected.q,'Q','']]:[])]){
      const l=html('label',label+(unit?' ('+unit+')':'')),i=html('input');i.type='number';[i.min,i.max,i.step]=eqLimits[key];i.value=String(p[key]);i.setAttribute('aria-label','EQ '+label);l.append(i);fields.append(l);inputs.set(key,i);api.bind(l,p,key);
      i.onchange=()=>{const v=i.valueAsNumber;if(!Number.isFinite(v)){i.value=p[key];return;}const [min,max]=eqLimits[key],n=clamp(v,min,max);if(n!==p[key])api.change(()=>p[key]=n);else i.value=p[key];};
    }
  }
  function local(e){const r=graph.getBoundingClientRect();return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height};}
  function inside({x,y}){return x>=L&&x<=W-R&&y>=T&&y<=H-B;}
  function hit(e){const id=e.target.closest('[data-eq-band]')?.dataset.eqBand;return current().find(b=>b.id===id);}
  function insert(f,g){const b=eqBands.slice(3).find(b=>!p[b.active]);if(!b)return api.say('Maximum 12 new EQ points');selectedBySlot.set(slot.id,b.id);api.change(()=>{p[b.active]=1;p[b.frequency]=f;p[b.gain]=g;p[b.q]=1;});}
  add.onclick=()=>insert(1000,0);
  remove.onclick=()=>{if(!selected)return;const b=selected;selectedBySlot.delete(slot.id);api.change(()=>{p[b.active]=0;for(const k of [b.frequency,b.gain,b.q])if(eqLimits[k])p[k]=eqLimits[k][3];});};
  graph.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();const b=hit(e);if(b){select(b);return;}const xy=local(e);if(inside(xy))insert(freqFor(xy.x),gainFor(xy.y));});
  graph.addEventListener('pointerdown',e=>{if(e.button!==0||drag)return;const b=hit(e);if(!b)return;e.preventDefault();select(b);drag={id:e.pointerId,b,started:false};graph.setPointerCapture(e.pointerId);});
  graph.addEventListener('pointermove',e=>{if(drag?.id!==e.pointerId)return;const {x,y}=local(e),b=drag.b,f=freqFor(x),g=gainFor(y);if(f===p[b.frequency]&&g===p[b.gain])return;if(!drag.started){api.before();drag.started=true;}p[b.frequency]=f;p[b.gain]=g;api.live();repaint();});
  function end(e){if(drag?.id!==e.pointerId)return;const changed=drag.started;drag=null;if(changed){api.finish();}}
  for(const name of ['pointerup','pointercancel','lostpointercapture'])graph.addEventListener(name,end);
  graph.addEventListener('wheel',e=>{const xy=local(e);if(!inside(xy)||drag)return;const b=hit(e)||selected;if(!b||b.type!=='peaking')return;e.preventDefault();if(b!==selected)select(b);const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?120:1);if(!delta)return;const q=clamp(p[b.q]*Math.exp(clamp(-delta*.002,-.5,.5)),.1,24);if(q===p[b.q])return;const now=performance.now();if(wheelBand!==b||now-wheelTime>350)api.before();wheelTime=now;wheelBand=b;p[b.q]=q;api.live();repaint();},{passive:false});
  buildFields();repaint();
}
