import { migrateEQ, eqBands } from "./eq.js";
import { kickDefaults, kickLimits } from "./kicker.js";
import { uid } from "./ids.js";
import { arpDefaults, divisions, directions } from "./arpeggio.js";
import { extraWaves } from "./synthesis.js";
import { effects, slot } from "./effects.js";
export const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
export { uid };
export const waves = ["sawtooth", "sine", "triangle", "square", ...extraWaves];
export const types = ["Synth", "Sampler", "GSDkicker", "Clap", "Hi-hat"];
export const presets = [
  "Prism pluck",
  "Wide saw",
  "Sub bass",
  "Glass pad",
  "Aurora stack",
  "Velocity pluck",
  "Hollow orbit",
];
export const colors = [
  "#adf780",
  "#77cfef",
  "#d798ff",
  "#ffa777",
  "#f1d97b",
  "#8fbbff",
];
export const oscLimits = {
  spread: [0, 50, 0.5],
  width: [0, 1, 0.01],
  color: [0, 1, 0.01],
  level: [0, 1, 0.01],
  semi: [-24, 24, 1],
  fine: [-100, 100, 1],
};
export const toneLimits = {
  drive: [0, 1, 0.01],
  filterEnv: [-3, 5, 0.05],
  filterDecay: [0.02, 3, 0.01],
  keyTrack: [0, 1, 0.01],
  attack: [0.002, 2, 0.001],
  decay: [0.01, 2, 0.01],
  sustain: [0, 1, 0.01],
  release: [0.02, 3, 0.01],
  cutoff: [80, 18000, 1],
  resonance: [0.1, 12, 0.1],
  lfoRate: [0.1, 16, 0.1],
  vibrato: [0, 100, 1],
};
export const fxLimits = {
  gain: [0, 1.5, 0.01],
  pan: [-1, 1, 0.01],
  low: [-18, 18, 0.5],
  mid: [-18, 18, 0.5],
  high: [-18, 18, 0.5],
  drive: [0, 1, 0.01],
  chorus: [0, 1, 0.01],
  delay: [0, 0.8, 0.01],
  feedback: [0, 0.75, 0.01],
  reverb: [0, 1, 0.01],
  compression: [0, 1, 0.01],
};
export function patch(name = presets[0]) {
  const p = {
    arp: arpDefaults(),
    filterMode: "LP12",
    filterEnv: 0,
    filterDecay: 0.24,
    keyTrack: 0,
    drive: 0,
    attack: 0.006,
    decay: 0.24,
    sustain: 0.27,
    release: 0.23,
    cutoff: 4600,
    resonance: 1,
    lfoRate: 5,
    vibrato: 0,
    osc: [
      ["sawtooth", 0.55, 0, -5],
      ["triangle", 0.36, 0, 5],
      ["sine", 0.15, 12, 0],
      ["square", 0, -12, 0],
    ].map(([wave, level, semi, fine]) => ({
      wave,
      level,
      semi,
      fine,
      voices: 1,
      spread: 15,
      width: 0.75,
      color: 1,
    })),
  };
  if (name === "Wide saw") {
    Object.assign(p, { cutoff: 7500, sustain: 0.7, release: 0.35 });
    p.osc[1].wave = "sawtooth";
    p.osc[2].level = 0.3;
    p.osc[3].level = 0.12;
  }
  if (name === "Sub bass") {
    Object.assign(p, { cutoff: 750, sustain: 0.65, release: 0.08 });
    p.osc[0].wave = "sine";
    p.osc[0].level = 0.95;
    p.osc[2].level = 0;
  }
  if (name === "Glass pad") {
    Object.assign(p, {
      attack: 0.48,
      decay: 0.9,
      sustain: 0.78,
      release: 1.65,
      vibrato: 8,
    });
    p.osc[0].wave = "triangle";
    p.osc[2].semi = 19;
  }
  if (name === "Aurora stack" || name === "Wide saw") {
    p.osc[0].voices = 5;
    p.osc[1].voices = 3;
    Object.assign(p, {
      filterMode: "LP24",
      filterEnv: 1.6,
      drive: 0.13,
      sustain: 0.72,
      cutoff: 3700,
    });
  }
  if (name === "Velocity pluck") {
    p.osc[0].wave = "pulse";
    p.osc[0].voices = 3;
    Object.assign(p, {
      cutoff: 760,
      filterEnv: 3.3,
      filterDecay: 0.13,
      filterMode: "LP24",
      keyTrack: 0.55,
      release: 0.36,
    });
    p.osc[1].wave = "spectral";
  }
  if (name === "Hollow orbit") {
    p.osc[0].wave = "organ";
    p.osc[1].wave = "spectral";
    p.osc[1].voices = 3;
    Object.assign(p, { cutoff: 3500, attack: 0.12, release: 0.95, vibrato: 4 });
    Object.assign(p.arp, { mode: "Up-down", octaves: 2, step: 0.5 });
  }
  return p;
}
export function bus(name) {
  return {
    name,
    gain: 0.8,
    pan: 0,
    mute: false,
    solo: false,
    slots: [],
  };
}
// Scientific pitch notation: middle C is MIDI 60 (C4).
export const SAMPLE_ROOT = 60;
export const samplerDefaults = () => ({
  start: 0,
  end: 100,
  reverse: false,
  loop: false,
  normalize: false,
  fine: 0,
  level: 1,
});
export function track(name = "New sampler", type = "Sampler", route = 0) {
  return {
    instrumentId: uid(),
    name,
    type,
    route,
    mute: false,
    solo: false,
    volume: 0.75,
    root: SAMPLE_ROOT,
    asset: null,
    sampler: samplerDefaults(),
    kicker: kickDefaults(),
    preset: presets[0],
    patch: patch(),
    notes: [],
  };
}
export const note = (b, k, d = 0.5, v = 100) => ({ id: uid(), b, k, d, v });
export function song(demo = false) {
  const p = {
    version: 3,
    sampleLibrary: [],
    automation: [],
    masterSlots: [],
    title: demo ? "Midnight circuit" : "Untitled session",
    bpm: 138,
    bars: 8,
    master: 0.8,
    buses: [bus("Melody"), bus("Bass"), bus("Drums"), bus("Aux")],
    tracks: [demo ? track("Prism lead", "Synth") : track()],
  };
  if (!demo) return p;
  p.tracks.push(
    track("Sub current", "Synth", 1),
    track("Pulse kick", "GSDkicker", 2),
    track("Silver hats", "Hi-hat", 2),
    track("Backbeat", "Clap", 2),
  );
  p.tracks[1].preset = "Sub bass";
  p.tracks[1].patch = patch("Sub bass");
  p.buses[0].slots.push(
    slot("Delay", { mix: 0.23 }),
    slot("Reverb", { mix: 0.18 }),
  );
  p.tracks[3].volume = 0.43;
  for (let i = 0; i < 8; i++) {
    const root = [57, 53, 60, 55][i % 4];
    [0, 7, 12, 7, 3, 7, 12, 10].forEach((n, j) =>
      p.tracks[0].notes.push(
        note(i * 4 + j * 0.5, root + n, 0.36, j % 2 ? 80 : 104),
      ),
    );
    for (let j = 0; j < 4; j++) {
      p.tracks[1].notes.push(note(i * 4 + j + 0.5, root - 12, 0.42, 98));
      p.tracks[2].notes.push(note(i * 4 + j, 48, 0.45, 114));
      p.tracks[3].notes.push(note(i * 4 + j + 0.5, 70, 0.18, 75));
      if (j % 2) p.tracks[4].notes.push(note(i * 4 + j, 60, 0.25, 94));
    }
  }
  return p;
}
export function validate(p, assets) {
  function check(ok) {
    if (!ok) throw Error("Unsupported or damaged project");
  }
  const num = (v, a, b) => Number.isFinite(v) && v >= a - 1e-7 && v <= b + 1e-7;
  const integer = (v, a, b) => Number.isInteger(v) && num(v, a, b);
  const str = (v) => typeof v === "string" && v.length <= 160;
  const limits = (o, s) =>
    Object.entries(s).every(([k, [a, b]]) => num(o[k], a, b));
  if (p?.version === 1 && Array.isArray(p.buses) && Array.isArray(p.tracks)) {
    p.buses = p.buses.map((b) => {
      check(limits(b, fxLimits));
      const result = { ...bus(b.name), gain: b.gain, pan: b.pan };
      if (b.low || b.mid || b.high)
        result.slots.push(slot("EQ", { low: b.low, mid: b.mid, high: b.high }));
      if (b.drive) result.slots.push(slot("Distortion", { drive: b.drive }));
      if (b.compression)
        result.slots.push(slot("Compressor", { amount: b.compression }));
      if (b.chorus || b.delay || b.reverb)
        result.slots.push(
          slot("Classic space", {
            chorus: b.chorus,
            delay: b.delay,
            reverb: b.reverb,
            feedback: b.feedback,
          }),
        );
      return result;
    });
    for (const t of p.tracks) t.sampler = samplerDefaults();
    p.masterSlots = [];
    p.version = 2;
  }
  if (p?.version === 2 && Array.isArray(p.tracks)) {
    for (const t of p.tracks) {
      Object.assign(t.patch, {
        arp: arpDefaults(),
        filterMode: "LP12",
        filterEnv: 0,
        filterDecay: 0.24,
        keyTrack: 0,
        drive: 0,
      });
      for (const o of t.patch.osc)
        Object.assign(o, { voices: 1, spread: 15, width: 0.75, color: 1 });
    }
    for (const b of [...p.buses, { slots: p.masterSlots }])
      for (const s of b.slots)
        if (s.type === "Delay") s.params.beats = 0.75;
        else if (s.type === "Reverb")
          Object.assign(s.params, {
            decay: 2.1,
            damping: 0.55,
            size: 0.55,
            predelay: 15,
          });
    p.version = 3;
  }
  check(
    p?.version === 3 &&
      str(p.title) &&
      integer(p.bpm, 40, 280) &&
      integer(p.bars, 1, 128) &&
      num(p.master, 0, 1) &&
      Array.isArray(p.buses) &&
      p.buses.length >= 1 &&
      p.buses.length <= 16 &&
      Array.isArray(p.tracks) &&
      p.tracks.length >= 1 &&
      p.tracks.length <= 32,
  );
  check(assets && typeof assets === "object" && !Array.isArray(assets));
  for (const b of [...p.buses, { ...bus("Master"), slots: p.masterSlots }]) {
    check(
      str(b.name) &&
        num(b.gain, 0, 1.5) &&
        num(b.pan, -1, 1) &&
        typeof b.solo === "boolean" &&
        typeof b.mute === "boolean" &&
        Array.isArray(b.slots) &&
        b.slots.length <= 12,
    );
    const ids = new Set();
    for (const s of b.slots) {
      if(s.type==="EQ") {
        s.params=migrateEQ(s.params);
        check(s.params && eqBands.every(b=>[0,1].includes(s.params[b.active])));
      }
      check(
        str(s.id) &&
          !ids.has(s.id) &&
          Object.hasOwn(effects, s.type) &&
          typeof s.on === "boolean" &&
          limits(s.params, effects[s.type]),
      );
      ids.add(s.id);
    }
  }
  if (p.sampleLibrary === undefined) p.sampleLibrary = [];
  check(Array.isArray(p.sampleLibrary) && p.sampleLibrary.length <= 512 && new Set(p.sampleLibrary).size === p.sampleLibrary.length && p.sampleLibrary.every(id => str(id) && Object.hasOwn(assets,id)));
  let count = 0;
  for (const t of p.tracks) {
    if (t.type === "Kick") t.type = "GSDkicker";
    if (t.kicker === undefined) t.kicker = kickDefaults();
    check(t.kicker && limits(t.kicker,kickLimits));
    check(
      str(t.name) &&
        types.includes(t.type) &&
        integer(t.route, 0, p.buses.length - 1) &&
        typeof t.mute === "boolean" &&
        typeof t.solo === "boolean" &&
        num(t.volume, 0, 1) &&
        integer(t.root, 0, 127) &&
        presets.includes(t.preset) &&
        limits(t.patch, toneLimits) &&
        Array.isArray(t.patch.osc) &&
        t.patch.osc.length === 4 &&
        Array.isArray(t.notes),
    );
    const arp = t.patch.arp;
    check(
      ["LP12", "LP24", "HP12", "BP12"].includes(t.patch.filterMode) &&
        arp &&
        directions.includes(arp.mode) &&
        divisions.some((x) => x[1] === arp.step) &&
        integer(arp.octaves, 1, 3) &&
        num(arp.gate, 0.1, 1),
    );
    const sm = t.sampler;
    check(
      sm &&
        num(sm.start, 0, 99.9) &&
        num(sm.end, sm.start + 0.1, 100) &&
        num(sm.fine, -100, 100) &&
        num(sm.level, 0, 2) &&
        ["reverse", "loop", "normalize"].every(
          (k) => typeof sm[k] === "boolean",
        ),
    );
    check(t.asset === null || (str(t.asset) && Object.hasOwn(assets, t.asset)));
    for (const o of t.patch.osc)
      check(
        [1, 3, 5].includes(o.voices) &&
          waves.includes(o.wave) &&
          limits(o, oscLimits),
      );
    const ids = new Set();
    count += t.notes.length;
    check(count <= 100000);
    for (const n of t.notes) {
      check(
        str(n.id) &&
          !ids.has(n.id) &&
          integer(n.k, 0, 127) &&
          num(n.b, 0, p.bars * 4) &&
          num(n.d, 1 / 32, p.bars * 4 - n.b) &&
          integer(n.v, 1, 127),
      );
      ids.add(n.id);
    }
  }
  for (const a of Object.values(assets))
    check(
      str(a.name) &&
        typeof a.data === "string" &&
        a.data.length <= 24 * 1024 * 1024,
    );
  return p;
}
