// Fourier coefficients define the generator and its front-panel display.
// No DC term. A tapered upper octave keeps the truncated series well behaved.
export const extraWaves = ["pulse", "spectral", "organ"];
const banks = new WeakMap();
function coefficient(wave, h, color) {
  let v = 0;
  switch (wave) {
    case "sine":
      v = h === 1 ? 1 : 0;
      break;
    case "sawtooth":
      v = (2 * (h % 2 ? 1 : -1)) / (Math.PI * h);
      break;
    case "square":
      v = h % 2 ? 4 / (Math.PI * h) : 0;
      break;
    case "triangle":
      v =
        h % 2 ? ((h % 4 === 1 ? 1 : -1) * 8) / (Math.PI * Math.PI * h * h) : 0;
      break;
    case "pulse":
      v = (2 * Math.sin(Math.PI * h * (0.08 + 0.39 * color))) / (Math.PI * h);
      break;
    case "organ":
      v =
        { 1: 1, 2: 0.66, 3: 0.28, 4: 0.43, 6: 0.16, 8: 0.22, 12: 0.08 }[h] || 0;
      break;
    case "spectral":
      v =
        ((0.5 + 1.6 * Math.exp(-((h - (3 + 15 * color)) ** 2) / 8)) *
          Math.sin(h * 1.7)) /
        Math.pow(h, 0.85);
      break;
  }
  return v * Math.pow(h, -0.95 * (1 - color));
}
export function traceWave(wave, phase, color) {
  let v = 0;
  for (let h = 1; h <= 32; h++)
    v += coefficient(wave, h, color) * Math.sin(2 * Math.PI * h * phase);
  return v;
}
function table(c, wave, harmonics, colour, phase) {
  let cache = banks.get(c);
  if (!cache) {
    cache = new Map();
    banks.set(c, cache);
  }
  const col = Math.round(colour * 32),
    key = [wave, harmonics, col, phase].join("/");
  if (cache.has(key)) return cache.get(key);
  const re = new Float32Array(harmonics + 1),
    im = new Float32Array(harmonics + 1);
  for (let h = 1; h <= harmonics; h++) {
    const x = h / (harmonics + 1),
      weight = x < 0.7 ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (x - 0.7)) / 0.3);
    const a = coefficient(wave, h, col / 32) * weight,
      angle = 2 * Math.PI * phase * h;
    re[h] = a * Math.sin(angle);
    im[h] = a * Math.cos(angle);
  }
  const result = c.createPeriodicWave(re, im);
  if (cache.size >= 240) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}
export function synthBank(c, t, n, start, elapsed, oscillator, nodes, output) {
  const own = (x) => (nodes.push(x), x),
    gain = (v) => {
      const x = own(c.createGain());
      x.gain.value = v;
      return x;
    };
  const sum = gain(1),
    pre = own(c.createWaveShaper()),
    lp1 = own(c.createBiquadFilter()),
    lp2 = own(c.createBiquadFilter());
  pre.oversample = "2x";
  sum.connect(pre);
  pre.connect(lp1);
  const lfo = oscillator("sine", t.patch.lfoRate),
    vibrato = gain(t.patch.vibrato);
  lfo.connect(vibrato);
  const base = 440 * 2 ** ((n.k - 69) / 12),
    envelope = own(c.createConstantSource());
  const layers = t.patch.osc.map((o, index) =>
    Array.from({ length: t.dynamicVoices?.[index] ? 5 : o.voices }, (_, j) => {
      const osc = oscillator("sine", base),
        pan = own(c.createStereoPanner()),
        vol = gain(0);
      osc.connect(vol).connect(pan).connect(sum);
      vibrato.connect(osc.detune);
      return {
        osc,
        pan,
        vol,
        j,
        signature: "",
      };
    }),
  );
  let first = true,
    drive,
    lastMode,
    envSig;
  const targets = new WeakMap();
  function set(param, v) {
    if (targets.get(param) === v) return;
    targets.set(param, v);
    if (first) param.value = v;
    else param.setTargetAtTime(v, c.currentTime, 0.009);
  }
  function update(track) {
    const p = track.patch,
      weight = Math.max(
        1,
        p.osc.reduce((s, o) => s + o.level, 0),
      );
    for (let i = 0; i < 4; i++) {
      const o = p.osc[i],
        voices = layers[i],
        freq = base * 2 ** (o.semi / 12);
      const count=Math.min(o.voices,voices.length);
      for (const v of voices) {
        if(v.j>=count){set(v.vol.gain,0);continue;}
        const x=count===1?0:2*v.j/(count-1)-1, phase=count===1?0:((i*13+v.j*23)%61)/61;
        const cent = o.fine + o.spread * Math.sign(x) * Math.abs(x) ** 1.35;
        const maxH = Math.max(
          1,
          Math.floor(
            (c.sampleRate * 0.47) /
              (freq * 2 ** ((cent + Math.abs(p.vibrato)) / 1200)),
          ),
        );
        const harmonics = Math.min(512, 2 ** Math.floor(Math.log2(maxH))),
          sig = [o.wave, harmonics, Math.round(o.color * 32),phase].join(":");
        if (sig !== v.signature) {
          v.osc.setPeriodicWave(table(c, o.wave, harmonics, o.color, phase));
          v.signature = sig;
        }
        set(v.osc.frequency, freq);
        set(v.osc.detune, cent);
        set(v.pan.pan, x * o.width);
        const fraction =
          (freq * 2 ** ((cent + Math.abs(p.vibrato)) / 1200)) /
          (c.sampleRate / 2);
        const guard = Math.max(0, Math.min(1, (1 - fraction) / 0.08));
        set(
          v.vol.gain,
          (guard * o.level) / (weight * Math.sqrt(count)),
        );
      }
    }
    set(lfo.frequency, p.lfoRate);
    set(vibrato.gain, p.vibrato);
    if (drive !== p.drive) {
      drive = p.drive;
      if (!drive) pre.curve = null;
      else {
        const k = 1 + drive * 4,
          a = new Float32Array(2049);
        for (let i = 0; i < a.length; i++)
          a[i] = Math.tanh(k * (i / 1024 - 1)) / Math.tanh(k);
        pre.curve = a;
      }
    }
    if (lastMode !== p.filterMode) {
      lp1.disconnect();
      lp2.disconnect();
      lp1.type =
        p.filterMode === "HP12"
          ? "highpass"
          : p.filterMode === "BP12"
            ? "bandpass"
            : "lowpass";
      lp2.type = "lowpass";
      if (p.filterMode === "LP24") lp1.connect(lp2).connect(output);
      else lp1.connect(output);
      lastMode = p.filterMode;
    }
    const fc = Math.max(
      25,
      Math.min(
        c.sampleRate * 0.46,
        p.cutoff * 2 ** (((n.k - 60) * p.keyTrack) / 12),
      ),
    );
    for (const f of [lp1, lp2]) {
      set(f.frequency, fc);
      set(f.Q, f === lp1 ? p.resonance : 0.707);
    }
    const sig = p.filterEnv + ":" + p.filterDecay;
    if (envSig !== sig) {
      const when = Math.max(start, c.currentTime),
        age = elapsed + when - start;
      const val =
        p.filterEnv *
        1200 *
        (0.4 + (0.6 * n.v) / 127) *
        Math.exp(-age / p.filterDecay);
      envelope.offset.cancelScheduledValues(when);
      envelope.offset.setValueAtTime(val, when);
      envelope.offset.setTargetAtTime(0, when, p.filterDecay);
      envSig = sig;
    }
    first = false;
  }
  envelope.connect(lp1.detune);
  envelope.connect(lp2.detune);
  envelope.start(start);
  update(t);
  return {
    update,
    finish() {
      envelope.stop();
    },
  };
}
