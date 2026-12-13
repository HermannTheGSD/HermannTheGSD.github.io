import { pattern, pick } from './arpeggio.js';
import { lengthOfTail } from './effects.js';
import { targets } from './automation.js';
// Generate the arpeggiator from the settings at each step instead of freezing it
// at song start. For an Off segment, use the original note onsets.
function automatedPattern(t, a, trackIndex) {
  const src=[...t.notes].sort((a,b)=>a.b-b.b), result=[];
  let next=0;
  while(next<src.length){
    const first=next, anchor=src[first].b;
    let end=anchor;
    do{end=Math.max(end,src[next].b+src[next].d);next++;}while(next<src.length&&src[next].b<end-1e-8);
    let cursor=first,active=[],b=anchor,index=0;
    // Include all note starts while Off, and check for mode changes at 1/32 beat.
    for(;b<end-1e-8;){
      const current=a.at(b).tracks[trackIndex], arp=current.patch.arp;
      const incoming=[];
      while(cursor<next&&src[cursor].b<=b+1e-8){active.push(src[cursor]);incoming.push(src[cursor++]);}
      active=active.filter(n=>n.b+n.d>b+1e-8);
      if(current.type!=='Synth'||arp.mode==='Off'){
        for(const n of incoming)if(n.b>=b-1e-8)result.push(n);
        b=Math.min(b+1/32,cursor<next?src[cursor].b:Infinity);
      }else{
        const v=pick(active,arp,index);
        if(v)result.push({id:v.n.id+'@'+index,b,k:v.k,v:v.n.v,d:Math.min(arp.step*arp.gate,v.n.b+v.n.d-b)});
        b+=arp.step;
      }
      index++;
    }
  }
  return result;
}
export function timelineEvents(p,a){
  return p.tracks.flatMap((t,i)=>(a.arpAnimated(t)?automatedPattern(t,a,i):pattern(t)).map(n=>({t,n,i}))).sort((a,b)=>a.n.b-b.n.b);
}
// Conservative tail bound only for affected parameters. Independent maxima
// avoid truncating long echoes when wet level and decay peak at different beats.
export function automationTail(p){
  if(!p.automation?.length)return lengthOfTail(p);
  const copy={...p,masterSlots:structuredClone(p.masterSlots),buses:structuredClone(p.buses),tracks:p.tracks.map(t=>({...t,notes:[],patch:structuredClone(t.patch),sampler:{...t.sampler},kicker:{...t.kicker}}))};
  const m=targets(copy).map;
  for(const c of p.automation){
    const d=m.get(c.target);if(!d)continue;
    const vals=c.points.map(q=>d.decode(q.y));
    if(c.target==='tempo')copy.bpm=Math.min(copy.bpm,...vals);
    else if(c.target.endsWith('/preset'))d.obj.patch.release=Math.max(3,d.obj.patch.release);
    else if(c.target.endsWith('/on'))d.obj.on=d.obj.on||vals.includes(true);
    else if(c.target.endsWith('/release')||c.target.includes('/fx/')){if(!d.values)d.obj[d.key]=Math.max(d.obj[d.key],...vals);}
  }
  return lengthOfTail(copy);
}
