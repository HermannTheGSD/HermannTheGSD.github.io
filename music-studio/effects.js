import { eqLimits, eqDefaults, activeEQ, eqValues } from "./eq.js";
import { uid } from "./ids.js";
import { roomNetwork } from "./room.js";
// Each range is [minimum, maximum, step, default].
const wet = [0, 1, 0.01, 0.3],
  rate = [0.1, 16, 0.1, 1.5],
  hz = [40, 18000, 1, 1600];
export const effects = {
  EQ: eqLimits,
  Distortion: { drive: [0, 1, 0.01, 0.35] },
  Compressor: { amount: [0, 1, 0.01, 0.4] },
  Chorus: { mix: wet },
  Delay: {
    beats: [0.125, 2, 0.125, 0.75],
    mix: wet,
    feedback: [0, 0.75, 0.01, 0.32],
  },
  Reverb: {
    mix: wet,
    decay: [0.25, 8, 0.05, 2.4],
    damping: [0, 1, 0.01, 0.55],
    size: [0, 1, 0.01, 0.55],
    predelay: [0, 180, 1, 15],
  },
  "Low-pass": { cutoff: hz, resonance: [0.1, 12, 0.1, 0.8] },
  "High-pass": { cutoff: [20, 16000, 1, 180], resonance: [0.1, 12, 0.1, 0.7] },
  Tremolo: { depth: [0, 1, 0.01, 0.55], rate },
  "Auto-pan": { depth: [0, 1, 0.01, 0.7], rate },
  Phaser: { depth: [0, 1, 0.01, 0.6], rate },
  Bitcrusher: { bits: [2, 16, 1, 6], mix: wet },
  "Classic space": {
    chorus: [0, 1, 0.01, 0],
    delay: [0, 0.8, 0.01, 0],
    feedback: [0, 0.75, 0.01, 0.32],
    reverb: [0, 1, 0.01, 0],
  },
};
export const slot = (type, values = {}) => ({
  id: uid(),
  type,
  on: true,
  params: type === "EQ" ? eqDefaults(values) : {
    ...Object.fromEntries(
      Object.entries(effects[type]).map(([k, r]) => [k, r[3]]),
    ),
    ...values,
  },
});
export function lengthOfTail(p) {
  const tail = (slots) =>
    slots.reduce((sum, s) => {
      if (!s.on) return sum;
      const v = s.params;
      const echo =
        (s.type === "Delay" && v.mix) || (s.type === "Classic space" && v.delay)
          ? ((60 * (v.beats ?? 0.75)) / p.bpm) *
            (1 +
              Math.ceil(
                Math.log(0.001) / Math.log(Math.max(0.001, v.feedback)),
              ))
          : 0;
      const room =
        (s.type === "Reverb" && v.mix) ||
        (s.type === "Classic space" && v.reverb)
          ? (v.decay ?? 2.1) * 1.6 + (v.predelay ?? 15) / 1000 + 0.1
          : 0;
      return sum + Math.max(room, echo, s.type === "Chorus" ? 0.03 : 0);
    }, 0);
  const seconds = p.buses.map((b) => tail(b.slots));
  return (
    Math.max(...p.tracks.map((t) => t.patch.release)) +
    Math.max(0, ...seconds) +
    tail(p.masterSlots)
  );
}
export function processor(c, type) {
  const owned = [],
    oscillators = [];
  const own = (n) => (owned.push(n), n);
  const gain = (v = 1) => {
    const n = own(c.createGain());
    n.gain.value = v;
    return n;
  };
  const filter = (type, hz) => {
    const n = own(c.createBiquadFilter());
    n.type = type;
    n.frequency.value = hz;
    n.Q.value = 0.8;
    return n;
  };
  const path = (...a) => {
    for (let i = 1; i < a.length; i++) a[i - 1].connect(a[i]);
  };
  const osc = () => {
    const n = own(c.createOscillator());
    n.start();
    oscillators.push(n);
    return n;
  };
  const input = gain(),
    output = gain(),
    updates = [];
  let first = true;
  function set(param, v) {
    if (first) param.value = v;
    else param.setTargetAtTime(v, c.currentTime, 0.008);
  }
  const bind = (param, key, fn = (v) => v) =>
    updates.push((v) => set(param, fn(v[key])));
  function wetDelay(key) {
    const n = own(c.createDelay(3)),
      feedback = gain(),
      wet = gain();
    path(input, n, wet, output);
    path(n, feedback, n);
    bind(wet.gain, key);
    bind(feedback.gain, "feedback");
    updates.push((v, bpm) => set(n.delayTime, (60 * (v.beats ?? 0.75)) / bpm));
  }
  function wetRoom(key) {
    const wet = gain();
    wet.connect(output);
    updates.push(roomNetwork(c, input, wet, own, gain, set));
    bind(wet.gain, key, (v) => 0.9 * v);
  }
  function wetChorus(key) {
    const n = own(c.createDelay(0.1)),
      lfo = osc(),
      wet = gain();
    lfo.frequency.value = 0.8;
    n.delayTime.value = 0.016;
    path(lfo, gain(0.004), n.delayTime);
    path(input, n, wet, output);
    bind(wet.gain, key, (v) => v * 0.65);
  }
  if (["Chorus", "Delay", "Reverb", "Classic space"].includes(type)) {
    path(input, output);
    if (type === "Classic space") {
      wetDelay("delay");
      wetRoom("reverb");
      wetChorus("chorus");
    } else if (type === "Delay") wetDelay("mix");
    else if (type === "Reverb") wetRoom("mix");
    else wetChorus("mix");
  } else if (type === "EQ") {
    const nodes = new Map(), previous = new Map();
    let order = null;
    updates.push((v) => {
      const bands = activeEQ(v), next = bands.map(b=>b.id).join('/');
      if(next!==order){
        input.disconnect();
        for(const n of nodes.values())n.disconnect();
        let tail=input;
        for(const b of bands){
          let n=nodes.get(b.id);
          if(!n){n=filter(b.type,b.hz);nodes.set(b.id,n);}
          tail.connect(n);tail=n;
        }
        tail.connect(output);order=next;
      }
      for(const b of bands){
        const n=nodes.get(b.id), values=eqValues(v,b,c.sampleRate);
        const old=previous.get(b.id);
        for(const [k,value] of Object.entries(values))if(old?.[k]!==value){
          if(!old)n[k].value=value;else set(n[k],value);
        }
        previous.set(b.id,values);
      }
      // A re-used point must start at its new value, not its deleted setting.
      for(const id of previous.keys())if(!bands.some(b=>b.id===id)){
        const n=nodes.get(id);for(const k of ['frequency','gain','Q'])n[k].cancelScheduledValues(c.currentTime);
        previous.delete(id);
      }
    });
  } else if (type === "Low-pass" || type === "High-pass") {
    const n = filter(type === "Low-pass" ? "lowpass" : "highpass", 1000);
    path(input, n, output);
    bind(n.frequency, "cutoff");
    bind(n.Q, "resonance");
  } else if (type === "Compressor") {
    const n = own(c.createDynamicsCompressor());
    path(input, n, output);
    bind(n.threshold, "amount", (v) => -4 - 30 * v);
    bind(n.ratio, "amount", (v) => 1 + 9 * v);
  } else if (type === "Distortion" || type === "Bitcrusher") {
    const n = own(c.createWaveShaper());
    let previous;
    if (type === "Distortion") {
      n.oversample = "2x";
      path(input, n, output);
    } else {
      const dry = gain(),
        wet = gain();
      path(input, dry, output);
      path(input, n, wet, output);
      bind(dry.gain, "mix", (v) => 1 - v);
      bind(wet.gain, "mix");
    }
    updates.push((v) => {
      const key = v.drive ?? v.bits;
      if (previous === key) return;
      previous = key;
      const a = new Float32Array(4097),
        steps = 2 ** (v.bits - 1),
        k = 1 + 12 * v.drive;
      for (let i = 0; i < a.length; i++) {
        const x = i / 2048 - 1;
        a[i] =
          type === "Distortion"
            ? Math.tanh(x * k) / Math.tanh(k)
            : Math.round(x * steps) / steps;
      }
      n.curve = a;
    });
  } else {
    const lfo = osc(),
      depth = gain();
    path(lfo, depth);
    bind(lfo.frequency, "rate");
    if (type === "Auto-pan") {
      const n = own(c.createStereoPanner());
      path(depth, n.pan);
      path(input, n, output);
      bind(depth.gain, "depth");
    }
    if (type === "Tremolo") {
      const n = gain();
      path(depth, n.gain);
      path(input, n, output);
      bind(n.gain, "depth", (v) => 1 - v * 0.5);
      bind(depth.gain, "depth", (v) => v * 0.5);
    }
    if (type === "Phaser") {
      const a = filter("allpass", 700),
        b = filter("allpass", 1150);
      path(input, gain(0.5), output);
      path(input, a, b, gain(0.5), output);
      path(depth, a.frequency);
      path(depth, b.frequency);
      bind(depth.gain, "depth", (v) => v * 610);
    }
  }
  let signature = "";
  return {
    input,
    output,
    update(v, bpm) {
      const next = JSON.stringify(v) + ":" + bpm;
      if (next === signature) return;
      signature = next;
      for (const f of updates) f(v, bpm);
      first = false;
    },
    dispose() {
      oscillators.forEach((o) => o.stop());
      owned.forEach((n) => n.disconnect());
    },
  };
}
