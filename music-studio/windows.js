const descriptions = {
  transportWin: "Transport",
  tracksWin: "Tracks",
  pianoWin: "Piano roll",
  instrumentWin: "Instrument",
  mixerWin: "Mixer",
  effectsWin: "Effects",
};
const $ = (id) => document.getElementById(id);
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const memoryKey = "shepwaves.desktop.1";
const shifts = new Map(),
  launchers = new Map();
let z = 5,
  boundsWidth = 0;
function saveLayout() {
  const state = {};
  for (const [win, { x, y }] of shifts)
    if (!win.dataset.temporary)
      state[win.id] = {
        x,
        y,
        hidden: win.hidden,
        z: Number(win.style.zIndex) || 1,
      };
  try {
    localStorage.setItem(memoryKey, JSON.stringify(state));
  } catch {}
}
function raise(win) {
  win.style.zIndex = ++z;
}
function place(win, x, y) {
  const old = shifts.get(win),
    rect = win.getBoundingClientRect(),
    desk = $("desktop").getBoundingClientRect();
  const left = rect.left - old.x,
    top = rect.top - old.y;
  // Wide panels may cross an edge, but always leave a draggable part visible.
  const grip = Math.min(116, rect.width);
  x = clamp(x, desk.left - left - rect.width + grip, desk.right - left - grip);
  y = clamp(
    y,
    desk.top - top,
    Math.max(desk.top + innerHeight * 1.25, desk.bottom - 80) - top,
  );
  shifts.set(win, { x, y });
  win.style.translate = x + "px " + y + "px";
}
function sync(win) {
  launchers.get(win).setAttribute("aria-pressed", String(!win.hidden));
}
export function showWindow(id, reveal = true) {
  const win = $(id);
  win.hidden = false;
  const { x, y } = shifts.get(win);
  place(win, x, y);
  raise(win);
  sync(win);
  saveLayout();
  if (reveal)
    win
      .querySelector(".winbar")
      .scrollIntoView({ block: "nearest", inline: "nearest" });
}
export function resetWindows() {
  for (const win of shifts.keys()) {
    if (win.dataset.temporary) {
      win.querySelector(".winbar button").click();
      continue;
    }
    shifts.set(win, { x: 0, y: 0 });
    win.style.translate = "";
    win.style.zIndex = "";
    win.hidden = win.classList.contains("floating");
    sync(win);
  }
  saveLayout();
  window.scrollTo(0, 0);
}
function drag(handle, panel, move, finish) {
  let grab;
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || grab || e.target.closest("button,input,select"))
      return;
    e.preventDefault();
    const rect = panel.getBoundingClientRect();
    grab = {
      id: e.pointerId,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
    handle.setPointerCapture(e.pointerId);
    panel.classList.add("moving");
  });
  handle.addEventListener("pointermove", (e) => {
    if (grab?.id === e.pointerId) move(e.clientX - grab.x, e.clientY - grab.y);
  });
  const end = (e) => {
    if (grab?.id !== e.pointerId) return;
    grab = null;
    panel.classList.remove("moving");
    finish?.();
  };
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
    handle.addEventListener(event, end);
}
function register(win, id, title, state, onClose) {
  const bar = document.createElement("div"),
    label = document.createElement("span"),
    close = document.createElement("button"),
    launch = document.createElement("button");
  bar.className = "winbar";
  label.textContent = title;
  bar.append(label);
  close.textContent = onClose ? "×" : "−";
  close.setAttribute("aria-label", "Hide " + title);
  close.onclick = () => {
    if (onClose) {
      onClose();
      return;
    }
    win.hidden = true;
    sync(win);
    saveLayout();
  };
  bar.append(close);
  win.prepend(bar);
  win.setAttribute("aria-label", title);
  launch.textContent = title;
  launch.setAttribute("aria-label", title);
  launch.setAttribute("aria-controls", id);
  launch.onclick = () => showWindow(id);
  $("dock").append(launch);
  launchers.set(win, launch);
  shifts.set(win, { x: 0, y: 0 });
  win.addEventListener("pointerdown", () => raise(win), true);
  if (typeof state[id]?.hidden === "boolean") win.hidden = state[id].hidden;
  if (
    win.hidden &&
    Number.isFinite(state[id]?.x) &&
    Number.isFinite(state[id]?.y)
  ) {
    const { x, y } = state[id];
    shifts.set(win, { x, y });
    win.style.translate = x + "px " + y + "px";
  }
  if (Number.isFinite(state[id]?.z)) {
    win.style.zIndex = state[id].z;
    z = Math.max(z, state[id].z);
  }
  sync(win);
  drag(
    bar,
    win,
    (left, top) => {
      const rect = win.getBoundingClientRect(),
        { x, y } = shifts.get(win);
      place(win, x + left - rect.left, y + top - rect.top);
    },
    saveLayout,
  );
}
export function attachWindow(win, title, onClose) {
  win.dataset.temporary = "true";
  register(win, win.id, title, {}, onClose);
  const dock = $("dock");
  dock.append(dock.querySelector(".reset-layout"));
  showWindow(win.id);
}
export function detachWindow(win) {
  launchers.get(win)?.remove();
  launchers.delete(win);
  shifts.delete(win);
  win.remove();
}
export function renameWindow(win, title) {
  win.querySelector(".winbar span").textContent = title;
  win
    .querySelector(".winbar button")
    .setAttribute("aria-label", "Close " + title);
  const launch = launchers.get(win);
  launch.textContent = title;
  launch.setAttribute("aria-label", title);
  win.setAttribute("aria-label", title);
}
export function setupWindows() {
  let state = {};
  try {
    state = JSON.parse(localStorage.getItem(memoryKey)) || {};
  } catch {}
  for (const [id, title] of Object.entries(descriptions)) {
    register($(id), id, title, state);
  }
  const reset = document.createElement("button");
  reset.textContent = "Reset layout";
  reset.className = "reset-layout";
  reset.onclick = resetWindows;
  $("dock").append(reset);
  requestAnimationFrame(() => {
    for (const win of shifts.keys()) {
      const p = state[win.id];
      if (!win.hidden && Number.isFinite(p?.x) && Number.isFinite(p?.y))
        place(win, p.x, p.y);
    }
  });
  window.addEventListener("resize", () => {
    if (innerWidth === boundsWidth) return;
    boundsWidth = innerWidth;
    for (const [win, pos] of shifts) if (!win.hidden) place(win, pos.x, pos.y);
  });
  const dialog = $("dialog");
  drag(dialog.querySelector(".dhead"), dialog, (x, y) => {
    dialog.style.margin = "0";
    dialog.style.left = clamp(x, 0, innerWidth - dialog.offsetWidth) + "px";
    dialog.style.top = clamp(y, 0, innerHeight - dialog.offsetHeight) + "px";
  });
  dialog.addEventListener("close", () => {
    dialog.style.margin = "";
    dialog.style.left = "";
    dialog.style.top = "";
  });
}
