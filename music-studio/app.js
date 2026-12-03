import { pattern, pick, directions, divisions } from "./arpeggio.js";
import { traceWave } from "./synthesis.js";
import { effects, slot, lengthOfTail } from "./effects.js";
import {
  setupWindows,
  showWindow,
  attachWindow,
  detachWindow,
  renameWindow,
} from "./windows.js";
import { rotary } from "./controls.js";
import {
  uid,
  clamp,
  waves,
  types,
  presets,
  colors,
  oscLimits,
  toneLimits,
  samplerDefaults,
  patch,
  bus,
  track,
  note,
  song,
  validate,
} from "./model.js";
import { graph, render } from "./audio.js";
import { readMidi, planMidi, MIDI_MAX_BYTES } from "./midi.js";
import { piano, pitch } from "./roll.js";
const $ = (id) => document.getElementById(id),
  make = (tag, txt) => {
    const e = document.createElement(tag);
    if (txt !== undefined) e.textContent = txt;
    return e;
  };
let project = song(true),
  assets = {},
  samples = new Map(),
  ti = 0,
  bi = 0,
  sel = null,
  ctx,
  engine,
  beat = 0,
  session = null,
  loop = false,
  click = false,
  request = 0,
  roll,
  db,
  saveTimer;
const back = [],
  forward = [],
  T = () => project.tracks[ti],
  selected = () => T().notes.find((n) => n.id === sel),
  say = (s) => ($("status").textContent = s);
const audio = () => (ctx ??= new AudioContext());
const held = new Map();
let octave = 4;
function output() {
  const c = audio();
  if (!engine) engine = graph(c, project, true);
  return engine;
}
const meterData = new Float32Array(512);
function drawMeters(g) {
  function peak(analyser) {
    analyser.getFloatTimeDomainData(meterData);
    let p = 0;
    for (let i = 0; i < analyser.fftSize; i++)
      p = Math.max(p, Math.abs(meterData[i]));
    return p;
  }
  $("level").value = peak(g.analyser);
  const mm = document.querySelector(".master-strip-meter");
  if (mm) mm.value = $("level").value;
  if (!$("mixerWin").hidden)
    for (const el of document.querySelectorAll(".bus-meter")) {
      const a = g.buses[+el.dataset.bus]?.meter;
      if (a) el.value = peak(a);
    }
}
let idleMeter = 0,
  meterUntil = 0;
function watchMeters(seconds = 1) {
  meterUntil = Math.max(
    meterUntil,
    ctx.currentTime + seconds + lengthOfTail(project),
  );
  if (session || idleMeter) return;
  const tick = () => {
    idleMeter = 0;
    if (!engine || session) return;
    drawMeters(engine);
    if (held.size || ctx.currentTime < meterUntil || $("level").value > 0.0001)
      idleMeter = setTimeout(tick, 55);
    else {
      engine.dispose();
      engine = null;
    }
  };
  tick();
}
const playSignature = (t) =>
  [
    t.type,
    t.asset,
    t.sampler.start,
    t.sampler.end,
    t.sampler.reverse,
    t.sampler.loop,
    t.patch.attack,
    t.patch.decay,
    t.patch.sustain,
    t.patch.release,
    t.patch.osc.map((o) => o.voices).join(","),
  ].join("/");
function syncAudio(full = false) {
  engine?.update(project);
  if (engine && !session) watchMeters(0.08);
  if (full) session?.refresh();
  else session?.updateTail();
  for (const [key, h] of held) {
    const t = project.tracks.find((t) => t.instrumentId === h.id);
    if (!t) {
      h.v?.release(0.01);
      held.delete(key);
      continue;
    }
    if (h.v && playSignature(t) !== h.signature) {
      h.v.release(0.012);
      h.v = output().play(
        t,
        h.n,
        ctx.currentTime,
        86400,
        samples,
        ctx.currentTime - h.start,
      );
      h.signature = playSignature(t);
    }
  }
  updateLive();
}
const livePatterns = new Map();
function clearLive(id) {
  const group = livePatterns.get(id);
  if (!group) return;
  clearInterval(group.timer);
  for (const v of group.voices.keys()) v.release(0.009);
  livePatterns.delete(id);
}
function updateLive() {
  const grouped = new Map();
  for (const h of held.values()) {
    if (h.start === undefined) continue;
    const t = project.tracks.find((t) => t.instrumentId === h.id);
    if (!t) continue;
    if (t.type === "Synth" && t.patch.arp.mode !== "Off") {
      if (h.v) {
        h.v.release(0.01);
        h.v = null;
      }
      if (!grouped.has(h.id)) grouped.set(h.id, []);
      grouped.get(h.id).push(h.n);
    } else if (!h.v) {
      h.v = output().play(t, h.n, ctx.currentTime, 86400, samples);
      h.signature = playSignature(t);
    }
  }
  for (const id of livePatterns.keys()) if (!grouped.has(id)) clearLive(id);
  for (const [id, notes] of grouped) {
    const t = project.tracks.find((t) => t.instrumentId === id);
    let g = livePatterns.get(id);
    if (g) {
      g.notes = notes;
      continue;
    }
    g = { notes, index: 0, next: ctx.currentTime + 0.006, voices: new Map() };
    livePatterns.set(id, g);
    const tick = () => {
      const track = project.tracks.find((t) => t.instrumentId === id);
      if (!track || !engine) {
        clearLive(id);
        return;
      }
      const arp = track.patch.arp,
        step = (arp.step * 60) / project.bpm,
        now = ctx.currentTime;
      for (const [v, end] of g.voices) if (end < now) g.voices.delete(v);
      if (g.next < now - 0.03) g.next = now + 0.004;
      while (g.next <= now + 0.032) {
        const value = pick(g.notes, arp, g.index++);
        if (value) {
          const dur = step * arp.gate;
          const voice = engine.play(
            track,
            { ...value.n, k: value.k },
            g.next,
            dur,
            samples,
          );
          if (voice) g.voices.set(voice, g.next + dur + track.patch.release);
        }
        g.next += step;
      }
    };
    tick();
    g.timer = setInterval(tick, 12);
  }
}
function silenceKeys() {
  for (const h of held.values()) h.v?.release(0.015);
  held.clear();
  for (const id of livePatterns.keys()) clearLive(id);
}
function stop(reset = true, hard = false) {
  request++;
  if (session) {
    clearInterval(session.timer);
    cancelAnimationFrame(session.frame);
    session.cancel();
    session = null;
  }
  silenceKeys();
  clearTimeout(idleMeter);
  idleMeter = 0;
  meterUntil = 0;
  if (hard) {
    engine?.dispose();
    engine = null;
  } else if (engine) {
    engine.releaseVoices();
    watchMeters(0.08);
  }
  if (reset) beat = 0;
  $("level").value = 0;
  for (const m of document.querySelectorAll(".bus-meter,.master-strip-meter"))
    m.value = 0;
  $("play").textContent = "▶";
  $("play").setAttribute("aria-label", "Play");
  clock();
}
function before() {
  back.push(JSON.stringify(project));
  if (back.length > 60) back.shift();
  forward.length = 0;
}
function after() {
  syncAudio(true);
  redraw();
  autosave();
}
function change(fn) {
  before();
  fn();
  after();
}
function history(src, dst) {
  if (!src.length) return;
  dst.push(JSON.stringify(project));
  const id = T().instrumentId;
  project = JSON.parse(src.pop());
  const index = project.tracks.findIndex((t) => t.instrumentId === id);
  ti = index >= 0 ? index : Math.min(ti, project.tracks.length - 1);
  bi = Math.min(bi, project.buses.length - 1);
  sel = null;
  after();
  roll.center();
}
function usedAssets() {
  return Object.fromEntries(
    project.tracks
      .filter((t) => t.asset)
      .map((t) => [t.asset, assets[t.asset]]),
  );
}
function bundle() {
  return { project, assets: usedAssets() };
}
function autosave() {
  clearTimeout(saveTimer);
  if (db)
    saveTimer = setTimeout(() => {
      try {
        const tx = db.transaction("sessions", "readwrite");
        tx.objectStore("sessions").put(bundle(), "latest");
        tx.onerror = () => say("Local save failed · use Save project");
      } catch {
        say("Use Save project for a backup");
      }
    }, 350);
}
function clock() {
  const six = Math.floor((beat + 1e-6) * 4);
  $("clock").textContent =
    String(1 + Math.floor(six / 16)).padStart(2, "0") +
    "." +
    (1 + (Math.floor(six / 4) % 4)) +
    "." +
    (1 + (six % 4));
  roll?.cursor(beat);
}
function metronome(c, time, down, out) {
  const o = c.createOscillator(),
    g = c.createGain();
  o.frequency.value = down ? 1500 : 980;
  g.gain.setValueAtTime(0.18, time);
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
  o.connect(g).connect(out);
  o.start(time);
  o.stop(time + 0.04);
  o.onended = () => {
    o.disconnect();
    g.disconnect();
  };
  return o;
}
async function play() {
  if (session) {
    stop(false);
    return;
  }
  const token = ++request,
    c = audio();
  await c.resume();
  if (token !== request) return;
  const g = output(),
    pending = new Map(),
    clicks = new Set();
  let sec = 60 / project.bpm,
    len = project.bars * 4;
  if (beat >= len) beat = 0;
  let origin = c.currentTime + 0.025 - beat * sec,
    sorted = [],
    lastClick = -1,
    tail = 0;
  const position = () => Math.max(0, (c.currentTime - origin) / sec);
  function cancel() {
    for (const entry of pending.values()) entry.v?.release(0.009);
    pending.clear();
    for (const o of clicks) o.stop();
    clicks.clear();
  }
  function refresh() {
    const pos = position(),
      newSec = 60 / project.bpm,
      newLen = project.bars * 4;
    if (sec !== newSec || len !== newLen) {
      const local = Math.min(pos % len, newLen);
      sec = newSec;
      len = newLen;
      origin = c.currentTime - local * sec;
      cancel();
      lastClick = Math.floor(local) - 1;
    }
    sorted = project.tracks
      .flatMap((t) =>
        pattern(t).map((n) => ({
          t,
          n,
          signature: [n.b, n.k, n.d, n.v, playSignature(t)].join("|"),
        })),
      )
      .sort((a, b) => a.n.b - b.n.b);
    const known = new Map(
      sorted.map((e) => [e.t.instrumentId + ":" + e.n.id, e.signature]),
    );
    for (const [key, e] of pending)
      if (known.get(e.id) !== e.signature) {
        e.v?.release(0.01);
        pending.delete(key);
      }
    tail = lengthOfTail(project);
    schedule(true);
  }
  function schedule(chase = false) {
    const pos = position(),
      until = (c.currentTime + 0.1 - origin) / sec;
    for (const [k, e] of pending)
      if (e.end + 0.05 < c.currentTime) pending.delete(k);
    for (
      let cycle = Math.floor(pos / len);
      cycle <= Math.floor(until / len);
      cycle++
    ) {
      if (!loop && cycle > 0) break;
      const lower = pos - cycle * len,
        upper = until - cycle * len;
      let lo = 0,
        hi = sorted.length;
      if (!chase) {
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (sorted[mid].n.b < lower - 0.035 / sec) lo = mid + 1;
          else hi = mid;
        }
      }
      for (let i = lo; i < sorted.length; i++) {
        const { t, n, signature } = sorted[i];
        if (n.b > upper) break;
        const when = origin + (cycle * len + n.b) * sec,
          elapsed = Math.max(0, c.currentTime - when),
          duration = n.d * sec - elapsed;
        if (
          duration <= 0 ||
          (elapsed > 0.035 &&
            (!chase || !["Synth", "Sampler"].includes(t.type)))
        )
          continue;
        const id = t.instrumentId + ":" + n.id,
          key = cycle + ":" + id;
        if (pending.has(key)) continue;
        const v = g.play(
          t,
          n,
          Math.max(when, c.currentTime),
          duration,
          samples,
          elapsed,
        );
        pending.set(key, {
          v,
          id,
          signature,
          end: when + n.d * sec + t.patch.release,
        });
      }
    }
    for (
      let i = Math.max(lastClick + 1, Math.ceil(pos - 0.02));
      i <= Math.floor(until);
      i++
    ) {
      if (!loop && i >= len) break;
      if (click) {
        const o = metronome(
          c,
          Math.max(c.currentTime, origin + i * sec),
          i % 4 === 0,
          g.master,
        );
        clicks.add(o);
        o.addEventListener("ended", () => clicks.delete(o), { once: true });
      }
      lastClick = i;
    }
  }
  let last = 0;
  function frame(now = performance.now()) {
    if (!session) return;
    if (
      now - last >=
      (document.documentElement.classList.contains("economy") ? 80 : 16)
    ) {
      last = now;
      const pos = position();
      if (!loop && pos >= len + tail / sec) {
        stop();
        return;
      }
      beat = loop ? pos % len : Math.min(len, pos);
      clock();
      drawMeters(g);
    }
    session.frame = requestAnimationFrame(frame);
  }
  session = {
    cancel,
    refresh,
    updateTail() {
      tail = lengthOfTail(project);
    },
    seek(value) {
      cancel();
      origin = c.currentTime - value * sec;
      lastClick = Math.ceil(value) - 1;
      refresh();
    },
  };
  $("play").textContent = "Ⅱ";
  $("play").setAttribute("aria-label", "Pause");
  refresh();
  session.timer = setInterval(schedule, 25);
  frame();
}
async function preview(n) {
  try {
    const c = audio(),
      t = T();
    await c.resume();
    output();
    watchMeters();
    output().play(
      t,
      n,
      c.currentTime + 0.005,
      Math.min(0.6, (n.d * 60) / project.bpm),
      samples,
    );
  } catch (e) {
    say(e.message);
  }
}
const keyboard = new Map(
  [
    "KeyZ",
    "KeyS",
    "KeyX",
    "KeyD",
    "KeyC",
    "KeyV",
    "KeyG",
    "KeyB",
    "KeyH",
    "KeyN",
    "KeyJ",
    "KeyM",
    "Comma",
    "KeyL",
    "Period",
    "Semicolon",
    "Slash",
  ].map((k, i) => [k, i]),
);
for (const [i, k] of [
  "KeyQ",
  "Digit2",
  "KeyW",
  "Digit3",
  "KeyE",
  "KeyR",
  "Digit5",
  "KeyT",
  "Digit6",
  "KeyY",
  "Digit7",
  "KeyU",
  "KeyI",
].entries())
  keyboard.set(k, 12 + i);
document.addEventListener("keydown", async (e) => {
  if (
    !keyboard.has(e.code) ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    e.isComposing ||
    $("dialog").open ||
    document.querySelector("main").inert ||
    e.target.closest(
      "input:not([type=range]),select,textarea,[contenteditable=true]",
    )
  )
    return;
  e.preventDefault();
  if (e.repeat || held.has(e.code)) return;
  const t = T(),
    n = note(0, (octave + 1) * 12 + keyboard.get(e.code), 1, 105),
    h = { id: t.instrumentId, n };
  held.set(e.code, h);
  try {
    const c = audio();
    await c.resume();
    if (held.get(e.code) !== h) return;
    h.start = c.currentTime;
    h.signature = playSignature(t);
    output();
    updateLive();
    watchMeters();
  } catch (err) {
    held.delete(e.code);
    say(err.message);
  }
});
document.addEventListener("keyup", (e) => {
  const h = held.get(e.code);
  if (h) {
    held.delete(e.code);
    h.v?.release();
    updateLive();
    watchMeters();
  }
});
window.addEventListener("blur", silenceKeys);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) silenceKeys();
});
function select(id) {
  sel = id;
  const n = selected();
  $("noteinfo").textContent = n
    ? pitch(n.k) + " · " + Number(n.d.toFixed(3)) + " beats"
    : "Draw a note";
  if (n) $("velocity").value = n.v;
  $("vout").textContent = $("velocity").value;
  $("delete").disabled = $("duplicate").disabled = !n;
}
function remove() {
  if (selected())
    change(() => {
      T().notes = T().notes.filter((n) => n.id !== sel);
      sel = null;
    });
}
function roomForNote() {
  if (project.tracks.reduce((total, t) => total + t.notes.length, 0) < 100000)
    return true;
  say("Session note limit reached");
  return false;
}
function duplicate() {
  const n = selected();
  if (!n) return;
  if (!roomForNote()) return;
  if (n.b + 2 * n.d > project.bars * 4 + 1e-7) {
    say("Add more bars to duplicate this note");
    return;
  }
  change(() => {
    const copy = { ...n, id: uid(), b: n.b + n.d };
    T().notes.push(copy);
    sel = copy.id;
  });
}
function btn(text, fn, title) {
  const b = make("button", text);
  b.onclick = fn;
  if (title) b.title = title;
  return b;
}
function dropdown(parent, label, opts, value, cb) {
  const l = make("label", label),
    s = make("select");
  s.setAttribute("aria-label", label);
  for (const [v, text] of opts) {
    const o = make("option", text);
    o.value = v;
    s.append(o);
  }
  s.value = value;
  s.onchange = () => cb(s.value);
  l.append(s);
  parent.append(l);
  return s;
}
function options(a) {
  return a.map((x) => [x, x]);
}
function field(parent, label, obj, key) {
  const l = make("label", label),
    i = make("input");
  i.value = obj[key];
  i.maxLength = 80;
  i.onchange = () => change(() => (obj[key] = i.value.trim() || obj[key]));
  l.append(i);
  parent.append(l);
}
function range(parent, label, obj, key, limits, style = "") {
  const l = make("label", label),
    i = make("input"),
    out = make("output");
  l.className = "control";
  i.type = "range";
  i.setAttribute("aria-label", label);
  [i.min, i.max, i.step] = limits;
  i.value = obj[key];
  out.value = obj[key];
  let editing = false;
  function apply() {
    if (!editing) {
      before();
      editing = true;
    }
    let value = Number(i.value);
    if (key === "start" && "end" in obj)
      value = Math.min(value, Number((obj.end - 0.1).toFixed(2)));
    if (key === "end" && "start" in obj)
      value = Math.max(value, Number((obj.start + 0.1).toFixed(2)));
    i.value = String(value);
    out.value = value;
    obj[key] = value;
    parent.querySelector(".env-screen")?.repaint?.();
    if (key === "color") parent.querySelector(".waveform")?.repaint?.();
    syncAudio(
      [
        "start",
        "end",
        "attack",
        "sustain",
        "release",
        "decay",
        "gate",
      ].includes(key),
    );
    if (key === "start" || key === "end")
      document.querySelectorAll(".sample-view").forEach((c) => c.repaint?.());
    $("undo").disabled = false;
    $("redo").disabled = true;
    autosave();
  }
  i.oninput = apply;
  i.onchange = () => {
    if (Number(i.value) !== obj[key]) apply();
    editing = false;
    if (pins.size) rack();
  };
  l.append(i, out);
  if (style === "knob") rotary(l, i, out);
  if (style === "fader") l.classList.add("fader");
  parent.append(l);
}
function waveform(parent, osc) {
  const canvas = make("canvas");
  canvas.className = "waveform";
  canvas.width = 480;
  canvas.height = 60;
  canvas.setAttribute("aria-label", osc.wave + " waveform");
  canvas.repaint = () => {
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.strokeStyle = getComputedStyle(document.documentElement)
      .getPropertyValue("--accent")
      .trim();
    c.lineWidth = 2;
    c.beginPath();
    c.lineWidth = 1;
    c.globalAlpha = 0.22;
    for (let i = 0; i < 480; i += 24) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i, 60);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(0, 30);
    c.lineTo(480, 30);
    c.stroke();
    c.globalAlpha = 1;
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < 480; i++) {
      const phase = (i / 156 + 0.15) % 1;
      const y = traceWave(osc.wave, phase, osc.color);
      if (!i) c.moveTo(i, 30 - 22 * y);
      else c.lineTo(i, 30 - 22 * y);
    }
    c.stroke();
  };
  canvas.repaint();
  parent.append(canvas);
}
function moduleBox(parent, name) {
  const e = make("div");
  e.className = "module";
  e.append(make("h3", name));
  parent.append(e);
  return e;
}
function moveTrack(id, index) {
  const from = project.tracks.findIndex((t) => t.instrumentId === id);
  if (from < 0 || from === index || index < 0 || index >= project.tracks.length)
    return;
  const selectedId = T().instrumentId;
  change(() => {
    const [t] = project.tracks.splice(from, 1);
    project.tracks.splice(index, 0, t);
    ti = project.tracks.findIndex((t) => t.instrumentId === selectedId);
  });
  say("Track moved to position " + (index + 1));
}
function removeTrack(id) {
  const t = project.tracks.find((t) => t.instrumentId === id);
  if (!t) return;
  const body = dialog("Remove track?");
  body.append(
    make(
      "p",
      "Remove " +
        t.name +
        " and all its notes?" +
        (project.tracks.length === 1
          ? " A new empty track will be created."
          : ""),
    ),
    btn("Cancel", () => $("dialog").close()),
    btn("Remove", () => {
      $("dialog").close();
      const index = project.tracks.findIndex((t) => t.instrumentId === id);
      if (index < 0) return;
      const selectedId = T().instrumentId;
      change(() => {
        project.tracks.splice(index, 1);
        if (!project.tracks.length) project.tracks.push(track());
        const next = project.tracks.findIndex(
          (t) => t.instrumentId === selectedId,
        );
        ti = next >= 0 ? next : Math.min(index, project.tracks.length - 1);
        if (next < 0) {
          bi = T().route;
          sel = null;
        }
      });
      if (selectedId === id) roll.center();
      say("Track removed · Undo restores it");
    }),
  );
}
// The dedicated grip uses pointer capture (mouse, pen and touch). Reorder only
// on release, so canceled drags never change the song or undo history.
function trackGrip(grip, row, panel, t) {
  let drag = null;
  const clearMarks = () => {
    for (const r of panel.children)
      r.classList.remove("drop-before", "drop-after");
  };
  function locate() {
    if (!drag) return;
    clearMarks();
    const rows = [...panel.children].filter((r) => r !== row);
    const before = rows.findIndex(
      (r) =>
        drag.y <
        r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2,
    );
    drag.index = before < 0 ? rows.length : before;
    if (drag.index === project.tracks.indexOf(t)) return;
    if (before >= 0) rows[before].classList.add("drop-before");
    else rows.at(-1)?.classList.add("drop-after");
  }
  function scrollFrame() {
    if (!drag) return;
    if (!row.isConnected) {
      drag = null;
      return;
    }
    const rect = panel.getBoundingClientRect();
    const delta =
      drag.y < rect.top + 24 ? -9 : drag.y > rect.bottom - 24 ? 9 : 0;
    if (delta) {
      panel.scrollTop += delta;
      locate();
    }
    drag.frame = requestAnimationFrame(scrollFrame);
  }
  grip.onpointerdown = (e) => {
    if (e.button !== 0 || drag || project.tracks.length < 2) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      y: e.clientY,
      index: project.tracks.indexOf(t),
      start: e.clientY,
      moved: false,
    };
    row.classList.add("track-dragging");
    drag.frame = requestAnimationFrame(scrollFrame);
  };
  grip.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    drag.y = e.clientY;
    drag.moved ||= Math.abs(drag.y - drag.start) >= 4;
    locate();
  };
  function finish(e) {
    if (drag?.id !== e.pointerId) return;
    const state = drag;
    const rect = panel.getBoundingClientRect();
    if (e.type === "pointerup") {
      drag.y = e.clientY;
      locate();
    }
    drag = null;
    cancelAnimationFrame(state.frame);
    clearMarks();
    row.classList.remove("track-dragging");
    if (
      e.type === "pointerup" &&
      state.moved &&
      e.clientX >= rect.left - 20 &&
      e.clientX <= rect.right + 20
    )
      moveTrack(t.instrumentId, state.index);
  }
  grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = finish;
  grip.onkeydown = (e) => {
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const index = project.tracks.indexOf(t) + (e.key === "ArrowUp" ? -1 : 1);
    moveTrack(t.instrumentId, index);
    [...panel.children]
      .find((r) => r.dataset.trackId === t.instrumentId)
      ?.querySelector(".track-grip")
      ?.focus();
  };
}
function showTracks() {
  const panel = $("tracks");
  const scroll = panel.scrollTop;
  panel.replaceChildren();
  project.tracks.forEach((t, i) => {
    const row = make("div");
    row.dataset.trackId = t.instrumentId;
    row.className = "track" + (i === ti ? " active" : "");
    row.style.setProperty("--tc", colors[i % colors.length]);
    const grip = btn(
      "⠿",
      null,
      "Drag up/down or use arrow keys to move " + t.name,
    );
    grip.className = "track-grip";
    grip.setAttribute("aria-label", "Move " + t.name);
    trackGrip(grip, row, panel, t);
    row.append(grip);
    const b = btn(t.name, () => {
      ti = i;
      bi = t.route;
      sel = null;
      for (const [index, row] of [...panel.children].entries())
        row.classList.toggle("active", index === ti);
      $("part").textContent = t.name;
      select(null);
      rack();
      roll.center();
    });
    b.ondblclick = () => rename(b, t);
    b.title = "Double-click to rename";
    b.className = "choose";
    b.append(
      make(
        "small",
        String(i + 1).padStart(2, "0") + " / " + t.type.toUpperCase(),
      ),
    );
    row.append(b);
    for (const [key, letter] of [
      ["mute", "M"],
      ["solo", "S"],
    ]) {
      const b = btn(
        letter,
        () => change(() => (t[key] = !t[key])),
        key + " " + t.name,
      );
      b.className = "toggle";
      b.setAttribute("aria-pressed", t[key]);
      row.append(b);
    }
    const del = btn("×", () => removeTrack(t.instrumentId), "Remove " + t.name);
    del.className = "track-remove";
    del.setAttribute("aria-label", "Remove " + t.name);
    row.append(del);
    panel.append(row);
  });
  panel.scrollTop = scroll;
}
const pins = new Map();
function closePin(id) {
  const entry = pins.get(id);
  if (entry) detachWindow(entry.win);
  pins.delete(id);
}
function pin(t) {
  if (pins.has(t.instrumentId)) {
    showWindow(pins.get(t.instrumentId).win.id);
    return;
  }
  const win = make("section"),
    body = make("div"),
    plate = $("faceplate").cloneNode(true);
  win.id = "pin-" + uid();
  win.className = "window rack floating pinned";
  plate.removeAttribute("id");
  body.className = "instrument-body";
  win.append(plate, body);
  $("desktop").append(win);
  pins.set(t.instrumentId, { win, body, plate });
  attachWindow(win, t.name, () => closePin(t.instrumentId));
  rack();
}
function instrument(root, t, pinned = false) {
  const top = make("div"),
    mods = make("div");
  root.replaceChildren(top, mods);
  top.className = "racktop";
  mods.className = "modules";
  if (!pinned)
    top.append(
      btn(
        "Pin instrument",
        () => pin(t),
        "Open a separate window for this track",
      ),
    );
  field(top, "Track", t, "name");
  dropdown(top, "Voice", options(types), t.type, (v) =>
    change(() => (t.type = v)),
  );
  dropdown(
    top,
    "Output",
    project.buses.map((b, i) => [i, b.name]),
    t.route,
    (v) =>
      change(() => {
        t.route = +v;
        bi = +v;
      }),
  );
  if (t.type === "Synth")
    dropdown(top, "Preset", options(presets), t.preset, (v) =>
      change(() => {
        t.preset = v;
        t.patch = patch(v);
      }),
    );
  top.append(btn("Remove track", () => removeTrack(t.instrumentId)));
  if (t.type === "Synth")
    t.patch.osc.forEach((o, i) => {
      const m = moduleBox(mods, "Oscillator " + (i + 1));
      m.classList.add("oscillator");
      waveform(m, o);
      const opts = make("div");
      opts.className = "osc-selects";
      m.append(opts);
      dropdown(
        opts,
        "Voices",
        [
          [1, "1"],
          [3, "3"],
          [5, "5"],
        ],
        o.voices,
        (v) => change(() => (o.voices = +v)),
      );
      dropdown(opts, "Wave", options(waves), o.wave, (v) =>
        change(() => (o.wave = v)),
      );
      for (const [key, label] of [
        ["level", "Level"],
        ["semi", "Semitone"],
        ["fine", "Detune (ct)"],
        ["spread", "Spread (ct)"],
        ["width", "Stereo"],
        ["color", "Colour"],
      ])
        range(m, label, o, key, oscLimits[key], "knob");
    });
  if (t.type === "Synth") {
    mods.classList.add("synth-modules");
    const panel = moduleBox(mods, "Arpeggiator"),
      arp = t.patch.arp;
    panel.classList.add("arp-panel");
    dropdown(panel, "Pattern", options(directions), arp.mode, (v) =>
      change(() => (arp.mode = v)),
    );
    dropdown(
      panel,
      "Rate",
      divisions.map(([label, value]) => [value, label]),
      arp.step,
      (v) => change(() => (arp.step = +v)),
    );
    dropdown(
      panel,
      "Octaves",
      [
        [1, "1"],
        [2, "2"],
        [3, "3"],
      ],
      arp.octaves,
      (v) => change(() => (arp.octaves = +v)),
    );
    range(panel, "Gate", arp, "gate", [0.1, 1, 0.01], "knob");
  }
  if (t.type === "Sampler") sampleControls(mods, t);
  if (t.type === "Sampler" || t.type === "Synth") {
    const m = moduleBox(mods, "Global ADSR");
    m.classList.add("envelope");
    if (t.type === "Synth") {
      const env = make("canvas");
      env.className = "env-screen";
      env.width = 320;
      env.height = 72;
      env.repaint = () => {
        const p = t.patch,
          c = env.getContext("2d");
        c.clearRect(0, 0, 320, 72);
        const total = p.attack + p.decay + p.release + 0.45;
        const x = 6 + (306 * p.attack) / total,
          y = 65 - 56 * p.sustain,
          z = x + (306 * p.decay) / total,
          w = z + (306 * 0.45) / total;
        c.strokeStyle = getComputedStyle(document.documentElement)
          .getPropertyValue("--accent")
          .trim();
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(6, 65);
        c.lineTo(x, 9);
        c.lineTo(z, y);
        c.lineTo(w, y);
        c.bezierCurveTo(w + (312 - w) * 0.17, 65, 300, 65, 312, 65);
        c.stroke();
      };
      m.append(env);
      env.repaint();
    }
    for (const k of ["attack", "decay", "sustain", "release"])
      range(
        m,
        k[0].toUpperCase() + k.slice(1),
        t.patch,
        k,
        toneLimits[k],
        "fader",
      );
    const f = moduleBox(mods, "Filter" + (t.type === "Synth" ? " / LFO" : ""));
    if (t.type === "Synth") {
      dropdown(
        f,
        "Filter mode",
        options(["LP12", "LP24", "HP12", "BP12"]),
        t.patch.filterMode,
        (v) => change(() => (t.patch.filterMode = v)),
      );
      for (const [key, label] of [
        ["drive", "Drive"],
        ["filterEnv", "Env (oct)"],
        ["filterDecay", "Env decay"],
        ["keyTrack", "Key track"],
      ])
        range(f, label, t.patch, key, toneLimits[key], "knob");
    }
    for (const k of t.type === "Synth"
      ? ["cutoff", "resonance", "lfoRate", "vibrato"]
      : ["cutoff", "resonance"])
      range(f, k, t.patch, k, toneLimits[k], "knob");
  }
  range(moduleBox(mods, "Track output"), "Volume", t, "volume", [0, 1, 0.01]);
}
function plateArt(plate, t) {
  if (plate.hidden) return;
  const holder = plate.querySelector(".plate-lines");
  const sig = t.preset + "|" + t.patch.osc.map((o) => o.wave + o.voices).join();
  if (holder._artSignature === sig && holder.firstChild) return;
  holder._artSignature = sig;
  const canvas = make("canvas");
  canvas.width = 640;
  canvas.height = 72;
  holder.replaceChildren(canvas);
  const c = canvas.getContext("2d");
  for (let j = 0; j < 9; j++) {
    c.beginPath();
    c.strokeStyle = j < 4 ? "#83cfc6" : "#b3f779";
    c.globalAlpha = 0.18 + 0.035 * j;
    for (let x = 0; x <= 640; x += 2) {
      const u = x / 640,
        phase = u * (2 + 0.1 * j) + j * 0.032;
      const y =
        36 +
        (16 * Math.sin(phase * Math.PI * 2) +
          7 * Math.sin(phase * Math.PI * 5.7)) *
          Math.sin(Math.PI * u) +
        (j - 4) * 2;
      if (x) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.stroke();
  }
}
function rack() {
  $("faceplate").hidden = T().type !== "Synth";
  plateArt($("faceplate"), T());
  instrument($("rackbody"), T());
  for (const [id, entry] of pins) {
    const t = project.tracks.find((track) => track.instrumentId === id);
    if (!t) {
      closePin(id);
      continue;
    }
    renameWindow(entry.win, t.name);
    entry.plate.hidden = t.type !== "Synth";
    plateArt(entry.plate, t);
    instrument(entry.body, t, true);
  }
  mixer();
}
let selectedSlot = null;
function rename(button, obj) {
  if (button.parentElement.querySelector(".rename-input")) return;
  const field = make("input");
  field.className = "rename-input";
  field.setAttribute("aria-label", "Rename track");
  field.value = obj.name;
  field.maxLength = 80;
  button.hidden = true;
  button.after(field);
  field.focus();
  field.select();
  let complete = false;
  function finish(commit) {
    if (complete) return;
    complete = true;
    const v = field.value.trim();
    field.remove();
    button.hidden = false;
    if (commit && v && v !== obj.name) change(() => (obj.name = v));
  }
  field.onblur = () => finish(true);
  field.onkeydown = (e) => {
    if (e.key === "Escape" || e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      finish(e.key === "Enter");
    }
  };
}
function mixer() {
  const root = $("mixbody"),
    bar = make("div"),
    bank = make("div"),
    side = make("div"),
    layout = make("div");
  root.replaceChildren(bar, layout);
  bar.className = "racktop";
  bank.className = "strip-bank";
  side.className = "insert-rack";
  layout.className = "console-layout";
  layout.append(bank, side);
  bar.append(
    btn("＋ Channel", () => {
      if (project.buses.length >= 16) return say("Maximum 16 channels");
      change(() => {
        bi = project.buses.length;
        project.buses.push(bus("Bus " + (bi + 1)));
      });
    }),
    btn("Effect controls", () => showWindow("effectsWin")),
  );
  function choose(index) {
    bi = index;
    selectedSlot = null;
    for (const strip of bank.children)
      strip.classList.toggle("chosen", +strip.dataset.index === bi);
    inserts();
  }
  for (let i = -1; i < project.buses.length; i++) {
    const master = i < 0,
      b = master ? project : project.buses[i],
      strip = make("div");
    strip.className = "channel-strip" + (i === bi ? " chosen" : "");
    strip.dataset.index = i;
    bank.append(strip);
    strip.style.setProperty(
      "--strip-color",
      master ? "var(--accent)" : colors[i % colors.length],
    );
    const name = btn(master ? "Master" : b.name, () => choose(i));
    name.className = "strip-name";
    if (!master) {
      name.title = "Double-click to rename";
      name.ondblclick = () => rename(name, b);
    }
    strip.append(
      make("small", master ? "OUT" : String(i + 1).padStart(2, "0")),
      name,
    );
    if (!master) {
      range(strip, "Pan", b, "pan", [-1, 1, 0.01], "knob");
      const buttons = make("div");
      buttons.className = "ms";
      for (const [k, l] of [
        ["mute", "M"],
        ["solo", "S"],
      ]) {
        const e = btn(l, () => change(() => (b[k] = !b[k])), k + " " + b.name);
        e.setAttribute("aria-pressed", b[k]);
        buttons.append(e);
      }
      strip.append(buttons);
    }
    const lane = make("div");
    lane.className = "level-lane";
    strip.append(lane);
    const meter = make("meter");
    meter.max = 1;
    meter.min = 0;
    meter.value = 0;
    meter.className = master ? "master-strip-meter" : "bus-meter";
    meter.dataset.bus = i;
    meter.setAttribute("aria-label", "Peak level");
    lane.append(meter);
    range(
      lane,
      "Level",
      b,
      master ? "master" : "gain",
      master ? [0, 1, 0.01] : [0, 1.5, 0.01],
      "fader",
    );
    strip.addEventListener("pointerdown", (e) => {
      if (!e.target.closest(".strip-name,.rename-input") && bi !== i) choose(i);
    });
  }
  function inserts() {
    const b = bi < 0 ? project : project.buses[bi],
      list = bi < 0 ? project.masterSlots : b.slots,
      title = bi < 0 ? "Master" : b.name;
    side.replaceChildren(make("h3", title + " · Inserts"));
    const fx = $("fxbody");
    fx.replaceChildren();
    const tools = make("div");
    tools.className = "racktop";
    fx.append(tools);
    dropdown(
      tools,
      "Channel",
      [[-1, "Master"], ...project.buses.map((b, i) => [i, b.name])],
      bi,
      (v) => choose(+v),
    );
    const add = () => {
      if (list.length >= 12) return say("Maximum 12 inserts per channel");
      const body = dialog("Add effect · " + title),
        menu = make("div");
      menu.className = "fx-menu";
      for (const type of Object.keys(effects).filter(
        (t) => t !== "Classic space",
      ))
        menu.append(
          btn(type, () => {
            const s = slot(type);
            $("dialog").close();
            change(() => {
              list.push(s);
              selectedSlot = s.id;
            });
          }),
        );
      body.append(menu);
    };
    side.append(btn("＋ Add effect", add));
    tools.append(btn("＋ Add effect", add));
    if (!list.length) {
      const msg = "No inserts";
      side.append(make("p", msg));
      fx.append(make("p", msg));
      return;
    }
    if (!list.some((s) => s.id === selectedSlot)) selectedSlot = list[0].id;
    for (const [idx, s] of list.entries()) {
      const row = make("div");
      row.className =
        "insert-slot" + (s.id === selectedSlot ? " selected" : "");
      const power = btn(
        s.on ? "●" : "○",
        () => change(() => (s.on = !s.on)),
        "Bypass " + s.type,
      );
      power.setAttribute("aria-pressed", s.on);
      const name = btn(String(idx + 1).padStart(2, "0") + "  " + s.type, () => {
        selectedSlot = s.id;
        inserts();
        showWindow("effectsWin");
      });
      row.append(power, name);
      side.append(row);
    }
    const i = list.findIndex((s) => s.id === selectedSlot),
      s = list[i],
      body = moduleBox(fx, s.type);
    dropdown(
      tools,
      "Insert",
      list.map((s, i) => [s.id, String(i + 1) + " · " + s.type]),
      s.id,
      (v) => {
        selectedSlot = v;
        inserts();
      },
    );
    for (const [key, r] of Object.entries(effects[s.type]))
      range(body, key, s.params, key, r);
    const controls = make("div");
    controls.className = "racktop";
    fx.append(controls);
    const enabled = btn(s.on ? "Enabled" : "Bypassed", () =>
      change(() => (s.on = !s.on)),
    );
    enabled.setAttribute("aria-pressed", s.on);
    controls.append(enabled);
    for (const [step, title] of [
      [-1, "Move up"],
      [1, "Move down"],
    ]) {
      const a = btn(title, () =>
        change(() => {
          [list[i], list[i + step]] = [list[i + step], list[i]];
        }),
      );
      a.disabled = i + step < 0 || i + step >= list.length;
      controls.append(a);
    }
    controls.append(
      btn("Remove effect", () => change(() => list.splice(i, 1))),
    );
  }
  inserts();
}
function sampleControls(parent, t) {
  const m = moduleBox(parent, "Sample editor");
  m.classList.add("sample-editor");
  const sm = t.sampler,
    buffer = samples.get(t.asset),
    canvas = make("canvas");
  canvas.width = 680;
  canvas.height = 82;
  canvas.className = "sample-view";
  canvas.setAttribute(
    "aria-label",
    "Sample waveform and selected playback region",
  );
  const peaks = buffer ? wavePeaks(buffer) : [];
  canvas.repaint = () => {
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, 680, 82);
    const accent = getComputedStyle(document.documentElement)
      .getPropertyValue("--accent")
      .trim();
    c.fillStyle = accent;
    c.globalAlpha = 0.13;
    c.fillRect(sm.start * 6.8, 0, (sm.end - sm.start) * 6.8, 82);
    c.globalAlpha = 0.85;
    c.beginPath();
    for (let x = 0; x < peaks.length; x++) {
      c.moveTo(x, 41 - peaks[x] * 39);
      c.lineTo(x, 41 + peaks[x] * 39 + 1);
    }
    c.strokeStyle = accent;
    c.stroke();
    c.fillRect(sm.start * 6.8, 0, 2, 82);
    c.fillRect(sm.end * 6.8 - 2, 0, 2, 82);
    c.globalAlpha = 1;
  };
  m.append(make("p", assets[t.asset]?.name || "No sample loaded"), canvas);
  canvas.repaint();
  const bar = make("div");
  bar.className = "row";
  m.append(bar);
  bar.append(
    btn("Load sample", () => {
      ti = project.tracks.indexOf(t);
      bi = t.route;
      sel = null;
      redraw();
      roll.center();
      $("audioFile").click();
    }),
    btn("Audition", async () => {
      if (!buffer) return;
      const c = audio();
      await c.resume();
      output();
      watchMeters(4);
      output().play(
        t,
        note(0, t.root, 1, 110),
        c.currentTime + 0.005,
        Math.min(4, (buffer.duration * (sm.end - sm.start)) / 100),
        samples,
      );
    }),
    btn("Reset sample edits", () =>
      change(() => {
        t.sampler = samplerDefaults();
      }),
    ),
  );
  for (const [key, label] of [
    ["reverse", "Reverse"],
    ["loop", "Loop region"],
    ["normalize", "Normalize"],
  ]) {
    const toggle = btn(label, () => change(() => (sm[key] = !sm[key])));
    toggle.setAttribute("aria-pressed", sm[key]);
    bar.append(toggle);
  }
  for (const [k, label, limits] of [
    ["start", "Start %", [0, 99.9, 0.1]],
    ["end", "End %", [0.1, 100, 0.1]],
    ["fine", "Tune (ct)", [-100, 100, 1]],
    ["level", "Sample gain", [0, 2, 0.01]],
  ])
    range(m, label, sm, k, limits);
  // The trim handles and numeric sliders share one edit transaction.
  canvas.title = "Drag either edge to trim the playback region";
  let handle = null;
  const percent = (e) => {
    const r = canvas.getBoundingClientRect();
    return clamp(
      Math.round(((e.clientX - r.left) * 1000) / r.width) / 10,
      0,
      100,
    );
  };
  const slide = (e) => {
    if (!handle || e.pointerId !== handle.id) return;
    handle.input.value = String(percent(e));
    handle.input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  canvas.onpointerdown = (e) => {
    if (!buffer || e.button !== 0 || handle) return;
    e.preventDefault();
    const x = percent(e),
      edge =
        Math.abs(x - sm.start) <= Math.abs(x - sm.end) ? "Start %" : "End %";
    handle = {
      id: e.pointerId,
      input: m.querySelector('input[aria-label="' + edge + '"]'),
    };
    canvas.setPointerCapture(e.pointerId);
    slide(e);
  };
  canvas.onpointermove = slide;
  canvas.onpointerup =
    canvas.onpointercancel =
    canvas.onlostpointercapture =
      (e) => {
        if (handle?.id !== e.pointerId) return;
        const input = handle.input;
        handle = null;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      };
  range(m, "Root MIDI", t, "root", [0, 127, 1]);
}
const waveCache = new WeakMap();
function wavePeaks(b) {
  if (waveCache.has(b)) return waveCache.get(b);
  const peaks = new Float32Array(680);
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const data = b.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const x = Math.floor((i * 680) / data.length);
      peaks[x] = Math.max(peaks[x], Math.abs(data[i]));
    }
  }
  waveCache.set(b, peaks);
  return peaks;
}
function redraw() {
  $("title").value = project.title;
  $("bpm").value = project.bpm;
  $("bars").value = project.bars;
  $("part").textContent = T().name;
  $("undo").disabled = !back.length;
  $("redo").disabled = !forward.length;
  select(sel);
  showTracks();
  rack();
  roll?.draw();
  clock();
}
function dialog(title) {
  $("dtitle").textContent = title;
  const body = $("dbody");
  body.replaceChildren();
  if (!$("dialog").open) $("dialog").showModal();
  return body;
}
$("close").onclick = () => $("dialog").close();
function download(blob, name) {
  const a = make("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const filename = () =>
  project.title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .trim()
    .slice(0, 80) || "Session";
function save() {
  download(
    new Blob([JSON.stringify(bundle())], { type: "application/json" }),
    filename() + ".shepwaves",
  );
  say("Project downloaded · samples included");
}
function from64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
}
function to64(buf) {
  const bytes = new Uint8Array(buf),
    parts = [];
  for (let i = 0; i < bytes.length; i += 24576)
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return parts.join("");
}
async function load(data) {
  validate(data.project, data.assets);
  const decoded = new Map();
  for (const [id, a] of Object.entries(data.assets)) {
    decoded.set(id, await audio().decodeAudioData(from64(a.data)));
  }
  stop(true, true);
  for (const id of pins.keys()) closePin(id);
  project = data.project;
  // Older saves predate persistent instrument identities.
  const seen = new Set();
  for (const t of project.tracks) {
    if (
      typeof t.instrumentId !== "string" ||
      !t.instrumentId ||
      seen.has(t.instrumentId)
    )
      t.instrumentId = uid();
    seen.add(t.instrumentId);
  }
  assets = data.assets;
  samples = decoded;
  ti = 0;
  bi = T().route;
  sel = null;
  back.length = forward.length = 0;
  after();
  roll.center();
}
function busy(label) {
  silenceKeys();
  document.querySelector("main").inert = true;
  document.querySelector("header").inert = true;
  $("dock").inert = true;
  document.querySelector(".transport").inert = true;
  say(label);
}
function available() {
  for (const q of ["main", "header", ".transport", "#dock"])
    document.querySelector(q).inert = false;
}
$("save").onclick = save;
$("open").onclick = () => $("projectFile").click();
$("projectFile").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  if (f.size > 128 * 1024 * 1024) return say("Project exceeds 128 MiB");
  busy("Opening project…");
  try {
    await load(JSON.parse(await f.text()));
    say("Opened " + project.title);
  } catch (err) {
    say("Open failed · " + err.message);
  } finally {
    available();
  }
};
let midiTarget = null;
$("midi").onclick = () => {
  midiTarget = T().instrumentId;
  $("midiFile").click();
};
$("midiFile").onchange = async (e) => {
  const f = e.target.files[0],
    id = midiTarget;
  e.target.value = "";
  midiTarget = null;
  if (!f) return;
  if (f.size > MIDI_MAX_BYTES) return say("MIDI exceeds 16 MiB");
  const target = project.tracks.find((t) => t.instrumentId === id);
  if (!target) return say("Target track no longer exists");
  busy("Reading MIDI…");
  let sources;
  try {
    sources = readMidi(await f.arrayBuffer()).filter((s) => s.notes.length);
    if (!sources.length) throw Error("No notes found");
  } catch (err) {
    say("MIDI import failed · " + err.message);
    return;
  } finally {
    available();
  }
  const body = dialog("Import MIDI");
  body.append(
    make("p", f.name + " → " + target.name),
    make(
      "p",
      "Notes keep their original beat positions, pitches and velocities. Session tempo and instrument stay unchanged.",
    ),
  );
  const source = dropdown(
    body,
    "MIDI source",
    [
      ["all", "All note tracks"],
      ...sources.map((s, i) => [
        String(i),
        (s.name || "Note track " + (i + 1)) + " (" + s.notes.length + ")",
      ]),
    ],
    "all",
    () => {},
  );
  if (sources.length === 1) source.parentElement.hidden = true;
  const mode = dropdown(
    body,
    "Import mode",
    [
      ["replace", "Replace existing notes"],
      ["append", "Add to existing notes"],
    ],
    "replace",
    () => {},
  );
  body.append(
    make("p", "The session extends automatically if needed (up to 128 bars)."),
    btn("Cancel", () => $("dialog").close()),
    btn("Import notes", () => {
      try {
        if (!project.tracks.includes(target))
          throw Error("Target track no longer exists");
        const chosen =
            source.value === "all" ? sources : [sources[+source.value]],
          append = mode.value === "append",
          plan = planMidi(project, target, chosen, append);
        const imported = plan.notes.map((n) => note(n.b, n.k, n.d, n.v));
        const oldBars = project.bars;
        $("dialog").close();
        change(() => {
          target.notes = (
            append ? target.notes.concat(imported) : imported
          ).sort((a, b) => a.b - b.b || a.k - b.k);
          project.bars = plan.bars;
          ti = project.tracks.indexOf(target);
          bi = target.route;
          sel = null;
        });
        showWindow("pianoWin", false);
        roll.center(true);
        const adjusted = chosen.reduce((sum, s) => sum + s.shortened, 0),
          unfinished = chosen.reduce((sum, s) => sum + s.unfinished, 0);
        say(
          "Imported " +
            imported.length +
            " MIDI notes" +
            (plan.bars > oldBars ? " · " + plan.bars + " bars" : "") +
            (adjusted ? " · " + adjusted + " very short notes extended" : "") +
            (unfinished ? " · " + unfinished + " unfinished notes closed" : ""),
        );
      } catch (err) {
        say("MIDI import failed · " + err.message);
      }
    }),
  );
  say("Choose MIDI import options");
};
$("sample").onclick = () => $("audioFile").click();
$("audioFile").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  if (f.size > 16 * 1024 * 1024) return say("Sample exceeds 16 MiB");
  busy("Decoding sample…");
  try {
    const buf = await f.arrayBuffer(),
      decoded = await audio().decodeAudioData(buf.slice(0)),
      id = uid();
    if (T().type !== "Sampler" && project.tracks.length >= 32)
      throw Error("Maximum 32 tracks");
    const data = to64(buf);
    if (
      Object.values(usedAssets()).reduce((s, a) => s + a.data.length, 0) +
        data.length >
      90 * 1024 * 1024
    )
      throw Error("Session sample budget exceeded");
    change(() => {
      if (T().type !== "Sampler") {
        project.tracks.push(track(f.name.slice(0, 80), "Sampler", 0));
        ti = project.tracks.length - 1;
        sel = null;
      }
      assets[id] = { name: f.name.slice(0, 120), data };
      samples.set(id, decoded);
      T().asset = id;
      bi = T().route;
      showWindow("instrumentWin", false);
    });
    roll.center();
    say("Sample ready · draw C4 for original pitch");
  } catch (err) {
    say("Sample import failed · " + err.message);
  } finally {
    available();
  }
};
$("new").onclick = () => {
  const b = dialog("New session");
  b.append(
    make("p", "Save your current project before starting a new session."),
  );
  for (const [name, demo] of [
    ["Empty session", false],
    ["Open demo", true],
  ])
    b.append(
      btn(name, async () => {
        await load({ project: song(demo), assets: {} });
        $("dialog").close();
        say("Session ready");
      }),
    );
};
$("add").onclick = () => {
  if (project.tracks.length >= 32) return say("Maximum 32 tracks");
  const b = dialog("Add instrument");
  const row = make("div");
  row.className = "row";
  b.append(row);
  for (const type of types)
    row.append(
      btn(type, () => {
        change(() => {
          project.tracks.push(
            track(type + " " + (project.tracks.length + 1), type),
          );
          ti = project.tracks.length - 1;
          bi = 0;
          sel = null;
          showWindow("instrumentWin", false);
        });
        roll.center();
        $("dialog").close();
      }),
    );
};
$("play").onclick = () =>
  play().catch((e) => {
    stop();
    say(e.message);
  });
$("stop").onclick = () => stop();
$("loop").onclick = () => {
  loop = !loop;
  $("loop").setAttribute("aria-pressed", loop);
  session?.seek(beat);
};
$("click").onclick = () => {
  click = !click;
  $("click").setAttribute("aria-pressed", click);
};
$("undo").onclick = () => history(back, forward);
$("redo").onclick = () => history(forward, back);
$("bpm").onchange = (e) =>
  change(
    () => (project.bpm = clamp(Math.round(+e.target.value) || 138, 40, 280)),
  );
$("title").onchange = (e) =>
  change(() => (project.title = e.target.value.trim() || "Untitled session"));
$("bars").onchange = (e) => {
  const bars = clamp(Math.round(+e.target.value) || 1, 1, 128);
  if (
    project.tracks.some((t) => t.notes.some((n) => n.b + n.d > bars * 4 + 1e-7))
  ) {
    $("bars").value = project.bars;
    return say("Move or delete notes beyond the new end first");
  }
  change(() => {
    project.bars = bars;
    beat = Math.min(beat, bars * 4);
  });
};
let velocityGesture = false;
function setVelocity(e) {
  $("vout").textContent = e.target.value;
  const n = selected();
  if (!n || n.v === +e.target.value) return;
  if (!velocityGesture) {
    before();
    velocityGesture = true;
  }
  n.v = +e.target.value;
  syncAudio(true);
  roll.draw();
  autosave();
  $("undo").disabled = false;
  $("redo").disabled = true;
}
$("velocity").oninput = setVelocity;
$("velocity").onchange = (e) => {
  setVelocity(e);
  velocityGesture = false;
};
$("delete").onclick = remove;
$("duplicate").onclick = duplicate;
roll = piano({
  roomForNote,
  project: () => project,
  track: T,
  selected: () => sel,
  beat: () => beat,
  before,
  after,
  select,
  preview,
  remove,
  seek: (b) => {
    session?.seek(b);
    beat = b;
    clock();
  },
});
const palettes = {
  "Neon moss": ["#0b0e0d", "#a1ff45"],
  Ultraviolet: ["#141020", "#d29aff"],
  "Deep ocean": ["#091a22", "#64dcf8"],
  Paper: ["#e7e9e0", "#305d39"],
};
function luminance(hex) {
  return [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function paint(bg, accent) {
  if (![bg, accent].every((v) => /^#[0-9a-f]{6}$/i.test(v))) return;
  const s = document.documentElement.style,
    light = luminance(bg) > 0.25;
  s.colorScheme = light ? "light" : "dark";
  for (const [k, v] of Object.entries({
    "--bg": bg,
    "--accent": accent,
    "--text": light ? "#152019" : "#eff3ed",
    "--muted": light ? "#425347" : "#a4afa6",
    "--onaccent": luminance(accent) > 0.22 ? "#101610" : "#ffffff",
  }))
    s.setProperty(k, v);
  roll.draw();
  rack();
  try {
    localStorage.setItem("pulseform.colors", JSON.stringify([bg, accent]));
  } catch {}
}
$("theme").onclick = () => {
  const b = dialog("Studio settings"),
    row = make("div"),
    picks = [];
  row.className = "row";
  b.append(row);
  const quality = make("label", "Visual effects & smoothing"),
    toggle = make("input");
  toggle.type = "checkbox";
  toggle.checked = !document.documentElement.classList.contains("economy");
  toggle.onchange = () => {
    document.documentElement.classList.toggle("economy", !toggle.checked);
    try {
      localStorage.setItem("shepwaves.economy", String(!toggle.checked));
    } catch {}
    roll.draw();
  };
  quality.prepend(toggle);
  b.prepend(quality);
  for (const [name, pair] of Object.entries(palettes))
    row.append(
      btn(name, () => {
        paint(...pair);
        picks.forEach((i, j) => (i.value = pair[j]));
      }),
    );
  for (const [label, key] of [
    ["Background", "--bg"],
    ["Accent", "--accent"],
  ]) {
    const l = make("label", label),
      i = make("input");
    i.type = "color";
    i.value = getComputedStyle(document.documentElement)
      .getPropertyValue(key)
      .trim();
    l.append(i);
    b.append(l);
    picks.push(i);
    i.oninput = () => paint(...picks.map((i) => i.value));
  }
};
$("arrange").onclick = () => {
  const body = dialog("Edit bars"),
    row = make("div");
  row.className = "row";
  body.append(row);
  const number = (label, value, min, max) => {
    const l = make("label", label),
      i = make("input");
    i.type = "number";
    i.min = min;
    i.max = max;
    i.value = value;
    l.append(i);
    row.append(l);
    return i;
  };
  const first = number("From bar", 1, 1, project.bars),
    last = number("Through", project.bars, 1, project.bars),
    trans = number("Semitones", 0, -24, 24);
  let all = false;
  dropdown(
    body,
    "Apply to",
    [
      ["track", "Selected track"],
      ["song", "All tracks"],
    ],
    "track",
    (v) => (all = v === "song"),
  );
  body.append(
    make(
      "p",
      "Duplicate inserts a copy after the range and shifts later notes on the chosen tracks. Transpose changes notes that start inside the range.",
    ),
  );
  const actions = make("div"),
    msg = make("p");
  actions.className = "row";
  body.append(actions, msg);
  for (const action of ["Duplicate bars", "Transpose"])
    actions.append(
      btn(action, () => {
        if (
          ![first, last, trans].every(
            (i) => i.value !== "" && i.checkValidity(),
          ) ||
          +first.value > +last.value
        ) {
          msg.textContent = "Check the bar range and semitones.";
          return;
        }
        const a = (+first.value - 1) * 4,
          z = +last.value * 4,
          len = z - a,
          delta = +trans.value,
          list = all ? project.tracks : [T()],
          chosen = (n) => n.b >= a && n.b < z;
        if (action === "Transpose") {
          if (
            list.some((t) =>
              t.notes.some(
                (n) => chosen(n) && (n.k + delta < 0 || n.k + delta > 127),
              ),
            )
          ) {
            msg.textContent = "Some pitches would exceed the MIDI range.";
            return;
          }
          change(() =>
            list.forEach((t) =>
              t.notes.forEach((n) => {
                if (chosen(n)) n.k += delta;
              }),
            ),
          );
        } else {
          const end = all
            ? project.bars * 4 + len
            : list.reduce(
                (v, t) =>
                  t.notes.reduce(
                    (mx, n) => Math.max(mx, n.b + n.d + (n.b >= a ? len : 0)),
                    v,
                  ),
                Math.max(project.bars * 4, z + len),
              );
          if (end > 512) {
            msg.textContent = "Result would exceed 128 bars.";
            return;
          }
          const count =
            project.tracks.reduce((v, t) => v + t.notes.length, 0) +
            list.reduce((v, t) => v + t.notes.filter(chosen).length, 0);
          if (count > 100000) {
            msg.textContent = "Session note limit reached.";
            return;
          }
          change(() => {
            for (const t of list) {
              const copies = t.notes
                .filter(chosen)
                .map((n) => ({ ...n, id: uid(), b: n.b + len }));
              t.notes.forEach((n) => {
                if (n.b >= z) n.b += len;
              });
              t.notes = t.notes.concat(copies);
            }
            project.bars = Math.max(project.bars, Math.ceil(end / 4));
          });
        }
        $("dialog").close();
        roll.center();
      }),
    );
};
$("help").onclick = () => {
  const b = dialog("Studio guide");
  for (const s of [
    "Click the grid to draw. Drag a note to move it or drag its right edge to resize. Select a note to change velocity. Hold the right mouse button and sweep across notes to erase. Undo restores the whole stroke.",
    "Play the selected track using Z S X D C V G B H N J M or the upper Q row. Release the key to release the note. Set the base octave in Tracks.",
    "Space plays or pauses. Click the bar ruler to set the start. Loop repeats the song. Click enables the metronome during playback. Edits are audible during playback.",
    "Ctrl+D duplicates a note. Ctrl+Z undoes. Ctrl+Y or Ctrl+Shift+Z redoes. Ctrl+S downloads the project and samples.",
    "GSDwave: Voices stacks oscillators, Spread detunes the stack in cents, Stereo sets its width, and Colour shapes its harmonics. Enable an arpeggiator pattern for tempo-synced chord playback.",
    "Reverb: Decay is in seconds, Predelay in milliseconds. Delay: Beats sets echo spacing, Feedback sets repetition. Stop releases the source while the effect tails decay.",
    "Import MIDI loads notes into the selected track. Choose all MIDI note tracks or one source, then replace or add notes. The project tempo is unchanged; MIDI controllers and instrument changes are not imported.",
    "Drag the grip at the left of a track to reorder it (or focus the grip and use Up/Down). Click × to remove a track. Undo restores changes.",
    "Import sample adds a sampler track, or replaces the selected sampler’s sound. C4 (MIDI 60) is its default root. Stretch the note to hear more of the sample.",
    "Choose Output in Instrument to route tracks to a shared Mixer channel. Turn an effect amount to zero to bypass it. Delay time follows the tempo.",
    "The latest session is saved in this browser when local storage is available. Download a project to keep a portable backup.",
  ])
    b.append(make("p", s));
};
function encode(buffer, format) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("./encode.js"),
      left = buffer.getChannelData(0).slice(),
      right = buffer.getChannelData(1).slice();
    worker.onmessage = ({ data }) => {
      worker.terminate();
      data.error ? reject(Error(data.error)) : resolve(data.result);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(Error(e.message));
    };
    worker.postMessage({ format, left, right, rate: buffer.sampleRate }, [
      left.buffer,
      right.buffer,
    ]);
  });
}
$("export").onclick = () => {
  const b = dialog("Export audio");
  b.append(
    make(
      "p",
      "Full song with mixer effects and release tails. Stereo · 44.1 kHz",
    ),
  );
  const row = make("div");
  row.className = "row";
  b.append(row);
  for (const [name, fmt] of [
    ["WAV · 16-bit", "wav"],
    ["MP3 · 192 kbps", "mp3"],
  ])
    row.append(
      btn(name, async () => {
        $("dialog").close();
        busy("Rendering stereo mix…");
        try {
          await new Promise((r) => setTimeout(r, 20));
          const buffer = await render(project, samples);
          say("Encoding " + fmt.toUpperCase() + "…");
          download(await encode(buffer, fmt), filename() + "." + fmt);
          say("Export complete · " + fmt.toUpperCase());
        } catch (e) {
          say("Export failed · " + e.message);
        } finally {
          available();
        }
      }),
    );
};
document.addEventListener("keydown", (e) => {
  if ($("dialog").open || document.querySelector("main").inert) return;
  const input = e.target.closest("input,select,textarea");
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    save();
    return;
  }
  if (
    e.code === "Space" &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.target.closest(
      'textarea,[contenteditable="true"],input:not([type]),input[type=text],input[type=search]',
    )
  ) {
    e.preventDefault();
    if (!e.repeat) $("play").click();
    return;
  }
  if (input) return;
  const command = e.ctrlKey || e.metaKey,
    key = e.key.toLowerCase();
  if (command && ["z", "y", "d"].includes(key)) {
    e.preventDefault();
    if (key === "d") duplicate();
    else if (key === "y" || e.shiftKey) history(forward, back);
    else history(back, forward);
  } else if (e.key === "Delete") remove();
});
// Mouse interaction releases a completed control; keyboard navigation keeps its focus.
document.addEventListener("click", (e) => {
  if (
    e.detail &&
    e.target.closest("button,input[type=range]") === document.activeElement
  )
    document.activeElement.blur();
});
const keyBar = make("div");
keyBar.className = "keybar";
$("tracksWin").querySelector(".asidefoot").prepend(keyBar);
dropdown(
  keyBar,
  "Keyboard octave",
  [1, 2, 3, 4, 5, 6].map((v) => [v, "C" + v]),
  octave,
  (v) => (octave = +v),
);
setupWindows();
try {
  document.documentElement.classList.toggle(
    "economy",
    localStorage.getItem("shepwaves.economy") === "true",
  );
} catch {}
redraw();
roll.center();
try {
  const v = JSON.parse(localStorage.getItem("pulseform.colors"));
  if (Array.isArray(v)) paint(...v);
} catch {}
async function restore() {
  busy("Opening session…");
  try {
    db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("pulseform-workstation", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("sessions");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const data = await new Promise((resolve, reject) => {
      const r = db
        .transaction("sessions")
        .objectStore("sessions")
        .get("latest");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    if (data) await load(data);
    say(data ? "Restored local session" : "Ready · demo session");
  } catch {
    say("Local session unavailable · use project files");
  } finally {
    available();
  }
}
restore();
