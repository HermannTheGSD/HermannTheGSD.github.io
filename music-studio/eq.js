// Stable flat parameter IDs preserve existing three-band EQ automation.
// Legacy shelf/peak/shelf bands are reserved; new points use 12 bell filters.
export const EQ_MIN=20, EQ_MAX=20000, EQ_DB=18;
export const eqBands = [
  {id:'low',label:'Legacy low shelf',type:'lowshelf',hz:200},
  {id:'mid',label:'Legacy mid bell',type:'peaking',hz:1200},
  {id:'high',label:'Legacy high shelf',type:'highshelf',hz:5000},
  ...Array.from({length:12},(_,i)=>({id:`band${i+1}`,label:`Band ${i+1}`,type:'peaking',hz:1000}))
].map(b=>({...b, active:`${b.id}Active`, frequency:`${b.id}Hz`, gain:['low','mid','high'].includes(b.id)?b.id:`${b.id}Gain`, q:`${b.id}Q`}));
export const eqLimits=Object.fromEntries(eqBands.flatMap(b=>[
  [b.active,[0,1,1,0]], [b.frequency,[EQ_MIN,EQ_MAX,1,b.hz]],
  [b.gain,[-EQ_DB,EQ_DB,.1,0]], ...(b.type==='peaking'?[[b.q,[.1,24,.01,b.id==='mid'?.8:1]]]:[])
]));
export function eqDefaults(values={}) {
  const p={...Object.fromEntries(Object.entries(eqLimits).map(([k,r])=>[k,r[3]])),...values};
  // Old projects and callers have only low/mid/high. Keep the original filters,
  // even when a base gain is zero (it may be automated later).
  if(!eqBands.some(b=>Object.hasOwn(values,b.active)) && ['low','mid','high'].some(k=>Object.hasOwn(values,k)))
    for(const b of eqBands.slice(0,3))p[b.active]=1;
  return p;
}
export function migrateEQ(p) {
  if(!p||typeof p!=='object'||Array.isArray(p))return p;
  if(!eqBands.some(b=>Object.hasOwn(p,b.active)) && ['low','mid','high'].every(k=>Object.hasOwn(p,k)))return eqDefaults(p);
  return p;
}
export function activeEQ(p){return eqBands.filter(b=>p[b.active]===1 || (!Object.hasOwn(p,b.active)&&['low','mid','high'].includes(b.id)));}
export function eqAutomationSpecs(p){return activeEQ(p).flatMap(b=>[
  [b.frequency,eqLimits[b.frequency]], [b.gain,eqLimits[b.gain]], ...(b.type==='peaking'?[[b.q,eqLimits[b.q]]]:[])
]);}
export function eqValues(p,b,sampleRate){return {
  frequency:Math.min(sampleRate*.49,p[b.frequency]??b.hz),
  gain:p[b.gain]??0,
  Q:b.type==='peaking'?(p[b.q]??eqLimits[b.q][3]):.8
};}
// Native Web Audio response calculation, shared with the audio processor's
// exact filter type, gain, frequency and Q. No playing AudioContext is needed.
let responseContext, responseNodes;
export function eqResponse(p,frequencies,sampleRate=44100){
  if(!responseContext||responseContext.sampleRate!==sampleRate){
    responseContext=new OfflineAudioContext(1,1,sampleRate);responseNodes=new Map();
  }
  const bands=activeEQ(p),total=new Float32Array(frequencies.length),curves=[];
  const phase=new Float32Array(frequencies.length);
  for(const b of bands){
    let n=responseNodes.get(b.id);
    if(!n){n=responseContext.createBiquadFilter();n.type=b.type;responseNodes.set(b.id,n);}
    const v=eqValues(p,b,sampleRate);n.frequency.value=v.frequency;n.gain.value=v.gain;n.Q.value=v.Q;
    const magnitude=new Float32Array(frequencies.length);n.getFrequencyResponse(frequencies,magnitude,phase);
    for(let i=0;i<magnitude.length;i++){magnitude[i]=20*Math.log10(Math.max(1e-12,magnitude[i]));total[i]+=magnitude[i];}
    curves.push({band:b,db:magnitude});
  }
  return {total,curves};
}
