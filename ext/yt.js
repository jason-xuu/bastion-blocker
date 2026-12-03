// YouTube: strip ad payloads from player responses before the player sees them,
// and fast-forward any ad that still slips through (server-side insertion).
(() => {
  "use strict";
  if (window.__bastionYT) return;
  window.__bastionYT = true;
  const AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams", "adParams"];
  const prune = o => {
    if (!o || typeof o !== "object") return o;
    for (const k of AD_KEYS) if (k in o) delete o[k];
    if (o.playerResponse) prune(o.playerResponse);
    if (Array.isArray(o)) o.forEach(prune);
    // feed / search promoted items
    return o;
  };
  const { apply } = Reflect;
  const masks = new WeakMap();
  const ts = Function.prototype.toString;
  if (!window.__bastionGuard) Function.prototype.toString = new Proxy(ts, { apply: (t, s, a) => apply(t, masks.get(s) || s, a) });
  const hook = (obj, name, wrap) => { const o = obj[name]; const h = wrap(o); masks.set(h, o); obj[name] = h; };

  hook(JSON, "parse", o => function parse() { return prune(apply(o, this, arguments)); });
  hook(Response.prototype, "json", o => function json() { return apply(o, this, arguments).then(prune); });
  for (const k of ["ytInitialPlayerResponse", "ytInitialData"]) {
    let v;
    try { Object.defineProperty(window, k, { configurable: true, get: () => v, set: x => { v = prune(x); } }); } catch {}
  }

  // fallback: skip / fast-forward ads that render anyway
  let mutedByUs = null;
  const tick = () => {
    const player = document.querySelector(".html5-video-player");
    const v = player?.querySelector("video");
    if (!player || !player.classList.contains("ad-showing")) {
      // the same <video> element plays the content after the ad: give the sound back
      if (mutedByUs && mutedByUs.isConnected) mutedByUs.muted = false;
      mutedByUs = null;
      return;
    }
    if (v && isFinite(v.duration) && v.duration > 0) {
      if (!v.muted) { v.muted = true; mutedByUs = v; }
      v.currentTime = v.duration;
    }
    document.querySelector(".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button")?.click();
  };
  setInterval(tick, 250);
})();
