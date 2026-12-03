import { clamp, note, SAMPLE_ROOT } from "./model.js";
const KEY = 49,
  TOP = 23,
  ROW = 16;
const ROOT_HIGHLIGHT = "#ffc86a";
const names = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const pitch = (k) => names[k % 12] + (Math.floor(k / 12) - 1);
export function piano(api) {
  const el = (id) => document.getElementById(id),
    box = el("roll"),
    sheet = el("sheet"),
    grid = el("grid"),
    keys = el("keys"),
    ruler = el("ruler");
  const zoom = () => +el("zoom").value,
    snap = () => +el("snap").value;
  let drag = null,
    pan = null,
    panning = false;
  let pendingCenter = null;
  el("panMode").onclick = () => {
    panning = !panning;
    el("panMode").setAttribute("aria-pressed", panning);
    grid.style.cursor = panning ? "grab" : "crosshair";
  };
  function layer(canvas, x, y, w, h) {
    const ratio = document.documentElement.classList.contains("economy")
      ? 1
      : window.devicePixelRatio || 1;
    Object.assign(canvas.style, {
      left: x + "px",
      top: y + "px",
      width: w + "px",
      height: h + "px",
    });
    if (
      canvas.width !== Math.round(w * ratio) ||
      canvas.height !== Math.round(h * ratio)
    ) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    const c = canvas.getContext("2d");
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);
    c.font = "10px monospace";
    return c;
  }
  function draw() {
    const p = api.project(),
      t = api.track(),
      z = zoom(),
      style = getComputedStyle(document.documentElement),
      accent = style.getPropertyValue("--accent").trim(),
      bg = style.getPropertyValue("--bg").trim(),
      fg = style.getPropertyValue("--text").trim();
    sheet.style.width = KEY + p.bars * 4 * z + "px";
    sheet.style.height = TOP + 128 * ROW + "px";
    const w = box.clientWidth,
      h = box.clientHeight,
      sx = box.scrollLeft,
      sy = box.scrollTop;
    if (!w || !h) return;
    if (pendingCenter !== null) {
      const firstNote = pendingCenter;
      pendingCenter = null;
      center(firstNote);
      return;
    }
    const c = layer(grid, sx, sy, w, h),
      k = layer(keys, sx, sy, KEY, h),
      r = layer(ruler, sx, sy, w, TOP);
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    k.fillStyle = bg;
    k.fillRect(0, 0, KEY, h);
    for (let key = 0; key < 128; key++) {
      const y = TOP + (127 - key) * ROW - sy;
      if (y + ROW < TOP || y > h) continue;
      const black = names[key % 12].length > 1;
      c.fillStyle = black ? "rgba(128,128,128,.04)" : "rgba(128,128,128,.13)";
      c.fillRect(0, y, w, ROW - 1);
      k.fillStyle = black ? "#252b29" : "#c4cec7";
      k.fillRect(0, y, KEY - (black ? 9 : 0), ROW - 1);
      if (key === SAMPLE_ROOT) {
        // Highlight the full middle-C lane, not just its keyboard label.
        c.globalAlpha = 0.22;
        c.fillStyle = ROOT_HIGHLIGHT;
        c.fillRect(0, y, w, ROW);
        c.globalAlpha = 1;
        c.fillStyle = ROOT_HIGHLIGHT;
        c.fillRect(0, y, w, 1);
        c.fillRect(0, y + ROW - 1, w, 1);
        k.fillStyle = ROOT_HIGHLIGHT;
        k.fillRect(0, y, KEY, ROW - 1);
        k.fillStyle = "#282015";
        k.font = "bold 10px monospace";
        k.fillText(pitch(key) + " ◆", 7, y + 12);
        k.font = "10px monospace";
      } else if (!black) {
        k.fillStyle = "#25312c";
        k.fillText(pitch(key), 7, y + 12);
      }
    }
    const step = snap(),
      start = Math.max(0, Math.floor((sx - KEY) / z / step) * step);
    for (
      let b = start;
      b <= Math.min(p.bars * 4, (sx + w) / z) + 0.001;
      b += step
    ) {
      const x = Math.round(KEY + b * z - sx);
      c.fillStyle =
        Math.abs(b / 4 - Math.round(b / 4)) < 0.001
          ? "#6a746a"
          : Math.abs(b - Math.round(b)) < 0.001
            ? "#465047"
            : "#303732";
      c.fillRect(x, 0, 1, h);
    }
    for (const n of t.notes) {
      const x = KEY + n.b * z - sx,
        y = TOP + (127 - n.k) * ROW - sy;
      if (x > w || x + n.d * z < KEY || y > h || y + ROW < TOP) continue;
      const nw = Math.max(3, n.d * z - 1);
      c.globalAlpha = 0.52 + (0.48 * n.v) / 127;
      c.fillStyle = accent;
      c.fillRect(x, y + 1, nw, ROW - 2);
      c.globalAlpha = 1;
      if (n.id === api.selected()) {
        c.strokeStyle = fg;
        c.lineWidth = 2;
        c.strokeRect(x + 1, y + 2, Math.max(1, nw - 2), ROW - 4);
      }
      if (nw > 30) {
        c.fillStyle =
          getComputedStyle(document.documentElement)
            .getPropertyValue("--onaccent")
            .trim() || "#111";
        c.fillText(pitch(n.k), x + 4, y + 12);
      }
    }
    r.fillStyle = bg;
    r.fillRect(0, 0, w, TOP);
    r.fillStyle = fg;
    for (let i = 0; i < p.bars; i++) {
      const x = KEY + i * 4 * z - sx;
      if (x < KEY - 1 || x > w) continue;
      r.fillText(String(i + 1).padStart(2, "0"), x + 5, 15);
    }
    r.fillText("BAR", 8, 15);
    el("cursor").style.left = KEY + api.beat() * z + "px";
  }
  function loc(e) {
    const r = box.getBoundingClientRect();
    return {
      b: (e.clientX - r.left + box.scrollLeft - KEY) / zoom(),
      k: clamp(
        127 - Math.floor((e.clientY - r.top + box.scrollTop - TOP) / ROW),
        0,
        127,
      ),
    };
  }
  const quant = (b) => Math.round(b / snap()) * snap();
  const hit = ({ b, k }) =>
    api.track().notes.findLast((n) => n.k === k && b >= n.b && b < n.b + n.d);
  let eraser = null;
  function eraseTo(e) {
    const rect = box.getBoundingClientRect();
    const x = (e.clientX - rect.left + box.scrollLeft - KEY) / zoom(),
      y = (e.clientY - rect.top + box.scrollTop - TOP) / ROW;
    const fromX = eraser.x ?? x,
      fromY = eraser.y ?? y,
      dx = x - fromX,
      dy = y - fromY;
    eraser.x = x;
    eraser.y = y;
    // Clip the stroke segment to each note rectangle, including fast mouse sweeps.
    const minBeat = box.scrollLeft / zoom(),
      maxBeat = (box.scrollLeft + box.clientWidth - KEY) / zoom();
    const minRow = box.scrollTop / ROW,
      maxRow = (box.scrollTop + box.clientHeight - TOP) / ROW;
    const crosses = (n) => {
      let lo = 0,
        hi = 1;
      for (const [start, delta, min, max] of [
        [
          fromX,
          dx,
          Math.max(minBeat, n.b),
          Math.min(maxBeat, n.b + n.d - 1e-8),
        ],
        [
          fromY,
          dy,
          Math.max(minRow, 127 - n.k),
          Math.min(maxRow, 128 - n.k - 1e-8),
        ],
      ]) {
        if (min > max) return false;
        if (!delta) {
          if (start < min || start > max) return false;
          continue;
        }
        const a = (min - start) / delta,
          b = (max - start) / delta;
        lo = Math.max(lo, Math.min(a, b));
        hi = Math.min(hi, Math.max(a, b));
        if (lo > hi) return false;
      }
      return true;
    };
    const t = api.track(),
      keep = t.notes.filter((n) => !crosses(n));
    if (keep.length === t.notes.length) return;
    if (!eraser.changed) {
      api.before();
      eraser.changed = true;
    }
    t.notes = keep;
    api.select(null);
    draw();
  }
  grid.oncontextmenu = (e) => e.preventDefault();
  grid.onpointerdown = (e) => {
    if (drag || eraser || pan) return;
    if (e.button === 2) {
      e.preventDefault();
      box.focus();
      eraser = { id: e.pointerId, changed: false };
      grid.setPointerCapture(e.pointerId);
      eraseTo(e);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    box.focus();
    if (panning) {
      pan = { x: e.clientX, y: e.clientY, l: box.scrollLeft, t: box.scrollTop };
      grid.setPointerCapture(e.pointerId);
      return;
    }
    const pos = loc(e),
      limit = api.project().bars * 4;
    if (pos.b < 0 || pos.b >= limit) return;
    let n = hit(pos);
    if (!n) {
      if (!api.roomForNote()) return;
      api.before();
      const b = clamp(
        Math.floor((pos.b + 1e-8) / snap()) * snap(),
        0,
        limit - snap(),
      );
      n = note(b, pos.k, Math.min(snap(), limit - b), +el("velocity").value);
      api.track().notes.push(n);
      drag = { mode: "new", edited: true };
    } else
      drag = {
        mode:
          (n.b + n.d - pos.b) * zoom() < Math.min(9, n.d * zoom() * 0.36)
            ? "resize"
            : "move",
      };
    Object.assign(drag, { n, pos, b: n.b, k: n.k, d: n.d });
    api.select(n.id);
    api.preview(n);
    grid.setPointerCapture(e.pointerId);
    draw();
  };
  grid.onpointermove = (e) => {
    if (eraser) {
      if (e.pointerId === eraser.id && e.buttons & 2) {
        for (const sample of e.getCoalescedEvents?.() || []) eraseTo(sample);
        eraseTo(e);
      }
      return;
    }
    if (pan) {
      box.scrollLeft = pan.l + pan.x - e.clientX;
      box.scrollTop = pan.t + pan.y - e.clientY;
      return;
    }
    if (!drag) return;
    const { n, b, k, d, pos, mode } = drag,
      v = loc(e),
      limit = api.project().bars * 4;
    let nextB = n.b,
      nextK = n.k,
      nextD = n.d;
    if (mode === "move") {
      nextB = clamp(b + quant(v.b - pos.b), 0, limit - d);
      nextK = clamp(k + v.k - pos.k, 0, 127);
    } else if (mode === "resize" || v.b > pos.b + snap() * 0.65)
      nextD = clamp(
        d + quant(v.b - pos.b),
        Math.min(snap(), limit - b),
        limit - b,
      );
    if (n.b !== nextB || n.k !== nextK || n.d !== nextD) {
      if (!drag.edited) {
        api.before();
        drag.edited = true;
      }
      Object.assign(n, { b: nextB, k: nextK, d: nextD });
    }
    api.select(n.id);
    draw();
  };
  grid.onpointerup =
    grid.onpointercancel =
    grid.onlostpointercapture =
      (e) => {
        if (eraser) {
          if (eraser.id !== e.pointerId) return;
          if (e.type === "pointerup") eraseTo(e);
          const changed = eraser.changed;
          eraser = null;
          if (changed) api.after();
        }
        pan = null;
        if (drag) {
          const edited = drag.edited;
          drag = null;
          if (edited) api.after();
          draw();
        }
      };
  keys.onpointerdown = (e) => {
    e.preventDefault();
    api.preview(note(0, loc(e).k, 0.5, 100));
  };
  ruler.onpointerdown = (e) => {
    if (e.clientX - box.getBoundingClientRect().left >= KEY)
      api.seek(clamp(quant(loc(e).b), 0, api.project().bars * 4 - snap()));
  };
  box.addEventListener("scroll", draw);
  new ResizeObserver(draw).observe(box);
  el("zoom").onchange = draw;
  el("snap").onchange = draw;
  function center(firstNote = false) {
    // A hidden canvas has no viewport; apply navigation on reopening.
    if (!box.clientWidth || !box.clientHeight) {
      pendingCenter = firstNote;
      return;
    }
    pendingCenter = null;
    const ns = api.track().notes,
      mid = ns.length
        ? firstNote
          ? ns[0].k
          : (Math.min(...ns.slice(0, 200).map((n) => n.k)) +
              Math.max(...ns.slice(0, 200).map((n) => n.k))) / 2
        : SAMPLE_ROOT;
    if (firstNote) box.scrollLeft = ns.length ? Math.max(0, ns[0].b * zoom() - 12) : 0;
    box.scrollTop = TOP + (127 - mid) * ROW - box.clientHeight / 2;
    draw();
  }
  return {
    draw,
    center,
    cursor(b) {
      el("cursor").style.left = KEY + b * zoom() + "px";
    },
  };
}
