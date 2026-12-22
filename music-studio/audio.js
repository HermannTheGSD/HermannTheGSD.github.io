import { kickBuffer } from "./kicker.js";
import { automationEngine } from "./automation.js";
import { timelineEvents, automationTail } from "./timeline.js";
import { synthBank } from "./synthesis.js";
import { pattern } from "./arpeggio.js";
import { processor, lengthOfTail } from "./effects.js";
const rate = 44100;
function gain(c, value) {
  let g = c.createGain();
  g.gain.value = value;
  return g;
}
function filter(c, type, f, q = 1) {
  let n = c.createBiquadFilter();
  n.type = type;
  n.frequency.value = f;
  n.Q.value = q;
  return n;
}
const caches = new WeakMap();
function noise(c, key, seconds, decay = 0) {
  let cache = caches.get(c);
  if (!cache) {
    cache = new Map();
    caches.set(c, cache);
  }
  if (cache.has(key)) return cache.get(key);
  const b = c.createBuffer(
    decay ? 2 : 1,
    Math.ceil(seconds * c.sampleRate),
    c.sampleRate,
  );
  let seed = 797;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const a = b.getChannelData(ch);
    for (let i = 0; i < a.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      a[i] =
        (seed / 2147483648 - 1) * (decay ? (1 - i / a.length) ** decay : 1);
    }
  }
  cache.set(key, b);
  return b;
}
function chain(...nodes) {
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  return nodes[nodes.length-1];
}
export function graph(c, p, meter = false, automate = false) {
  const master = gain(c, p.master * 0.68),
    limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.ratio.value = 16;
  limiter.knee.value = 3;
  chain(master, limiter, c.destination);
  const analyser = meter ? c.createAnalyser() : null;
  if (analyser) {
    analyser.fftSize = 512;
    limiter.connect(analyser);
  }
  const buses = [],
    tracks = new Map(),
    voices = new Set();
  const mix = {
    input: gain(c, 1),
    level: master,
    units: new Map(),
    order: null,
  };
  function connectSlots(ch, slots, bpm) {
    const order=JSON.stringify(slots.map(s=>[s.id,s.type]));
    if(order!==ch.order){
      ch.input.disconnect();for(const u of ch.units.values())u.output.disconnect();
      const next=new Map();let tail=ch.input;
      for(const s of slots){
        let u=ch.units.get(s.id);
        if(!u||u.type!==s.type){
          const fx=processor(c,s.type),input=gain(c,1),output=gain(c,1),dry=gain(c,s.on?0:1),wet=gain(c,s.on?1:0);
          chain(input,dry,output);chain(input,fx.input);chain(fx.output,wet,output);
          u={type:s.type,input,output,dry,wet,fx,dispose(){fx.dispose();[input,output,dry,wet].forEach(n=>n.disconnect());}};
        }
        next.set(s.id,u);tail.connect(u.input);tail=u.output;
      }
      tail.connect(ch.level);for(const [id,u] of ch.units)if(next.get(id)!==u)u.dispose();ch.units=next;ch.order=order;
    }
    for(const s of slots){const u=ch.units.get(s.id);parameter(u.dry.gain,s.on?0:1);parameter(u.wet.gain,s.on?1:0);u.fx.update(s.params,bpm);}
  }
  function update(project) {
    const busSolo = project.buses.some((b) => b.solo),
      trackSolo = project.tracks.some((t) => t.solo);
    project.buses.forEach((b, i) => {
      let ch = buses[i];
      if (!ch) {
        const input = gain(c, 1),
          level = gain(c, 1),
          pan = c.createStereoPanner();
        chain(level, pan, mix.input);
        const meterNode = meter ? c.createAnalyser() : null;
        if (meterNode) {
          meterNode.fftSize = 256;
          pan.connect(meterNode);
        }
        ch = {
          input,
          level,
          pan,
          meter: meterNode,
          units: new Map(),
          order: null,
        };
        buses[i] = ch;
      }
      const level = b.mute || (busSolo && !b.solo) ? 0 : b.gain;
      parameter(ch.level.gain, level);
      parameter(ch.pan.pan, b.pan);
      connectSlots(ch, b.slots, project.bpm);
    });
    connectSlots(mix, project.masterSlots, project.bpm);
    const existing = new Set();
    for (const t of project.tracks) {
      const id = t.instrumentId;
      existing.add(id);
      let tr = tracks.get(id);
      if (!tr) {
        tr = { input: gain(c, 0), route: -1 };
        tracks.set(id, tr);
      }
      if (tr.route !== t.route) {
        tr.input.disconnect();
        tr.input.connect(buses[t.route].input);
        tr.route = t.route;
      }
      parameter(tr.input.gain, t.mute || (trackSolo && !t.solo) ? 0 : t.volume);
    }
    for (const [id, tr] of tracks)
      if (!existing.has(id)) {
        tr.input.disconnect();
        tracks.delete(id);
      }
    while (buses.length > project.buses.length) disposeBus(buses.pop());
    parameter(master.gain, project.master * 0.68);
    for (const v of voices) {
      const t = project.tracks.find((t) => t.instrumentId === v.trackId);
      if (t) { if(v.start <= c.currentTime) v.adjust(t); }
      else v.release(0.008);
    }
  }
  const last = new WeakMap();
  function parameter(param, value) {
    if (last.get(param) === value) return;
    if (!last.has(param) || (!meter && !automate)) param.value = value;
    else param.setTargetAtTime(value, c.currentTime, 0.008);
    last.set(param, value);
  }
  function disposeBus(ch) {
    for (const u of ch.units.values()) u.dispose();
    ch.input.disconnect();
    ch.level.disconnect();
    ch.pan.disconnect();
  }
  update(p);
  return {
    master,
    analyser,
    buses,
    update,
    play(t, n, time, duration, samples, elapsed = 0) {
      const target = tracks.get(t.instrumentId);
      if (!target) return;
      const v = voice(
        c,
        t,
        n,
        time,
        duration,
        target.input,
        samples,
        elapsed,
        () => voices.delete(v),
      );
      if (v && (meter || automate)) voices.add(v);
      return v;
    },
    releaseVoices() {
      for (const v of voices) v.release(0.012);
    },
    dispose() {
      for (const v of voices) v.release(0.008);
      voices.clear();
      for (const tr of tracks.values()) tr.input.disconnect();
      for (const ch of buses) disposeBus(ch);
      for (const u of mix.units.values()) u.dispose();
      mix.input.disconnect();
      limiter.disconnect();
      master.disconnect();
    },
  };
}
const sampleInfo = new WeakMap();
function sampleSource(c, buffer, reverse, normalize) {
  let cache = sampleInfo.get(buffer);
  if (!cache) {
    cache = {};
    sampleInfo.set(buffer, cache);
  }
  if (reverse && !cache.reverse) {
    const b = c.createBuffer(
      buffer.numberOfChannels,
      buffer.length,
      buffer.sampleRate,
    );
    for (let i = 0; i < b.numberOfChannels; i++)
      b.getChannelData(i).set(buffer.getChannelData(i).slice().reverse());
    cache.reverse = b;
  }
  if (normalize && cache.peak === undefined) {
    let peak = 0;
    for (let i = 0; i < buffer.numberOfChannels; i++) {
      for (const v of buffer.getChannelData(i))
        peak = Math.max(peak, Math.abs(v));
    }
    cache.peak = peak;
  }
  return {
    buffer: reverse ? cache.reverse : buffer,
    scale: normalize && cache.peak > 0 ? 1 / cache.peak : 1,
  };
}
export function voice(
  c,
  t,
  n,
  start,
  duration,
  out,
  samples,
  elapsed = 0,
  finished = () => {},
) {
  const a = { ...t.patch },
    env = gain(c, 0),
    amp = (n.v / 127) * 0.62;
  if (!amp) return;
  const sources = [],
    nodes = [env];
  let onDone = () => {},
    adjust = () => {},
    sampleDuration,
    released = false,
    done = false;
  const kill = gain(c, 1);
  kill.connect(out);
  nodes.push(kill);
  let end = start + duration,
    bufferOffset = 0;
  function oscillator(type, f) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    sources.push(o);
    return o;
  }
  const exp = (param, v, when) =>
    param.exponentialRampToValueAtTime(Math.max(0.00001, v), when);
  if (t.type === "Synth" || t.type === "Sampler") {
    if (t.type === "Sampler") {
      const lp = filter(c, "lowpass", a.cutoff, a.resonance);
      nodes.push(lp);
      chain(lp, env, kill);
      const updateFilter = (t) => {
        lp.frequency.setTargetAtTime(t.patch.cutoff, c.currentTime, 0.008);
        lp.Q.setTargetAtTime(t.patch.resonance, c.currentTime, 0.008);
      };
      const buffer = samples.get(t.asset);
      if (!buffer) {
        nodes.forEach((n) => n.disconnect());
        return;
      }
      const src = c.createBufferSource();
      const sm = t.sampler,
        info = sampleSource(c, buffer, sm.reverse, sm.normalize);
      src.buffer = info.buffer;
      const lo =
          (buffer.duration * (sm.reverse ? 100 - sm.end : sm.start)) / 100,
        hi = (buffer.duration * (sm.reverse ? 100 - sm.start : sm.end)) / 100;
      const speed = (t) => 2 ** ((n.k - t.root + t.sampler.fine / 100) / 12);
      src.playbackRate.value = speed(t);
      src.loop = sm.loop;
      src.loopStart = lo;
      src.loopEnd = hi;
      const offset = elapsed * speed(t);
      bufferOffset = lo + (sm.loop ? offset % (hi - lo) : offset);
      if (bufferOffset >= hi) {
        nodes.forEach((n) => n.disconnect());
        return;
      }
      if (!sm.loop) sampleDuration = hi - bufferOffset;
      const trimGain = gain(c, sm.level * info.scale);
      nodes.push(trimGain);
      chain(src, trimGain, lp);
      sources.push(src);
      adjust = (t) => {
        updateFilter(t);
        src.playbackRate.setTargetAtTime(speed(t), c.currentTime, 0.008);
        trimGain.gain.setTargetAtTime(
          t.sampler.level *
            sampleSource(c, buffer, false, t.sampler.normalize).scale,
          c.currentTime,
          0.008,
        );
      };
    } else {
      const bank = synthBank(c, t, n, start, elapsed, oscillator, nodes, env);
      adjust = bank.update;
      onDone = bank.finish;
      env.connect(kill);
    }
    const levelAt = (time) => {
      if (time < a.attack) return (amp * time) / a.attack;
      const phase = Math.min(1, (time - a.attack) / a.decay);
      const decay =
        t.type === "Synth"
          ? (Math.exp(-4 * phase) - Math.exp(-4)) / (1 - Math.exp(-4))
          : 1 - phase;
      return amp * (a.sustain + (1 - a.sustain) * decay);
    };
    env.gain.setValueAtTime(levelAt(elapsed), start);
    const finish = elapsed + duration,
      held = levelAt(finish);
    const segments = t.type === "Synth" ? 12 : 1;
    for (let i = 0; i <= segments; i++) {
      const point = a.attack + (a.decay * i) / segments;
      if (point > elapsed && point < finish)
        env.gain.linearRampToValueAtTime(
          levelAt(point),
          start + point - elapsed,
        );
    }
    env.gain.linearRampToValueAtTime(held, end);
    end += a.release;
    if (t.type === "Synth" && held > 0.0001) {
      env.gain.exponentialRampToValueAtTime(0.00005, end - 0.001);
    }
    env.gain.linearRampToValueAtTime(0, end);
  } else if (t.type === "GSDkicker") {
    const gate = elapsed + duration;
    const buffer = kickBuffer(c,t.kicker,n.k,n.v,gate);
    if(elapsed >= buffer.duration){nodes.forEach(n=>n.disconnect());return;}
    const src=c.createBufferSource();src.buffer=buffer;sources.push(src);
    bufferOffset=elapsed;end=start+buffer.duration-elapsed;
    env.gain.value=t.kicker.level;chain(src,env,kill);
    adjust = t => {if(t.type === "GSDkicker")env.gain.setTargetAtTime(t.kicker.level,c.currentTime,.008);};
  } else {
    const pitch =
      2 **
      ((n.k - (t.type === "Hi-hat" ? 70 : 60)) / 12);
    duration = Math.max(
      0.025,
      Math.min(
        duration,
        t.type === "Clap" ? 0.2 : 0.12,
      ),
    );
    end = start + duration;
    {
      const src = c.createBufferSource();
      src.buffer = noise(c, "noise", 0.6);
      sources.push(src);
      const f = filter(
        c,
        t.type === "Clap" ? "bandpass" : "highpass",
        Math.min(16000, (t.type === "Clap" ? 1600 : 6500) * pitch),
        0.75,
      );
      nodes.push(f);
      chain(src, f, env);
    }
    env.connect(kill);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(amp, start + 0.002);
    exp(env.gain, 0.00001, end);
  }
  if (!sources.length) {
    nodes.forEach((n) => n.disconnect());
    return;
  }
  let left = sources.length;
  for (const s of sources) {
    s.onended = () => {
      s.disconnect();
      if (!--left) {
        done = true;
        nodes.forEach((n) => n.disconnect());
        onDone();
        finished();
      }
    };
    if (s.buffer && sampleDuration !== undefined)
      s.start(start, bufferOffset, sampleDuration);
    else if (s.buffer) s.start(start, bufferOffset);
    else s.start(start);
    s.stop(end + 0.004);
  }
  return {
    trackId: t.instrumentId,
    start,
    adjust,
    release(seconds = a.release) {
      if (released || done) return;
      released = true;
      const now = c.currentTime,
        finish = Math.min(end + 0.004, now + Math.max(0.006, seconds));
      kill.gain.setValueAtTime(now < start ? 0 : 1, now);
      if (now >= start && seconds > 0.03 && finish - now > 0.004)
        kill.gain.exponentialRampToValueAtTime(0.0001, finish - 0.001);
      kill.gain.linearRampToValueAtTime(0, Math.max(now + 0.001, finish));
      for (const source of sources)
        source.stop(Math.max(now + 0.002, finish + 0.002));
    },
  };
}
export function events(p) {
  const solo = p.tracks.some((t) => t.solo);
  return p.tracks
    .flatMap((t) =>
      t.mute || (solo && !t.solo) ? [] : pattern(t).map((n) => ({ t, n })),
    )
    .sort((a, b) => a.n.b - b.n.b);
}
export async function render(p, samples) {
  const a=automationEngine(p),tail=automationTail(p), frames=Math.ceil(rate*(a.duration+tail+.05));
  // Avoid exceeding browser memory limits on very long projects.
  if(frames>rate*60*25)throw Error('Export exceeds 25 minutes; shorten the project or effect tails');
  const c=new OfflineAudioContext(2,frames,rate),g=graph(c,a.at(0),false,a.active);
  if(!a.active){
    for(const {t,n} of events(p))g.play(t,n,a.timeAt(n.b),a.timeAt(n.b+n.d)-a.timeAt(n.b),samples);
    const data=await c.startRendering();g.dispose();return data;
  }
  const list=timelineEvents(p,a);let index=0;
  // Suspensions on exact render-quantum boundaries allow both AudioParams and
  // discrete graph/wavetable changes to be rendered using the live graph.
  const interval=128*9, until=Math.ceil(a.duration*rate/128)*128;
  function schedule(from,to){
    g.update(a.at(Math.min(a.length,a.beatAt(from/rate))));
    while(index<list.length&&a.timeAt(list[index].n.b)<to/rate){
      const {t,n,i}=list[index++],track=a.at(n.b).tracks[i];
      g.play(track,a.noteAt(t,n,n.b),a.timeAt(n.b),a.timeAt(n.b+n.d)-a.timeAt(n.b),samples);
    }
  }
  schedule(0,Math.min(interval,until));
  let next=Math.min(interval,until), suspended=next<frames?c.suspend(next/rate):null;
  const rendering=c.startRendering();
  try{
    while(suspended){
      await suspended;
      const at=next;
      if(at>=until){g.update(a.at(a.length));suspended=null;}
      else{next=Math.min(at+interval,until);schedule(at,next);suspended=next<frames?c.suspend(next/rate):null;}
      await c.resume();
    }
    return await rendering;
  }finally{g.dispose();}
}
