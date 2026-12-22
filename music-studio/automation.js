import { eqAutomationSpecs } from "./eq.js";
import { kickDefaults, kickLimits } from "./kicker.js";
import { uid } from "./ids.js";
import { waves, types, presets, patch, toneLimits, oscLimits, samplerDefaults, SAMPLE_ROOT } from './model.js';
import { effects } from './effects.js';
import { directions, divisions } from './arpeggio.js';
const clamp = (v, a=0, b=1) => Math.max(a, Math.min(b,v));
export const MAX_CLIPS = 512;
export const MAX_POINTS = 1024;
// Stable targets: instrument and insert UUIDs, never track/insert array positions.
export function targets(p, includeAllNotes=false) {
  const map = new Map(), defaults = new WeakMap(), noteIds = new Set((p.automation||[]).filter(c=>c?.target?.includes?.("/note/")).map(c=>c.target));
  function add(id, name, obj, key, spec, def, group) {
    const values = spec.values;
    const [min,max,step] = spec.range || [0,1,1];
    const encode = v => values ? Math.max(0,values.indexOf(v))/Math.max(1,values.length-1) : clamp((v-min)/(max-min));
    const decode = v => values ? values[Math.round(clamp(v)*(values.length-1))] : clamp(min+(max-min)*clamp(v),min,max);
    const d = { id,name,obj,key,group,encode,decode,def,values,step,min,max };
    map.set(id,d);
    if (!defaults.has(obj)) defaults.set(obj,new Map());
    defaults.get(obj).set(key,d);
  }
  const r = (id,name,obj,key,range,def,group) => add(id,name,obj,key,{range},def,group);
  const e = (id,name,obj,key,values,def,group) => add(id,name,obj,key,{values},def,group);
  r('master/level','Master · Level',p,'master',[0,1,.01],.8,'Master');
  r('tempo','Transport · Tempo',p,'bpm',[40,280,1],138,'Transport');
  function slots(list,prefix,name) {
    for (const s of list) {
      const id = prefix+'/fx/'+s.id, title = name+' · '+s.type;
      e(id+'/on',title+' · Enabled',s,'on',[false,true],true,name);
      for (const [k,v] of (s.type==="EQ" ? eqAutomationSpecs(s.params) : Object.entries(effects[s.type]))) r(id+'/'+k,title+' · '+k,s.params,k,v,v[3],name);
    }
  }
  slots(p.masterSlots,'master','Master');
  p.buses.forEach((b,i) => {
    const id='bus/'+i, name=b.name;
    r(id+'/gain',name+' · Level',b,'gain',[0,1.5,.01],.8,name);
    r(id+'/pan',name+' · Pan',b,'pan',[-1,1,.01],0,name);
    for (const k of ['mute','solo']) e(id+'/'+k,name+' · '+k,b,k,[false,true],false,name);
    slots(b.slots,id,name);
  });
  for (const t of p.tracks) {
    const id='track/'+t.instrumentId, name=t.name, d=patch(t.preset), sm=samplerDefaults();
    const tr=(obj,key,range,def,label=key,suffix=key)=>r(id+'/'+suffix,name+' · '+label,obj,key,range,def,name);
    const te=(obj,key,values,def,label=key,suffix=key)=>e(id+'/'+suffix,name+' · '+label,obj,key,values,def,name);
    tr(t,'volume',[0,1,.01],.75,'Volume');
    te(t,'type',types,'Sampler','Voice');
    te(t,'route',p.buses.map((_,i)=>i),0,'Output');
    te(t,'preset',presets,presets[0],'Preset');
    for(const k of ['mute','solo']) te(t,k,[false,true],false);
    tr(t,'root',[0,127,1],SAMPLE_ROOT,'Root MIDI');
    for(const [k,lim] of Object.entries(toneLimits)) tr(t.patch,k,lim,d[k],k,'patch/'+k);
    te(t.patch,'filterMode',['LP12','LP24','HP12','BP12'],d.filterMode,'Filter mode','patch/filterMode');
    t.patch.osc.forEach((o,i)=>{
      for(const [k,lim] of Object.entries(oscLimits)) tr(o,k,lim,d.osc[i][k],`OSC ${i+1} · ${k}`,`osc/${i}/${k}`);
      te(o,'wave',waves,d.osc[i].wave,`OSC ${i+1} · Wave`,`osc/${i}/wave`);
      te(o,'voices',[1,3,5],d.osc[i].voices,`OSC ${i+1} · Voices`,`osc/${i}/voices`);
    });
    for(const [k,values] of [['mode',directions],['step',divisions.map(x=>x[1])],['octaves',[1,2,3]]]) te(t.patch.arp,k,values,d.arp[k],'Arp · '+k,'arp/'+k);
    tr(t.patch.arp,'gate',[.1,1,.01],d.arp.gate,'Arp · Gate','arp/gate');
    for(const [k,lim] of Object.entries({start:[0,99.9,.1],end:[.1,100,.1],fine:[-100,100,1],level:[0,2,.01]})) tr(t.sampler,k,lim,sm[k],'Sample · '+k,'sample/'+k);
    for(const k of ['reverse','loop','normalize']) te(t.sampler,k,[false,true],sm[k],'Sample · '+k,'sample/'+k);
    const kd=kickDefaults();
    for(const [k,lim] of Object.entries(kickLimits)) tr(t.kicker,k,lim,kd[k],'GSDkicker · '+k,'kicker/'+k);
    // Note velocity is stored per note, not a global instrument parameter.
    if(includeAllNotes||noteIds.size) for(const n of t.notes) if(includeAllNotes||noteIds.has(id+'/note/'+n.id+'/velocity')) tr(n,'v',[1,127,1],100,'Note velocity · '+(n.b+1).toFixed(2), 'note/'+n.id+'/velocity');
  }
  return {map, find(obj,key){
    const found=defaults.get(obj)?.get(key);if(found)return found;
    if(key==='v')for(const t of p.tracks)if(t.notes.includes(obj)){
      r('track/'+t.instrumentId+'/note/'+obj.id+'/velocity',t.name+' · Note velocity · '+(obj.b+1).toFixed(2),obj,'v',[1,127,1],100,t.name);
      return defaults.get(obj).get(key);
    }
  }};
}
export function curve(t,bend=0) { return bend>=0 ? Math.pow(t,1+4*bend) : 1-Math.pow(1-t,1-4*bend); }
export function valueAt(clip,beat) {
  if(beat < clip.start-1e-8) return undefined;
  const x=clamp((beat-clip.start)/clip.length), a=clip.points;
  let lo=0,hi=a.length-1;
  while(hi-lo>1){ const m=(lo+hi)>>1; if(a[m].x<=x)lo=m;else hi=m; }
  const l=a[lo],r=a[hi];
  return l.y+(r.y-l.y)*curve(clamp((x-l.x)/(r.x-l.x)),l.bend);
}
export function newClip(d,bars) {
  const y=d.encode(d.obj[d.key]);
  return {id:uid(),target:d.id,start:0,length:bars*4,points:[{x:0,y,bend:0},{x:1,y,bend:0}]};
}
export function validateAutomation(p) {
  if(p.automation===undefined) p.automation=[];
  if(!Array.isArray(p.automation)||p.automation.length>MAX_CLIPS) throw Error('Invalid automation list');
  const ids=new Set(), used=new Set(), map=targets(p).map;
  const ok=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
  for(const c of p.automation){
    if(!c||typeof c.id!=='string'||!c.id||ids.has(c.id)||used.has(c.target)||!map.has(c.target)||!ok(c.start,0,p.bars*4-1/32)||!ok(c.length,1/32,p.bars*4-c.start+1e-8)||!Array.isArray(c.points)||c.points.length<2||c.points.length>MAX_POINTS) throw Error('Invalid automation clip');
    ids.add(c.id);used.add(c.target);
    let last=-1;
    for(const q of c.points){if(!q||!ok(q.x,0,1)||q.x<=last||!ok(q.y,0,1)||!ok(q.bend,-1,1))throw Error('Invalid automation point');last=q.x;}
    if(c.points[0].x!==0||last!==1)throw Error('Invalid automation endpoints');
  }
}
export function cleanAutomation(p){
  if(!p.automation?.length){p.automation=[];return;}
  const map=targets(p).map, end=p.bars*4;
  p.automation=(p.automation||[]).filter(c=>map.has(c.target)&&c.start<=end-1/32);
  for(const c of p.automation)c.length=Math.min(c.length,end-c.start);
}
// Isolated playback snapshot. Never modify values stored by the user.
export function automationEngine(p){
  const clips=p.automation||[], active=clips.length>0, baseBpm=p.bpm;
  if(!active)return {active:false,at:()=>p,noteAt:(_t,n)=>n,timeAt:b=>b*60/baseBpm,beatAt:s=>s*baseBpm/60,length:p.bars*4,duration:p.bars*4*60/baseBpm,bpmAt:()=>baseBpm,arpAnimated:()=>false};
  // Copy the parameter objects but not the note lists; velocity is handled per event.
  const copy={...p,masterSlots:structuredClone(p.masterSlots),buses:structuredClone(p.buses),tracks:p.tracks.map(t=>({...t,patch:structuredClone(t.patch),sampler:{...t.sampler},kicker:{...t.kicker},notes:[]}))};
  let map=targets(copy).map;
  const base=targets(p).map;
  const entries=clips.map(c=>({c,d:base.get(c.target)})).filter(x=>x.d);
  const presetsAuto=entries.filter(x=>x.c.target.endsWith('/preset'));
  for(const t of copy.tracks){const prefix='track/'+t.instrumentId;const preset=entries.some(x=>x.c.target===prefix+'/preset');t.dynamicVoices=[0,1,2,3].map(i=>preset||entries.some(x=>x.c.target===prefix+'/osc/'+i+'/voices'));}
  const noteClips=new Map(entries.filter(x=>x.c.target.includes('/note/')).map(x=>[x.c.target,x]));
  const normal=entries.filter(x=>!x.c.target.includes('/note/')&&!x.c.target.endsWith('/preset'));
  const tempo=entries.find(x=>x.c.target==='tempo');
  function bpmAt(b){const v=tempo&&valueAt(tempo.c,b);return v===undefined||!tempo?baseBpm:tempo.d.decode(v);}
  function at(b){
    if(!active)return p;
    for(const {c,d} of presetsAuto){
      const v=valueAt(c,b), name=v===undefined?d.obj.preset:d.decode(v);
      const t=copy.tracks.find(t=>c.target==='track/'+t.instrumentId+'/preset');
      if(t.preset!==name){t.preset=name;t.patch=name===d.obj.preset?structuredClone(d.obj.patch):patch(name);map=targets(copy).map;}
    }
    for(const {c,d} of normal){const a=map.get(c.target), v=valueAt(c,b);if(a)a.obj[a.key]=v===undefined?d.obj[d.key]:a.decode(v);}
    for(const t of copy.tracks){t.root=Math.round(t.root);t.sampler.start=Math.min(t.sampler.start,t.sampler.end-.1);}
    return copy;
  }
  function noteAt(t,n,b){const prefix='track/'+t.instrumentId+'/note/', x=noteClips.get(prefix+n.id+'/velocity')||noteClips.get(prefix+n.id.replace(/@\d+$/,'')+'/velocity');const v=x&&valueAt(x.c,b);return x&&v!==undefined?{...n,v:Math.round(x.d.decode(v))}:n;}
  // Piecewise integrated tempo map, shared by live transport and offline export.
  const length=p.bars*4, resolution=32, times=tempo?new Float64Array(length*resolution+1):null;
  if(times)for(let i=1;i<times.length;i++)times[i]=times[i-1]+60/bpmAt((i-.5)/resolution)/resolution;
  function timeAt(b){if(!times)return b*60/baseBpm;if(b<=0)return b*60/bpmAt(0);if(b>=length)return times[times.length-1]+(b-length)*60/bpmAt(length);const x=b*resolution,i=Math.floor(x);return times[i]+(times[i+1]-times[i])*(x-i);}
  function beatAt(s){if(!times)return s*baseBpm/60;if(s<=0)return s*bpmAt(0)/60;if(s>=times[times.length-1])return length+(s-times[times.length-1])*bpmAt(length)/60;let l=0,h=times.length-1;while(h-l>1){const m=(l+h)>>1;if(times[m]<=s)l=m;else h=m;}return (l+(s-times[l])/(times[h]-times[l]))/resolution;}
  return {active,at,noteAt,timeAt,beatAt, length, duration:timeAt(length), bpmAt, arpAnimated:t=>entries.some(x=>x.c.target.startsWith('track/'+t.instrumentId+'/arp/')||x.c.target==='track/'+t.instrumentId+'/preset'||x.c.target==='track/'+t.instrumentId+'/type')};
}
