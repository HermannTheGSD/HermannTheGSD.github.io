/* Local, coarse device estimate; optional IP lookup only after an explicit click. */
(() => {
  "use strict";
  const panel = document.querySelector(".hgsd-visitor-info");
  if (!panel) return;
  const el = key => panel.querySelector(`[data-hgsd-info="${key}"]`);
  const put = (key, value) => { el(key).textContent = value; };
  const n = value => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  const cpu = n(navigator.hardwareConcurrency);
  const ram = n(navigator.deviceMemory);
  put("cpu", cpu === null ? "Unknown" : String(cpu));
  put("ram", ram === null ? "Not reported" : `~${ram} GB`);
  const low = (cpu !== null && cpu <= 4) || (ram !== null && ram <= 4);
  let power = "Unknown";
  if (low) power = "Limited";
  else if (cpu !== null && ram !== null) power = cpu >= 8 && ram >= 8 ? "Higher (estimated)" : "Moderate";
  else if (cpu !== null || ram !== null) power = "Partial data only";
  put("power", power);
  if (low) {
    put("warning", "WARNING: Heavy online tools may run slowly, use excessive resources or become unresponsive. Try smaller images or simpler projects.");
    el("warning").hidden = false;
  }

  const key = "hgsd.visitor.geo.v1";
  const ttl = 15 * 60 * 1000;
  const continents = Object.freeze({AF:"Africa",AN:"Antarctica",AS:"Asia",EU:"Europe",NA:"North America",OC:"Oceania",SA:"South America"});
  const safe = (v, max) => typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null;
  const clean = data => {
    if (!data || typeof data !== "object") return null;
    const ip = safe(data.ip, 64);
    if (!ip || !/^[0-9a-f:.]+$/i.test(ip)) return null;
    return {ip, country: safe(data.country, 100) || "Unknown",
      continent: Object.hasOwn(continents, data.continent_code) ? continents[data.continent_code] : "Unknown"};
  };
  const lookup = el("lookup");
  let shown = false;
  function show(data) {
    put("ip", data.ip); put("country", data.country); put("continent", data.continent);
    put("status", "Approximate IP-based location; VPNs may change it.");
    lookup.textContent = "Hide IP & location";
    shown = true;
  }
  function forget() {
    try { sessionStorage.removeItem(key); } catch (_) {}
    for (const field of ["ip","country","continent"]) put(field,"Not loaded");
    put("status","");
    lookup.textContent = "Show IP & location";
    shown = false;
  }
  // The cache belongs to the current tab only. No request on page load.
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || "null");
    if (cached && Number.isFinite(cached.time) && Date.now() >= cached.time &&
        Date.now() - cached.time < ttl && cached.data &&
        safe(cached.data.ip,64) && /^[0-9a-f:.]+$/i.test(cached.data.ip) &&
        safe(cached.data.country,100) && Object.values(continents).concat("Unknown").includes(cached.data.continent)) {
      show(cached.data);
    } else sessionStorage.removeItem(key);
  } catch (_) {}
  lookup.addEventListener("click", async () => {
    if (shown) { forget(); return; }
    lookup.disabled = true;
    put("status","Looking up IP and location...");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch("https://get.geojs.io/v1/ip/geo.json", {
        method:"GET", mode:"cors", credentials:"omit", cache:"no-store",
        referrerPolicy:"no-referrer", signal:controller.signal
      });
      if (!response.ok) throw new Error("Lookup unavailable");
      const data = clean(await response.json());
      if (!data) throw new Error("Invalid lookup response");
      show(data);
      try { sessionStorage.setItem(key,JSON.stringify({time:Date.now(),data})); } catch (_) {}
    } catch (_) {
      put("status","IP lookup unavailable. Try again later.");
    } finally { clearTimeout(timer); lookup.disabled = false; }
  });
  // Reconcile cached display on back/forward navigation when the browser restores the page.
  window.addEventListener("pageshow", event => {
    if (!event.persisted || !shown) return;
    try {
      const cached = JSON.parse(sessionStorage.getItem(key) || "null");
      if (!cached || Date.now() - cached.time >= ttl) forget();
    } catch (_) {}
  });
})();
