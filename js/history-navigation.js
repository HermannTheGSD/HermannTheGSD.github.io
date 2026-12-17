/* Use the actual browser session history, never a parallel URL stack.
   This also respects browser toolbar navigation, redirects, reloads and BFCache.
   The Navigation API only exposes same-origin entries, so absence of a visible
   forward/back entry is not proof that the native browser cannot traverse.
   The native history methods safely do nothing when there is no target. */
(() => {
  "use strict";
  const buttons = Array.from(document.querySelectorAll("button[data-hgsd-history]"));
  if (!buttons.length) return;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (button.dataset.hgsdHistory === "back") window.history.back();
      else if (button.dataset.hgsdHistory === "forward") window.history.forward();
    });
  }
  // With only one entry there cannot be a previous or next page. In all
  // other cases allow native traversal, including cross-origin history.
  function sync() {
    const singleEntry = window.history.length <= 1;
    for (const button of buttons) button.disabled = singleEntry;
  }
  sync();
  window.addEventListener("pageshow", sync);
  window.addEventListener("popstate", sync);
  if (window.navigation) window.navigation.addEventListener("currententrychange", sync);
})();
