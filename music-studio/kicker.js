// GSDkicker: deterministic, phase-integrated percussion synthesis.
// Four-times oversampling and a Blackman-windowed low-pass FIR suppress
// aliasing from nonlinear drive before decimation to the audio context rate.
export const kickLimits = {
  length:[.025,2,.005], frequency:[30,100,1], sweep:[0,48,1], pitchDecay:[.005,.25,.005],
  pitchCurve:[.4,2.5,.05], punch:[0,1,.01], punchDecay:[.005,.15,.005],
  tail:[.05,1,.01], harmonics:[0,1,.01], drive:[0,1,.01],
  click:[0,1,.01], clickDecay:[.002,.04,.001], clickTone:[1000,10000,100],
  velocity:[0,1,.01], level:[0,1,.01]
};
export const kickDefaults=()=>({length:.48,frequency:48,sweep:32,pitchDecay:.045,pitchCurve:1.15,punch:.65,punchDecay:.035,tail:.45,harmonics:.18,drive:.23,click:.22,clickDecay:.009,clickTone:4200,velocity:.8,level:.9});
export const kickPresets={
  'Modern punch':{}, 'Deep sub':{length:.85,frequency:42,sweep:27,pitchDecay:.035,punch:.4,tail:.75,harmonics:.06,drive:.12,click:.08},
  'Hard dance':{length:.63,frequency:51,sweep:40,pitchDecay:.065,punch:.9,tail:.67,harmonics:.45,drive:.86,click:.24},
  'Techno rumble':{length:1.15,frequency:39,sweep:30,pitchDecay:.055,tail:.85,harmonics:.33,drive:.56,click:.16},
  'Tight acoustic':{length:.23,frequency:65,sweep:20,pitchDecay:.025,punch:.45,tail:.25,harmonics:.13,drive:.08,click:.37,clickTone:2900}
};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const OS=4, R=40, TAU=2*Math.PI;
const fir=Float64Array.from({length:2*R+1},(_,i)=>{const x=i-R,fc=.108;return (x?Math.sin(TAU*fc*x)/(Math.PI*x):2*fc)*(.42+.5*Math.cos(Math.PI*x/R)+.08*Math.cos(2*Math.PI*x/R));});
const sum=fir.reduce((a,b)=>a+b,0);for(let i=0;i<fir.length;i++)fir[i]/=sum;
export function kickPCM(p,key,velocity,rate,gate=Infinity){
  const frames=Math.max(1,Math.round(Math.min(p.length,gate)*rate));
  const full=Math.max(1,Math.round(p.length*rate)), sr=rate*OS, raw=new Float32Array(frames*OS+2*R);
  const base=clamp(p.frequency*2**((key-48)/12),18,1000), v=clamp(velocity/127,0,1);
  const impact=.65+.35*v, amp=(1-p.velocity)+p.velocity*v;
  const drive=1+15*p.drive*p.drive, norm=Math.tanh(drive), fade=Math.min(.012,frames/rate*.25), attack=.00065;
  const noiseLP=1-Math.exp(-TAU*Math.min(p.clickTone,sr*.15)/sr), noiseHP=1-Math.exp(-TAU*650/sr), dc=1-Math.exp(-TAU*8/sr);
  let phase=0, seed=0x5ca1ab1e, low=0, slow=0, mean=0;
  for(let i=0;i<frames*OS;i++){
    const t=i/sr, u=t/(full/rate), f=Math.min(sr*.11,base*2**(p.sweep/12*Math.exp(-Math.pow(t/p.pitchDecay,p.pitchCurve))));
    const body=Math.sin(phase), overtone=.68*Math.sin(2*phase)+.32*Math.sin(3*phase);
    phase=(phase+TAU*f/sr)%TAU;
    const env=Math.exp(-u*(8-6.5*p.tail))*(.62+.38*Math.exp(-t/p.punchDecay));
    const punch=1+p.punch*impact*1.6*Math.exp(-t/p.punchDecay);
    const tone=(body+p.harmonics*.48*overtone)/(1+p.harmonics*.48);
    const shaped=Math.tanh(tone*drive*punch)/norm;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=seed/2147483648-1;low+=noiseLP*(noise-low);slow+=noiseHP*(low-slow);
    const tick=(low-slow)*1.8*p.click*impact*Math.exp(-t/p.clickDecay);
    const inFade=Math.min(1,t/attack), outFade=clamp((frames/rate-t)/fade,0,1);
    const envelope=inFade*inFade*(3-2*inFade)*outFade*outFade*(3-2*outFade);
    const x=(shaped*env*.78+tick*.38)*amp*envelope;
    mean+=dc*(x-mean);raw[i+R]=(x-mean)*outFade;
  }
  const out=new Float32Array(frames);let peak=0;
  for(let i=0;i<frames;i++){let x=0;for(let j=0;j<fir.length;j++)x+=raw[i*OS+j]*fir[j];out[i]=x;peak=Math.max(peak,Math.abs(x));}
  // Fixed safety ceiling, never normalize quieter hits upward.
  const scale=peak>.96?.96/peak:1;for(let i=0;i<frames;i++)out[i]*=scale;
  if(frames>1){out[0]=0;out[frames-1]=0;}
  return out;
}
const buffers=new WeakMap();
export function kickBuffer(c,p,key,velocity,gate){
  let cache=buffers.get(c);if(!cache){cache=new Map();buffers.set(c,cache);}
  const frames=Math.max(1,Math.round(Math.min(p.length,gate)*c.sampleRate));
  const id=JSON.stringify([Object.keys(kickLimits).filter(k=>k!=='level').map(k=>p[k]),key,velocity,frames]);
  if(cache.has(id)){const b=cache.get(id);cache.delete(id);cache.set(id,b);return b;}
  const pcm=kickPCM(p,key,velocity,c.sampleRate,frames/c.sampleRate),b=c.createBuffer(1,pcm.length,c.sampleRate);b.copyToChannel(pcm,0);
  cache.set(id,b);while(cache.size>48)cache.delete(cache.keys().next().value);return b;
}
