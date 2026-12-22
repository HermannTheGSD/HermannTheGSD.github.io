import { eqEditor } from "./eq-editor.js";
import { kickDefaults, kickLimits, kickPresets, kickPCM } from "./kicker.js";
import { factorySamples } from "./factory-samples.js";
import { targets, newClip, cleanAutomation, validateAutomation, automationEngine, MAX_CLIPS } from "./automation.js";
import { playlist } from "./playlist.js";
import { timelineEvents, automationTail } from "./timeline.js";
import { pattern, pick, directions, divisions } from "./arpeggio.js";
import { traceWave } from "./synthesis.js";
import { effects, slot, lengthOfTail } from "./effects.js";
import {
  setupWindows,
  showWindow,
  attachWindow,
  detachWindow,
  renameWindow,
} from "./windows.js?v=20261222-layout";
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
  SAMPLE_ROOT,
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
  playlistView,
  db,
  saveTimer;
const back = [],
  forward = [],
  T = () => project.tracks[ti],
  selected = () => T().notes.find((n) => n.id === sel),
  say = (s) => ($("status").textContent = s);
const audio = () => (ctx ?? (ctx = new AudioContext()));
const held = new Map();
let octave = 4;
function output() {
  const c = audio();
  if (!engine) engine = graph(c, project, true);
  else if (!session) engine.update(project);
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
    ctx.currentTime + seconds + automationTail(project),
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
  if (!session) engine?.update(project);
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
  stopSamplePreview();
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
  cleanAutomation(project);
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
  const ids = new Set([...(project.sampleLibrary || []), ...project.tracks.map(t=>t.asset).filter(Boolean)]);
  return Object.fromEntries([...ids].map(id=>[id,assets[id]]));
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
  playlistView?.position(beat);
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
  if(session){stop(false);return;}
  const token=++request,c=audio();await c.resume();if(token!==request)return;
  const g=output(),pending=new Map(),clicks=new Set();
  let a=automationEngine(project),len=a.length,total=a.duration,tail=automationTail(project),sorted=[],lastClick=-1;
  if(beat>=len)beat=0;
  let origin=c.currentTime+.025-a.timeAt(beat);
  const timeAt=b=>{const cycle=Math.floor(b/len);return cycle*total+a.timeAt(b-cycle*len);};
  const position=(time=c.currentTime)=>{
    const s=Math.max(0,time-origin),cycle=Math.floor(s/total);
    if(!loop&&s>=total)return a.beatAt(s);
    return cycle*len+a.beatAt(s-cycle*total);
  };
  const local=b=>loop?b%len:Math.min(len,b);
  function cancel(){for(const e of pending.values())e.v?.release(.009);pending.clear();for(const o of clicks)o.stop();clicks.clear();}
  function refresh(){
    const oldPos=position(), oldLen=len, oldDuration=total, oldBeat=Math.min(loop?oldPos%oldLen:oldPos,len), oldLocalTime=a.timeAt(oldBeat);
    a=automationEngine(project);len=a.length;total=a.duration;tail=automationTail(project);
    // Preserve the playhead on tempo curve / length edits, without duplicating already sounding notes.
    const timingChanged=oldLen!==len||oldDuration!==total||Math.abs(a.timeAt(Math.min(oldBeat,len))-oldLocalTime)>1e-5;
    if(timingChanged){origin=c.currentTime-a.timeAt(Math.min(oldBeat,len));cancel();lastClick=Math.floor(oldBeat)-1;}
    sorted=timelineEvents(project,a).map(e=>({...e,signature:[e.n.b,e.n.k,e.n.d,e.n.v,playSignature(e.t)].join('|')}));
    const known=new Map(sorted.map(e=>[e.t.instrumentId+':'+e.n.id,e.signature]));
    for(const [key,e] of pending)if(known.get(e.id)!==e.signature){e.v?.release(.01);pending.delete(key);}
    schedule(true);
  }
  function schedule(chase=false){
    const pos=position(),until=position(c.currentTime+.1);
    g.update(a.at(local(pos)));
    for(const [k,e] of pending)if(e.end+.05<c.currentTime)pending.delete(k);
    for(let cycle=Math.floor(pos/len);cycle<=Math.floor(until/len);cycle++){
      if(!loop&&cycle>0)break;
      const lower=pos-cycle*len,upper=until-cycle*len;
      let lo=0,hi=sorted.length;
      if(!chase){const min=a.beatAt(Math.max(0,a.timeAt(lower)-.035));while(lo<hi){const m=(lo+hi)>>1;if(sorted[m].n.b<min)lo=m+1;else hi=m;}}
      for(let i=lo;i<sorted.length;i++){
        const e=sorted[i],n=e.n;if(n.b>upper)break;
        const when=origin+timeAt(cycle*len+n.b),elapsed=Math.max(0,c.currentTime-when),duration=timeAt(cycle*len+n.b+n.d)-timeAt(cycle*len+n.b)-elapsed;
        const t=a.at(n.b).tracks[e.i];
        if(duration<=0||(elapsed>.035&&(!chase||!['Synth','Sampler','GSDkicker'].includes(t.type))))continue;
        const id=e.t.instrumentId+':'+n.id,key=cycle+':'+id;if(pending.has(key))continue;
        const nn=a.noteAt(e.t,n,n.b),v=g.play(t,nn,Math.max(when,c.currentTime),duration,samples,elapsed);
        pending.set(key,{v,id,signature:e.signature,end:when+duration+elapsed+t.patch.release});
      }
    }
    for(let i=Math.max(lastClick+1,Math.ceil(pos-.02));i<=Math.floor(until);i++){
      if(!loop&&i>=len)break;
      if(click){const o=metronome(c,Math.max(c.currentTime,origin+timeAt(i)),i%4===0,g.master);clicks.add(o);o.addEventListener('ended',()=>clicks.delete(o),{once:true});}
      lastClick=i;
    }
  }
  let last=0;
  function frame(now=performance.now()){
    if(!session)return;
    if(now-last>=(document.documentElement.classList.contains('economy')?80:16)){
      last=now;const pos=position();if(!loop&&c.currentTime-origin>=total+tail){stop();return;}
      beat=local(pos);clock();drawMeters(g);
    }
    session.frame=requestAnimationFrame(frame);
  }
  session={cancel,refresh,updateTail(){a=automationEngine(project);tail=automationTail(project);},seek(value){cancel();origin=c.currentTime-a.timeAt(value);lastClick=Math.ceil(value)-1;refresh();}};
  $("play").textContent='Ⅱ';$("play").setAttribute('aria-label','Pause');refresh();session.timer=setInterval(schedule,25);frame();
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
      Math.min(t.type === "GSDkicker" ? 2 : 0.6, (n.d * 60) / project.bpm),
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
  $("velocity").classList.toggle("automated-control",!!n&&project.automation.some(c=>c.target===`track/${T().instrumentId}/note/${n.id}/velocity`));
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
let automationMenu;
function closeAutomationMenu() { automationMenu?.remove(); automationMenu = null; }
function bindAutomation(element, obj, key) {
  element.addEventListener("contextmenu", e => {
    const actual = typeof obj === "function" ? obj() : obj;
    if (!actual) return;
    const d = targets(project).find(actual,key);
    if (!d) return;
    e.preventDefault(); e.stopPropagation(); closeAutomationMenu();
    const menu = automationMenu = make("div");
    menu.className = "automation-menu";
    menu.setAttribute("role","menu");
    const existing = project.automation.find(c=>c.target===d.id);
    menu.append(make("small",d.name));
    const add = btn("Add automation to playlist", () => {
      closeAutomationMenu();
      if (!existing && project.automation.length >= MAX_CLIPS) return say("Automation clip limit reached");
      const c = existing || newClip(d,project.bars);
      if (!existing) change(()=>project.automation.push(c));
      showWindow("playlistWin"); playlistView.reveal(c.id);
      say(existing ? "Automation already exists · opened in Playlist" : "Automation added · click the clip to add points");
    });
    const reset = btn("Reset to default", () => {
      closeAutomationMenu();
      change(()=>{
        d.obj[d.key]=d.def;
        if(d.key==="preset") d.obj.patch=patch(d.def);
        if(d.key==="start" && "end" in d.obj) d.obj.start=Math.min(d.obj.start,d.obj.end-.1);
        if(d.key==="end" && "start" in d.obj) d.obj.end=Math.max(d.obj.end,d.obj.start+.1);
      });
      say(existing ? "Base value reset · automation remains active" : "Control reset to default");
    });
    menu.append(add,reset);
    document.body.append(menu);
    menu.style.left=Math.max(0,Math.min(e.clientX,innerWidth-menu.offsetWidth-5))+"px";
    menu.style.top=Math.max(0,Math.min(e.clientY,innerHeight-menu.offsetHeight-5))+"px";
  });
  // Do not generate the full registry per control. Only mark existing targets.
  if(project.automation?.length && typeof obj !== "function") {
    const d = automationRegistry?.find(obj,key);
    if(d && project.automation.some(c=>c.target===d.id)) element.classList.add("automated-control");
  }
}
let automationRegistry;
document.addEventListener("pointerdown",e=>{if(automationMenu&&!automationMenu.contains(e.target))closeAutomationMenu();},true);
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeAutomationMenu();});
window.addEventListener("resize",closeAutomationMenu);
window.addEventListener("blur",closeAutomationMenu);
function dropdown(parent, label, opts, value, cb, obj, key) {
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
  if(obj) bindAutomation(l,obj,key);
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
    if(parent.closest(".kicker-modules")) parent.closest(".kicker-modules").querySelector(".kick-view")?.repaint?.();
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
  bindAutomation(l,obj,key);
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
    else rows[rows.length-1]?.classList.add("drop-after");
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
    drag.moved = drag.moved || Math.abs(drag.y - drag.start) >= 4;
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
// Routes are stored as normalized enum automation values. Appending a bus
// must not reinterpret existing clips as different channel indices.
function appendBus(name) {
  const old=project.buses.length;
  for(const c of project.automation)if(/^track\/[^/]+\/route$/.test(c.target))
    for(const q of c.points)q.y=old===1?0:q.y*(old-1)/old;
  project.buses.push(bus(name));
  return old;
}
function routeToNewBus(t) {
  if(!project.tracks.includes(t)||project.buses.length>=16)return say("Maximum 16 channels");
  const target=`track/${t.instrumentId}/route`;
  const assign=()=>{
    if(!project.tracks.includes(t)||project.buses.length>=16)return;
    change(()=>{
      project.automation=project.automation.filter(c=>c.target!==target);
      ti=project.tracks.indexOf(t);sel=null;
      t.route=bi=appendBus(t.name);selectedSlot=null;
    });
    showWindow("mixerWin");
    const strip=$("mixbody").querySelector(`.channel-strip[data-index="${bi}"]`);
    strip?.scrollIntoView({block:"nearest",inline:"nearest"});
    say(t.name+" · routed to new mixer channel "+(bi+1));
  };
  if(project.automation.some(c=>c.target===target)){
    const body=dialog("Replace output automation?");
    body.append(make("p","This track has output routing automation. Creating a dedicated channel removes that routing clip only. Other automation and the previous channel remain unchanged."),btn("Cancel",()=>$("dialog").close()),btn("Create channel",()=>{$("dialog").close();assign();}));
  }else assign();
}
function trackInstrumentMenu(e, t, anchor) {
  // Mute/solo keep their own automation menus (which stop propagation).
  if (e.target.closest("input,textarea,select")) return;
  e.preventDefault();
  e.stopPropagation();
  closeAutomationMenu();
  const menu = automationMenu = make("div");
  menu.className = "automation-menu instrument-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Choose instrument");
  menu.append(make("small", "Choose instrument · " + t.name));
  for (const type of types) {
    const name = type === "Synth" ? "Synth · GSDwave" : type;
    const button = btn((type === t.type ? "✓  " : "     ") + name, () => {
      closeAutomationMenu();
      const i = project.tracks.indexOf(t);
      if (i < 0) return;
      const activate = () => { ti = i; bi = t.route; sel = null; };
      if (t.type !== type) change(() => { activate(); t.type = type; });
      else { activate(); redraw(); }
      roll.center();
      showWindow("instrumentWin", false);
      say(t.name + " · " + name + (type === "Sampler" && !t.asset ? " · import a sample" : ""));
    });
    button.setAttribute("role", "menuitemradio");
    button.setAttribute("aria-checked", String(type === t.type));
    menu.append(button);
  }
  menu.append(make("hr"),make("small","Mixer routing · "+project.buses[t.route].name));
  const route=btn("Route to new mixer channel",()=>{closeAutomationMenu();routeToNewBus(t);});
  route.setAttribute("role","menuitem");route.disabled=project.buses.length>=16;
  if(route.disabled)route.title="Maximum 16 channels";
  menu.append(route);
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const keyboard = e.type === "keydown" || (!e.clientX && !e.clientY);
  menu.style.left = Math.max(0, Math.min(keyboard ? r.left : e.clientX, innerWidth - menu.offsetWidth - 5)) + "px";
  menu.style.top = Math.max(0, Math.min(keyboard ? r.bottom : e.clientY, innerHeight - menu.offsetHeight - 5)) + "px";
  const items = [...menu.querySelectorAll("button:not(:disabled)")];
  items.find(b => b.getAttribute("aria-checked") === "true")?.focus({preventScroll:true});
  menu.addEventListener("keydown", event => {
    event.stopPropagation();
    const i = items.indexOf(document.activeElement);
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault(); closeAutomationMenu(); anchor.focus();
    } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (i + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    }
  });
}
function showTracks() {
  const panel = $("tracks");
  const scroll = panel.scrollTop;
  panel.replaceChildren();
  project.tracks.forEach((t, i) => {
    const row = make("div");
    row.dataset.trackId = t.instrumentId;
    sampleDropTarget(row,t.instrumentId);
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
      playlistView?.draw();
    });
    b.ondblclick = () => rename(b, t);
    b.title = "Right-click to choose instrument · double-click to rename";
    b.className = "choose";
    b.setAttribute("aria-haspopup", "menu");
    row.addEventListener("contextmenu", e => trackInstrumentMenu(e, t, b));
    b.addEventListener("keydown", e => {
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))
        trackInstrumentMenu(e, t, b);
    });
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
      bindAutomation(b,t,key);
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
    change(() => (t.type = v)), t, "type"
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
      }), t, "route"
  );
  if (t.type === "Synth")
    dropdown(top, "Preset", options(presets), t.preset, (v) =>
      change(() => {
        t.preset = v;
        t.patch = patch(v);
      }), t, "preset"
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
        (v) => change(() => (o.voices = +v)), o, "voices"
      );
      dropdown(opts, "Wave", options(waves), o.wave, (v) =>
        change(() => (o.wave = v)), o, "wave"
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
      change(() => (arp.mode = v)), arp, "mode"
    );
    dropdown(
      panel,
      "Rate",
      divisions.map(([label, value]) => [value, label]),
      arp.step,
      (v) => change(() => (arp.step = +v)), arp, "step"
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
      (v) => change(() => (arp.octaves = +v)), arp, "octaves"
    );
    range(panel, "Gate", arp, "gate", [0.1, 1, 0.01], "knob");
  }
  if (t.type === "GSDkicker") kickerControls(mods,t);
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
        (v) => change(() => (t.patch.filterMode = v)), t.patch, "filterMode"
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
  automationRegistry = project.automation?.length ? targets(project) : null;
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
        bi = appendBus("Bus " + (project.buses.length + 1));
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
        bindAutomation(e,b,k);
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
    // Display the mixer selection, without allowing the editor to change it.
    tools.append(make("strong", title + " · Effects"));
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
    if (!list.length) {
      const msg = "No inserts";
      side.append(make("p", msg));
      fx.append(make("p", "No inserts. Add effects from the selected mixer channel."));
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
      bindAutomation(power,s,"on");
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
    if(s.type==="EQ")eqEditor(body,s,{
      before, change, finish:after, bind:bindAutomation, say,
      sampleRate:()=>ctx?.sampleRate||44100,
      live:()=>{syncAudio();$("undo").disabled=false;$("redo").disabled=true;autosave();}
    });
    else for (const [key, r] of Object.entries(effects[s.type]))
      range(body, key, s.params, key, r);
    const controls = make("div");
    controls.className = "racktop";
    fx.append(controls);
    const enabled = btn(s.on ? "Enabled" : "Bypassed", () =>
      change(() => (s.on = !s.on)),
    );
    enabled.setAttribute("aria-pressed", s.on);
    bindAutomation(enabled,s,"on");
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
        t.root = SAMPLE_ROOT;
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
    bindAutomation(toggle,sm,key);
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
function kickerControls(parent,t) {
  parent.classList.add("kicker-modules");
  const k=t.kicker, hero=moduleBox(parent,"GSDkicker · Bass drum synthesizer");
  hero.classList.add("kick-hero");
  const canvas=make("canvas");canvas.width=960;canvas.height=148;canvas.className="kick-view";canvas.setAttribute("aria-label","Synthesized kick waveform");
  let pending=false;
  canvas.repaint=()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;if(!canvas.isConnected)return;
    const c=canvas.getContext("2d"),w=canvas.width,h=canvas.height,pcm=kickPCM(k,48,110,24000);
    c.fillStyle="#101719";c.fillRect(0,0,w,h);c.strokeStyle="#304043";c.beginPath();for(let x=0;x<w;x+=w/8){c.moveTo(x,0);c.lineTo(x,h);}c.moveTo(0,h/2);c.lineTo(w,h/2);c.stroke();
    c.strokeStyle="#b1ff77";c.beginPath();for(let x=0;x<w;x++){let min=0,max=0;for(let i=Math.floor(x*pcm.length/w);i<Math.ceil((x+1)*pcm.length/w);i++){min=Math.min(min,pcm[i]||0);max=Math.max(max,pcm[i]||0);}c.moveTo(x,h/2-max*k.level*h*.47);c.lineTo(x,h/2-min*k.level*h*.47);}c.stroke();
    c.fillStyle="#c5e8e1";c.font="12px monospace";c.fillText(`${Math.round(k.length*1000)} ms  /  ${k.frequency} Hz  /  C3  /  4× OS`,12,17);
  });};
  hero.append(canvas);canvas.repaint();
  const bar=make("div");bar.className="row";hero.append(bar);
  const preset=make("select");preset.setAttribute("aria-label","GSDkicker sound preset");preset.append(new Option("Choose a sound preset…",""));for(const name of Object.keys(kickPresets))preset.append(new Option(name,name));
  preset.onchange=()=>{if(Object.hasOwn(kickPresets,preset.value))change(()=>Object.assign(k,kickDefaults(),kickPresets[preset.value]));};
  bar.append(preset,btn("Audition kick",async()=>{try{const c=audio();await c.resume();const current=project.tracks.find(x=>x.instrumentId===t.instrumentId);if(current?.type!=="GSDkicker")return;output().play(current,note(0,48,1,110),c.currentTime+.005,current.kicker.length,samples);watchMeters(current.kicker.length);}catch(e){say(e.message);}}),btn("Reset GSDkicker",()=>change(()=>Object.assign(k,kickDefaults()))));
  hero.append(make("p","C3 = base tuning · note length limits the kick duration · shorter notes fade smoothly. Pitch and tone automation apply on each hit; Level follows playback."));
  for(const [name,fields] of [["Pitch / duration",[["length","Length (s)"],["frequency","Base pitch (Hz)"],["sweep","Pitch sweep (st)"],["pitchDecay","Pitch decay (s)"],["pitchCurve","Pitch curve"]]],["Body / impact",[["punch","Punch"],["punchDecay","Punch decay (s)"],["tail","Tail shape"],["harmonics","Harmonics"],["drive","Drive"]]],["Transient / dynamics",[["click","Click"],["clickDecay","Click decay (s)"],["clickTone","Click tone (Hz)"],["velocity","Velocity response"],["level","Level"]]]]){
    const m=moduleBox(parent,name);for(const [key,label] of fields)range(m,label,k,key,kickLimits[key],"knob");
  }
}
const sampleMime="application/x-shepwaves-sample";
const factoryMap=new Map(factorySamples.map(s=>[s.id,s]));
let samplePreview=null, previewToken=0;
function stopSamplePreview(){previewToken++;if(samplePreview){try{samplePreview.stop();}catch{}samplePreview=null;}}
function libraryItems(){
  const ids=new Set([...(project.sampleLibrary||[]),...project.tracks.map(t=>t.asset).filter(Boolean)]);
  return [...factorySamples].sort((a,b)=>a.category.localeCompare(b.category)||a.name.localeCompare(b.name,undefined,{numeric:true})).concat([...ids].filter(id=>!factoryMap.has(id)&&assets[id]).map(id=>({id,name:assets[id].name,category:"Project samples"})));
}
function libraryItem(id){return factoryMap.get(id)||libraryItems().find(s=>s.id===id);}
async function readLibrarySample(id){
  if(assets[id]&&samples.has(id))return {asset:assets[id],buffer:samples.get(id)};
  const entry=factoryMap.get(id);if(!entry)throw Error("Sample is no longer available");
  const response=await fetch(new URL(entry.path,document.baseURI));if(!response.ok)throw Error("Cannot load "+entry.name+" (HTTP "+response.status+")");
  const raw=await response.arrayBuffer();const buffer=await audio().decodeAudioData(raw.slice(0));return {asset:{name:entry.name,data:to64(raw)},buffer};
}
async function auditionSample(id){
  stopSamplePreview();const token=previewToken;
  try{const c=audio();await c.resume();const {buffer}=await readLibrarySample(id);if(token!==previewToken)return;
    const source=c.createBufferSource(),g=c.createGain();source.buffer=buffer;g.gain.value=.45;source.connect(g).connect(c.destination);samplePreview=source;source.onended=()=>{source.disconnect();g.disconnect();if(samplePreview===source)samplePreview=null;};source.start();say("Preview · "+libraryItem(id)?.name);
  }catch(e){if(token===previewToken)say("Sample preview failed · "+e.message);}
}
function drawSampleLibrary(){
  const list=$("sampleList"),q=$("sampleSearch").value.trim().toLowerCase();list.replaceChildren();let category;
  const entries=libraryItems().filter(s=>(s.name+" "+s.category).toLowerCase().includes(q));
  for(const item of entries){if(item.category!==category){category=item.category;const heading=make("h3",category);list.append(heading);}
    const row=make("div");row.className="library-sample";row.dataset.sampleId=item.id;row.draggable=true;row.title="Drag to a track or use Assign";
    row.ondragstart=e=>{e.dataTransfer.setData(sampleMime,item.id);e.dataTransfer.effectAllowed="copy";};
    const name=make("span",item.name);name.className="sample-name";
    row.append(name,btn("▶",()=>auditionSample(item.id),"Preview "+item.name),btn("Assign",()=>requestSampleAssignment(item.id,T().instrumentId),"Assign to selected track"));list.append(row);
  }
  if(!entries.length)list.append(make("p","No matching samples"));
  $("sampleCount").textContent=entries.length+" samples";
}
function sampleDropTarget(row,id){
  const accepts=e=>Array.from(e.dataTransfer?.types||[]).includes(sampleMime);
  row.addEventListener("dragover",e=>{if(!accepts(e))return;e.preventDefault();e.dataTransfer.dropEffect="copy";row.classList.add("sample-drop");});
  row.addEventListener("dragleave",e=>{if(!row.contains(e.relatedTarget))row.classList.remove("sample-drop");});
  row.addEventListener("drop",e=>{row.classList.remove("sample-drop");if(!accepts(e))return;e.preventDefault();e.stopPropagation();requestSampleAssignment(e.dataTransfer.getData(sampleMime),id);});
}
function requestSampleAssignment(id,trackId){
  const item=libraryItem(id),t=project.tracks.find(t=>t.instrumentId===trackId);if(!item||!t)return;
  if(t.type!=="Sampler"||(t.asset&&t.asset!==id)){
    const body=dialog("Replace track instrument?");body.append(make("p",`Replace ${t.name} (${t.type}) with ${item.name}? The track notes and mixer routing will be kept. Existing instrument settings and automation are retained.`),btn("Cancel",()=>$("dialog").close()),btn("Replace",()=>{$("dialog").close();assignLibrarySample(id,trackId);}));
  }else assignLibrarySample(id,trackId);
}
async function assignLibrarySample(id,trackId){
  const original=project;busy("Loading sample…");stopSamplePreview();
  try{const {asset,buffer}=await readLibrarySample(id);if(project!==original)throw Error("Session changed");const t=project.tracks.find(t=>t.instrumentId===trackId);if(!t)throw Error("Track no longer exists");
    const current=usedAssets();if(!current[id]&&Object.values(current).reduce((s,a)=>s+a.data.length,0)+asset.data.length>90*1024*1024)throw Error("Session sample budget exceeded");
    change(()=>{assets[id]=asset;samples.set(id,buffer);t.type="Sampler";t.asset=id;t.sampler=samplerDefaults();t.root=SAMPLE_ROOT;ti=project.tracks.indexOf(t);bi=t.route;sel=null;});
    showWindow("instrumentWin",false);roll.center();say("Assigned "+asset.name+" · C4 original pitch"+(project.automation.some(c=>c.target===`track/${trackId}/type`)?" · Voice automation may override Sampler":""));
  }catch(e){say("Sample assignment failed · "+e.message);}finally{available();}
}
$("sampleSearch").oninput=drawSampleLibrary;
$("libraryImport").onclick=()=>$("libraryFiles").click();
$("stopSamplePreview").onclick=stopSamplePreview;
$("browseSamples").onclick=()=>showWindow("samplesWin");
$("libraryFiles").onchange=async e=>{
  const files=[...e.target.files];e.target.value="";if(!files.length)return;busy("Importing samples…");let budget=Object.values(usedAssets()).reduce((s,a)=>s+a.data.length,0),added=[],failed=[];
  try{for(const f of files){try{if(project.sampleLibrary.length+added.length>=512)throw Error("Library limit reached");if(f.size>16*1024*1024)throw Error("File exceeds 16 MiB");const raw=await f.arrayBuffer(),data=to64(raw);if(budget+data.length>90*1024*1024)throw Error("Session sample budget exceeded");const decoded=await audio().decodeAudioData(raw.slice(0));const id=uid();assets[id]={name:f.name.slice(0,120),data};samples.set(id,decoded);added.push(id);budget+=data.length;}catch(err){failed.push(f.name+": "+err.message);}}
    if(added.length)change(()=>project.sampleLibrary.push(...added));say(`Imported ${added.length} sample(s)`+(failed.length?` · ${failed.length} failed: ${failed[0]}`:""));
  }finally{available();}
};

function redraw() {
  closeAutomationMenu();
  automationRegistry = project.automation?.length ? targets(project) : null;
  $("title").value = project.title;
  $("bpm").value = project.bpm;
  $("bpm").classList.toggle("automated-control",project.automation.some(c=>c.target==="tempo"));
  $("bars").value = project.bars;
  $("part").textContent = T().name;
  $("undo").disabled = !back.length;
  $("redo").disabled = !forward.length;
  select(sel);
  showTracks();
  rack();
  drawSampleLibrary();
  roll?.draw();
  playlistView?.draw();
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
  // Repair legacy track IDs before validating automation references.
  const legacyIds = new Set();
  for (const t of data.project.tracks) {
    if (typeof t.instrumentId !== "string" || !t.instrumentId || legacyIds.has(t.instrumentId)) {
      if (data.project.automation?.length) throw Error("Invalid instrument identity");
      t.instrumentId = uid();
    }
    legacyIds.add(t.instrumentId);
  }
  validateAutomation(data.project);
  const decoded = new Map();
  for (const [id, a] of Object.entries(data.assets)) {
    decoded.set(id, await audio().decodeAudioData(from64(a.data)));
  }
  stopSamplePreview();
  stop(true, true);
  for (const id of pins.keys()) closePin(id);
  project = data.project;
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
      if(project.sampleLibrary.length < 512) project.sampleLibrary.push(id);
      T().asset = id;
      // A newly loaded sample starts at original pitch; retain other edits.
      T().root = SAMPLE_ROOT;
      T().sampler.fine = samplerDefaults().fine;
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
  change(() => {
    project.tracks.push(track("Sampler " + (project.tracks.length + 1)));
    ti = project.tracks.length - 1;
    bi = 0;
    sel = null;
  });
  showWindow("instrumentWin", false);
  roll.center();
  say("Sampler track added · right-click the track to choose an instrument");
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
  playlistView?.draw();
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
    "Playlist: right-click a sound control, choose Add automation to playlist. Click the curve to add points, drag points, curve lines or hollow handles, right-click an interior point to remove it. Automation is stored with the project and rendered to audio. Reset to default changes the base value without removing automation. Before a clip its base value applies; after it, the last point holds. ADSR, sample region, reverse and instrument changes are evaluated at note onset; continuous controls follow the playhead.",
    "GSDwave: Voices stacks oscillators, Spread detunes the stack in cents, Stereo sets its width, and Colour shapes its harmonics. Enable an arpeggiator pattern for tempo-synced chord playback.",
    "Parametric EQ: add up to 12 bell points by right-clicking the graph, drag to change frequency and gain, and scroll up/down over a point to narrow/widen Q. Use the numerical fields for exact settings or right-click them to automate. Delete point removes its automation; Undo restores it. The graph shows the base settings, not the live automation values. Older EQs keep their three original filters.",
    "Reverb: Decay is in seconds, Predelay in milliseconds. Delay: Beats sets echo spacing, Feedback sets repetition. Stop releases the source while the effect tails decay.",
    "Import MIDI loads notes into the selected track. Choose all MIDI note tracks or one source, then replace or add notes. The project tempo is unchanged; MIDI controllers and instrument changes are not imported.",
    "Click a workspace button to show or hide its window. The green dot marks a visible window. Drag any edge or corner of Piano roll, Playlist or Mixer to resize. Window sizes, positions and visibility are saved locally; Reset layout restores defaults.",
    "Add (+) creates an empty Sampler track. Right-click a track name to choose Synth (GSDwave), Sampler, GSDkicker, Clap or Hi-hat. Choose Route to new mixer channel in the same menu to create a dedicated output named after the track. Changing instrument keeps notes, routing, samples and automation. A Voice automation clip can override the selected type during playback.",
    "Drag the grip at the left of a track to reorder it (or focus the grip and use Up/Down). Click × to remove a track. Undo restores changes.",
    "Import sample adds a sampler track, or replaces the selected sampler’s sound. The amber C4 row (middle C, MIDI 60) is the default root for all newly assigned samples; with default tuning it plays at original pitch. Other notes transpose it. Root MIDI and Tune remain editable. Existing project tuning and automation are preserved. Stretch the note to hear more of the sample.",
    "GSDkicker: choose a kick preset and tune its pitch, sweep, punch, tail, drive, click and velocity response. Length is capped by the Piano roll note. C3 is its base pitch. All 15 numerical controls support automation.",
    "Samples: open the library, preview sounds, import multiple files, drag sounds to Tracks or Playlist, or use Assign. Your imported samples and assigned default sounds are included in saved projects.",
    "Choose Output in Instrument to route tracks to a shared Mixer channel. Use the insert power button or Enabled/Bypassed to bypass an effect. Delay time follows the tempo.",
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
playlistView = playlist($("playlistWin"), {
  project:()=>project, selected:()=>T().instrumentId, beat:()=>beat, colors, before, after, change, say, move:moveTrack,
  seek:b=>{session?.seek(b);beat=b;clock();},
  sampleDrop:sampleDropTarget,
  select:(id,open)=>{
    const i=project.tracks.findIndex(t=>t.instrumentId===id);if(i<0)return;
    if(i!==ti){ti=i;bi=T().route;sel=null;$("part").textContent=T().name;select(null);showTracks();rack();roll.center();roll.draw();}
    for(const lane of document.querySelectorAll(".playlist-track"))lane.classList.toggle("chosen",lane.dataset.trackId===id);
    if(open)showWindow("pianoWin");
  }
});
bindAutomation($("bpm").parentElement,()=>project,"bpm");
bindAutomation($("velocity").parentElement,selected,"v");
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
