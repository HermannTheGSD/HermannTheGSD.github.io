export const directions = ["Off", "Up", "Down", "Up-down", "Played"];
export const divisions = [
  ["1/4", 1],
  ["1/8", 0.5],
  ["1/16", 0.25],
  ["1/32", 0.125],
  ["1/8T", 1 / 3],
  ["1/16T", 1 / 6],
];
export const arpDefaults = () => ({
  mode: "Off",
  step: 0.25,
  octaves: 1,
  gate: 0.72,
});
export function pick(notes, arp, index) {
  const ordered =
    arp.mode === "Played" ? notes : [...notes].sort((a, b) => a.k - b.k);
  const pool = [],
    seen = new Set();
  for (let octave = 0; octave < arp.octaves; octave++)
    for (const n of ordered) {
      const k = n.k + 12 * octave;
      if (k > 127 || seen.has(k)) continue;
      seen.add(k);
      pool.push({ n, k });
    }
  if (!pool.length) return;
  if (arp.mode !== "Played") pool.sort((a, b) => a.k - b.k);
  let i = index % pool.length;
  if (arp.mode === "Down") i = pool.length - 1 - i;
  if (arp.mode === "Up-down" && pool.length > 1) {
    const period = 2 * (pool.length - 1),
      j = index % period;
    i = j < pool.length ? j : period - j;
  }
  return pool[i];
}
// Start a phrase at its first onset; preserve step phase until the chord is released.
export function pattern(t) {
  const arp = t.patch.arp;
  if (t.type !== "Synth" || arp.mode === "Off") return t.notes;
  const src = [...t.notes].sort((a, b) => a.b - b.b),
    result = [];
  let next = 0;
  while (next < src.length) {
    const first = next,
      anchor = src[first].b;
    let end = anchor;
    do {
      end = Math.max(end, src[next].b + src[next].d);
      next++;
    } while (next < src.length && src[next].b < end - 1e-8);
    let cursor = first,
      active = [];
    for (let i = 0; anchor + i * arp.step < end - 1e-8; i++) {
      const b = anchor + i * arp.step;
      while (cursor < next && src[cursor].b <= b + 1e-8)
        active.push(src[cursor++]);
      active = active.filter((n) => n.b + n.d > b + 1e-8);
      const p = pick(active, arp, i);
      if (p)
        result.push({
          id: p.n.id + "@" + i,
          b,
          k: p.k,
          v: p.n.v,
          d: Math.min(arp.step * arp.gate, p.n.b + p.n.d - b),
        });
    }
  }
  return result;
}
