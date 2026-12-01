// Standard MIDI File reader. Notes are expressed in quarter-note beats, not seconds.
// No external dependencies; no MIDI messages are sent to external devices.
export const MIDI_MAX_BYTES = 16 * 1024 * 1024;
const MAX_EVENTS = 1000000, MAX_NOTES = 100000, MIN_DURATION = 1 / 32;
const fail = (message) => { throw new Error(message); };
export function readMidi(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength > MIDI_MAX_BYTES)
    fail("MIDI file exceeds 16 MiB or is invalid");
  const data = new Uint8Array(buffer), view = new DataView(buffer);
  let pos = 0, end = data.length, eventCount = 0, noteCount = 0;
  function need(n) { if (n > end - pos) fail("Truncated MIDI file"); }
  function byte() { need(1); return data[pos++]; }
  function u16() { need(2); const n = view.getUint16(pos); pos += 2; return n; }
  function u32() { need(4); const n = view.getUint32(pos); pos += 4; return n; }
  function tag() { need(4); return String.fromCharCode(byte(), byte(), byte(), byte()); }
  function skip(n) { need(n); pos += n; }
  function vlq() {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const b = byte(); n = n * 128 + (b & 127);
      if (!(b & 128)) return n;
    }
    fail("Invalid MIDI variable-length value");
  }
  function value() { const n = byte(); if (n > 127) fail("Invalid MIDI data byte"); return n; }
  if (tag() !== "MThd") fail("Not a Standard MIDI File");
  const header = u32();
  if (header < 6) fail("Invalid MIDI header");
  need(header);
  const format = u16(), count = u16(), division = u16();
  if (format > 1) fail("Only synchronous MIDI formats 0 and 1 are supported");
  if (!count || (format === 0 && count !== 1)) fail("Invalid MIDI track count");
  if (!division || division & 0x8000) fail("SMPTE timing is not supported; use PPQ MIDI");
  skip(header - 6);
  const tracks = [];
  while (tracks.length < count) {
    const kind = tag(), size = u32();
    need(size);
    if (kind !== "MTrk") { skip(size); continue; }
    const chunkEnd = pos + size;
    end = chunkEnd;
    let tick = 0, running = 0, name = "", ended = false, shortened = 0, unfinished = 0;
    const notes = [], active = new Map();
    function finish(start, stop) {
      if (++noteCount > MAX_NOTES) fail("MIDI contains more than 100,000 notes");
      const b = start.tick / division, raw = (stop - start.tick) / division;
      if (raw < MIN_DURATION) shortened++;
      notes.push({ b, k: start.k, d: Math.max(MIN_DURATION, raw), v: start.v });
    }
    while (pos < end) {
      if (++eventCount > MAX_EVENTS) fail("MIDI event limit exceeded");
      tick += vlq();
      if (!Number.isSafeInteger(tick)) fail("MIDI time exceeds safe range");
      need(1);
      let status = data[pos];
      if (status & 128) {
        pos++;
        running = status < 0xf0 ? status : 0;
      } else {
        if (!running) fail("Invalid MIDI running status");
        status = running;
      }
      if (status === 0xff) {
        const type = byte(), length = vlq();
        need(length);
        if (type === 0x03 && !name)
          name = new TextDecoder().decode(data.subarray(pos, pos + Math.min(length, 256))).replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 80);
        if (type === 0x2f) {
          if (length !== 0) fail("Invalid MIDI end-of-track event");
          ended = true;
          break;
        }
        skip(length);
      } else if (status === 0xf0 || status === 0xf7) {
        skip(vlq());
      } else if (status < 0xf0) {
        const command = status & 0xf0, channel = status & 15, k = value();
        const v = command === 0xc0 || command === 0xd0 ? 0 : value();
        if (command === 0x90 && v) {
          const key = channel * 128 + k;
          let queue = active.get(key);
          if (!queue) active.set(key, queue = { notes: [], head: 0 });
          queue.notes.push({ tick, k, v });
        } else if (command === 0x80 || command === 0x90) {
          const key = channel * 128 + k, queue = active.get(key);
          if (queue) {
            finish(queue.notes[queue.head++], tick);
            if (queue.head === queue.notes.length) active.delete(key);
          }
        }
      } else fail("Unsupported MIDI system event");
    }
    if (!ended) fail("Missing MIDI end-of-track event");
    for (const queue of active.values())
      for (let i = queue.head; i < queue.notes.length; i++) {
        unfinished++;
        finish(queue.notes[i], tick);
      }
    notes.sort((a, b) => a.b - b.b || a.k - b.k || a.d - b.d);
    tracks.push({ name, notes, shortened, unfinished });
    pos = chunkEnd;
    end = data.length;
  }
  return tracks;
}
// Check the complete operation before mutating the session or its undo history.
export function planMidi(project, target, sources, append) {
  const notes = sources.flatMap((s) => s.notes);
  if (!notes.length) fail("No MIDI notes in the selected source");
  const old = project.tracks.reduce((sum, t) => sum + t.notes.length, 0);
  if (old + notes.length - (append ? 0 : target.notes.length) > MAX_NOTES)
    fail("Session note limit exceeded (100,000)");
  let bars = project.bars;
  for (const n of notes) bars = Math.max(bars, Math.ceil((n.b + n.d - 1e-9) / 4));
  if (bars > 128) fail("MIDI exceeds the 128-bar session limit");
  return { notes, bars };
}
