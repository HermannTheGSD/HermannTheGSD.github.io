// The native range remains the accessible keyboard control for each dial.
export function rotary(label, input, output) {
  label.classList.add("rotary");
  const dial = document.createElement("span"),
    pointer = document.createElement("i");
  dial.className = "dial";
  dial.append(pointer, input);
  label.insertBefore(dial, output);
  const min = Number(input.min),
    max = Number(input.max),
    step = Number(input.step);
  const refresh = () =>
    dial.style.setProperty(
      "--angle",
      -135 + (270 * (input.valueAsNumber - min)) / (max - min) + "deg",
    );
  input.addEventListener("input", refresh);
  refresh();
  let grab;
  input.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || grab) return;
    e.preventDefault();
    input.focus({ preventScroll: true });
    const rect = dial.getBoundingClientRect(),
      cx = rect.left + rect.width / 2,
      cy = rect.top + rect.height / 2;
    grab = {
      id: e.pointerId,
      x: cx,
      y: cy,
      lastY: e.clientY,
      lastAngle: Math.atan2(e.clientY - cy, e.clientX - cx),
      angular: Math.hypot(e.clientX - cx, e.clientY - cy) > rect.width * 0.26,
      raw: input.valueAsNumber,
      start: input.value,
    };
    input.setPointerCapture(e.pointerId);
  });
  input.addEventListener("pointermove", (e) => {
    if (grab?.id !== e.pointerId) return;
    const angle = Math.atan2(e.clientY - grab.y, e.clientX - grab.x);
    const diff = Math.atan2(
      Math.sin(angle - grab.lastAngle),
      Math.cos(angle - grab.lastAngle),
    );
    const fraction = grab.angular
      ? diff / (1.5 * Math.PI)
      : (grab.lastY - e.clientY) / 130;
    grab.raw = Math.max(
      min,
      Math.min(
        max,
        grab.raw + fraction * (max - min) * (e.shiftKey ? 0.15 : 1),
      ),
    );
    grab.lastAngle = angle;
    grab.lastY = e.clientY;
    input.value = String(min + Math.round((grab.raw - min) / step) * step);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const end = (e) => {
    if (grab?.id !== e.pointerId) return;
    const start = grab.start;
    grab = null;
    if (input.value !== start)
      input.dispatchEvent(new Event("change", { bubbles: true }));
    input.blur();
  };
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    input.addEventListener(name, end);
}
