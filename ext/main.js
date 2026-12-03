// Bastion popup & redirect guard. Runs in the page's MAIN world at document_start,
// before any page script, in every frame.
//
// Core idea: an ad script's popup fires from a listener on window/document/body
// (it wants *every* click) or from an invisible overlay. A real link/button's popup
// fires from the clicked element's own handler. We read `event.currentTarget` of
// the in-flight trusted event at the moment window.open / navigation happens.
(() => {
  "use strict";
  const W = window;
  const riskOf = W.__bastionRisk || (() => 0); // from risk.js, injected just before this file
  try { delete W.__bastionRisk; } catch {}
  if (W.__bastionGuard) return;
  Object.defineProperty(W, "__bastionGuard", { value: true });

  const D = document;
  const { apply, defineProperty } = Reflect;
  const getOwnDesc = Object.getOwnPropertyDescriptor;
  const now = () => performance.now();
  const here = location;

  // ---------- stealth: hooked functions stringify as native ----------
  const masks = new WeakMap();
  const fnToString = Function.prototype.toString;
  const hookedToString = new Proxy(fnToString, {
    apply: (t, self, args) => apply(t, masks.get(self) || self, args),
  });
  masks.set(hookedToString, fnToString);
  Function.prototype.toString = hookedToString;
  const mask = (hook, orig) => (masks.set(hook, orig), hook);

  // ---------- site helpers ----------
  const SLD2 = /\.(co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/;
  const site = host => {
    const p = host.split(".");
    return p.slice(SLD2.test(host) ? -3 : -2).join(".");
  };
  const topHost = (() => { try { return W.top.location.hostname; } catch { return here.hostname; } })();
  const isCrossSite = url => {
    try {
      const u = new URL(url, here.href);
      if (u.protocol === "javascript:" || u.protocol === "about:" || u.protocol === "blob:" || u.protocol === "data:") return u.protocol !== "javascript:";
      return site(u.hostname) !== site(here.hostname) && site(u.hostname) !== site(topHost);
    } catch { return true; }
  };

  // Site of the first page script on the call stack (skipping our own frames).
  const initiatorSite = () => {
    for (const line of new Error().stack.split("\n").slice(2)) {
      const m = line.match(/(https?:\/\/[^/:\s)]+)/);
      if (m) return site(new URL(m[1]).hostname);
    }
    return null;
  };

  // ---------- report to isolated world (stats + toast) ----------
  // Same-origin child frames (e.g. the hidden iframe an ad grabs a clean window.open from)
  // defer gesture decisions to, and report blocks up to, the parent frame's guard.
  const API = Symbol.for("bastion.guard");
  let parentGuard = null;
  try { if (W !== W.parent) parentGuard = W.parent[API] || null; } catch {}
  let lastBlockAt = -1e9; // when we last stopped an ad action
  const noteBlock = () => { lastBlockAt = now(); parentGuard?.blocked(); };
  const abs = url => { try { return new URL(url, here.href).href; } catch { return ""; } };
  const RISKY = 4; // see risk.js
  const risky = url => riskOf(abs(url)) >= RISKY;
  const send = (kind, url, by) => { try { D.dispatchEvent(new CustomEvent("bastion:report", { detail: JSON.stringify({ kind, url: String(url || "").slice(0, 500), by }) })); } catch {} };
  // `by`: site of the ad script on the call stack, so the background can ban it at network level
  const report = (kind, url) => { noteBlock(); send(kind, abs(url) || url, initiatorSite()); };

  // ---------- trusted user-event tracker (registered before any page listener) ----------
  let lastEvt = null;
  let lastEvtAt = -1e9;
  let gestureAt = -1e9; // start of the current gesture (pointerdown / keydown / touchstart)
  const blockedThisGesture = () => lastBlockAt >= gestureAt - 50;
  let allowedAt = -1e9; // last time we let a cross-site popup through
  const allowedFor = new WeakSet(); // events that already produced one allowed popup
  for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "auxclick", "dblclick", "touchstart", "touchend", "keydown", "keyup", "submit", "contextmenu"]) {
    W.addEventListener(t, e => { if (e.isTrusted) { lastEvt = e; lastEvtAt = now(); if (/down|start/.test(t)) gestureAt = lastEvtAt; } }, true);
  }

  const isGlobalNode = n => n === W || n === D || n === D.documentElement || n === D.body;
  const INTERACTIVE = "a[href],button,input,select,textarea,label,summary,video,audio,[onclick],[role=button],[role=link],[role=tab],[role=menuitem],[tabindex]";
  const closestEl = (n, sel) => (n && n.nodeType === 1 ? n : n && n.parentElement)?.closest?.(sel) || null;

  // Invisible element covering a large area: the classic click-jack overlay.
  // Media elements are content, never overlays: a <video> has a transparent background,
  // so without this a click on YouTube's player hid the video and left only the audio.
  const MEDIA = "video,canvas,img,svg,iframe,object,embed";
  const isOverlay = el => {
    for (let i = 0; el && el.nodeType === 1 && i < 4 && !isGlobalNode(el); i++, el = el.parentElement) {
      if (el.matches(MEDIA)) return null;
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" && cs.position !== "absolute") continue;
      const r = el.getBoundingClientRect();
      const vw = W.innerWidth, vh = W.innerHeight;
      const area = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (area < vw * vh * 0.25 && !(r.width >= 250 && r.height >= 140)) continue;
      if (el.querySelector(MEDIA)) continue;
      if ((el.innerText || "").trim().length > 2) continue;
      const transparentBg = /rgba\(.*,\s*0(\.0\d*)?\)|transparent/.test(cs.backgroundColor) && cs.backgroundImage === "none";
      if (parseFloat(cs.opacity) < 0.1 || transparentBg) return el;
    }
    return null;
  };

  // Decide whether a script-initiated popup to `url` may proceed.
  const isThisPage = url => { try { const u = new URL(url, here.href); return u.origin === here.origin && u.pathname === here.pathname && u.search === here.search; } catch { return false; } };
  const popupVerdict = url => {
    if (!isCrossSite(url) && !isThisPage(url)) return true; // reopening the current page = tab-under setup
    const e = lastEvt;
    // ad-hop URL: blocked unless it is literally the link the user clicked
    if (risky(url) && closestEl(e?.target, "a[href]")?.href !== abs(url)) return false;
    if (!e || now() - lastEvtAt > 5000) return parentGuard ? parentGuard.verdict(url) : false; // no recent gesture here
    const ct = e.currentTarget;
    if (allowedFor.has(e)) return false; // one popup per gesture
    if (ct === null) {
      // gesture dispatch already finished (timer / fetch-then-open). Allow only shortly after
      // a click on something actionable; async opens after clicks on blank page areas are ads.
      if (now() - lastEvtAt > 1000 || !closestEl(e.target, INTERACTIVE) || isOverlay(e.target)) return false;
      allowedFor.add(e);
      allowedAt = now();
      return true;
    }
    if (isOverlay(e.target)) return false;
    if (isGlobalNode(ct) && closestEl(e.target, "a[href]")?.href !== new URL(url, here.href).href) {
      if (e.eventPhase === Event.CAPTURING_PHASE) return false; // page-wide capture hijack
      if (!closestEl(e.target, INTERACTIVE)) return false; // delegated handler, but user clicked nothing actionable
    }
    allowedFor.add(e);
    allowedAt = now();
    return true;
  };

  defineProperty(W, API, { value: Object.freeze({ verdict: url => popupVerdict(url), blocked: noteBlock }) });

  // A do-nothing window so ad scripts don't fall back to tab-under when they get null.
  const fakeWindow = () => {
    const f = new Proxy(function () {}, {
      get: (t, k) => k === "closed" ? false : k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : f,
      set: () => true, apply: () => f, construct: () => f,
    });
    return f;
  };

  // ---------- window.open ----------
  const guardOpen = (win, orig) => mask(function open(url, name, features) {
    if (popupVerdict(url == null || url === "" ? "about:blank" : String(url))) return apply(orig, this === undefined ? win : this, arguments);
    report("popup", url);
    return fakeWindow();
  }, orig);
  const patchWindow = w => {
    try {
      if (!w || w.__bastionPatched) return;
      defineProperty(w, "__bastionPatched", { value: true });
      w.open = guardOpen(w, w.open);
      const dopen = w.Document.prototype.open;
      w.Document.prototype.open = mask(function (...a) { return a.length >= 3 ? w.open(...a) : apply(dopen, this, a); }, dopen);
    } catch {} // cross-origin
  };
  const origOpen = W.open;
  patchWindow(W);

  // Ad scripts grab a clean window.open from a fresh same-origin iframe.
  for (const [proto, prop] of [[HTMLIFrameElement.prototype, "contentWindow"], [HTMLIFrameElement.prototype, "contentDocument"], [HTMLFrameElement.prototype, "contentWindow"], [HTMLObjectElement.prototype, "contentWindow"]]) {
    const d = getOwnDesc(proto, prop);
    if (!d || !d.get) continue;
    const g = d.get;
    defineProperty(proto, prop, { ...d, get: mask(function () { const v = apply(g, this, []); try { patchWindow(v && (prop === "contentDocument" ? v.defaultView : v)); } catch {} return v; }, g) });
  }
  const patchFramesIn = n => {
    if (!n || n.nodeType !== 1) return;
    if (n.tagName === "IFRAME" || n.tagName === "FRAME") n.contentWindow;
  };
  for (const [proto, names] of [[Node.prototype, ["appendChild", "insertBefore", "replaceChild"]], [Element.prototype, ["append", "prepend", "after", "before", "replaceWith", "insertAdjacentElement"]]]) {
    for (const name of names) {
      const orig = proto[name];
      proto[name] = mask(function (...a) { const r = apply(orig, this, a); for (const x of a) patchFramesIn(x); return r; }, orig);
    }
  }
  // nested inserts (innerHTML etc.): patch asynchronously; direct contentWindow access is already hooked
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { patchFramesIn(n); if (n.firstElementChild) for (const f of n.getElementsByTagName("iframe")) f.contentWindow; } }).observe(D, { childList: true, subtree: true });

  // ---------- scripted anchor clicks / form submits that open new windows ----------
  const opensNewWindow = el => {
    const t = (el.getAttribute("target") || "").toLowerCase();
    return t && t !== "_self" && t !== "_top" && t !== "_parent";
  };
  const aClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = mask(function () {
    if (this.href && isCrossSite(this.href) && (opensNewWindow(this) || !this.isConnected) && !popupVerdict(this.href)) return report("popup", this.href);
    return apply(aClick, this, []);
  }, aClick);
  const dispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = mask(function (ev) {
    if (ev && /^(click|mouseup)$/.test(ev.type) && this instanceof HTMLAnchorElement && this.href && isCrossSite(this.href) && !popupVerdict(this.href)) {
      report("popup", this.href);
      return false;
    }
    return apply(dispatch, this, arguments);
  }, dispatch);
  for (const name of ["submit", "requestSubmit"]) {
    const orig = HTMLFormElement.prototype[name];
    HTMLFormElement.prototype[name] = mask(function () {
      if (opensNewWindow(this) && isCrossSite(this.action) && !popupVerdict(this.action)) return report("popup", this.action);
      return apply(orig, this, arguments);
    }, orig);
  }

  // ---------- real clicks landing on invisible overlays / injected ad anchors ----------
  const neutralize = el => {
    el.style.setProperty("pointer-events", "none", "important");
    el.style.setProperty("visibility", "hidden", "important");
    report("overlay", el.tagName + (el.id ? "#" + el.id : ""));
  };
  W.addEventListener("click", e => {
    if (!e.isTrusted) return;
    const ov = isOverlay(e.target);
    const a = closestEl(e.target, "a[href]");
    if (ov && (!a || isCrossSite(a.href) || a.getAttribute("href") === "#")) {
      e.preventDefault(); e.stopImmediatePropagation(); ownPrevented = e; neutralize(ov);
      if (a) report("popup", a.href);
    }
  }, true);
  // The user really clicked this link: tell the background so its hijack watchdog leaves
  // the resulting tab alone even if the destination looks odd (stream mirrors on .sbs etc.).
  W.addEventListener("click", e => {
    if (!e.isTrusted) return;
    const a = closestEl(e.target, "a[href]");
    if (a && /^https?:/.test(a.href) && !isOverlay(a)) send("go", a.href);
  }, true);
  // Ad scripts often cancel the real link click to substitute their popunder. If we blocked the
  // popunder during this click and the link's default action was cancelled, do what the user asked.
  let ownPrevented = null, replaying = false;
  W.addEventListener("click", e => {
    if (!e.isTrusted || e.button !== 0) return;
    setTimeout(() => {
      if (!blockedThisGesture() || !e.defaultPrevented || ownPrevented === e) return;
      const a = closestEl(e.target, "a[href]");
      if (!a || !/^https?:/.test(a.href) || isOverlay(a)) return;
      replaying = true;
      try {
        if (opensNewWindow(a) || e.ctrlKey || e.metaKey || e.shiftKey) apply(origOpen, W, [a.href, "_blank"]);
        else if (isCrossSite(a.href)) here.assign(a.href);
      } finally { replaying = false; }
    }, 0);
  }, true);

  // Proactively clear overlays under the cursor so the *first* click reaches the player/link.
  let sweepAt = 0;
  const sweep = e => {
    if (!e.isTrusted || now() - sweepAt < 120) return;
    sweepAt = now();
    const el = D.elementFromPoint(e.clientX, e.clientY);
    const ov = el && isOverlay(el);
    if (!ov) return;
    const cs = getComputedStyle(ov);
    const a = closestEl(el, "a[href]");
    // be conservative: only obvious ad overlays (cross-site anchor, absurd z-index, or page-wide fixed sheet)
    if ((a && isCrossSite(a.href)) || +cs.zIndex >= 99999 || (cs.position === "fixed" && ov.offsetWidth >= W.innerWidth * 0.9 && ov.offsetHeight >= W.innerHeight * 0.9)) neutralize(ov);
  };
  W.addEventListener("pointermove", sweep, { capture: true, passive: true });
  W.addEventListener("pointerdown", sweep, { capture: true, passive: true });

  // ---------- tab-under / click-hijack redirects (Navigation API) ----------
  // remember when we last blocked a popup: a navigation right after one is the tab-under half of the same trick
  // Only messages from the frame the user clicked count: a chat or analytics iframe that
  // posts all the time (YouTube live chat on stream pages) must not switch the check off.
  let lastMsgAt = -1e9, lastMsgFrom = null;
  W.addEventListener("message", e => { lastMsgAt = now(); lastMsgFrom = e.source; }, true);
  // focus moving into a child frame = the user clicked inside it (what ad scripts watch for)
  let blurAt = -1e9;
  W.addEventListener("blur", () => { blurAt = now(); }, true);
  const clickedIntoFrame = () => now() - blurAt < 3000 && /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(D.activeElement?.tagName);
  if (W.navigation) {
    W.navigation.addEventListener("navigate", ev => {
      if (replaying || !ev.cancelable || ev.navigationType === "traverse" || ev.navigationType === "reload" || ev.downloadRequest !== null) return;
      const url = ev.destination.url;
      if (!isCrossSite(url)) return;
      const e = lastEvt;
      if (ev.userInitiated) {
        // user really clicked a link: only stop it if the link was an invisible overlay
        if (e && isOverlay(e.target)) { ev.preventDefault(); return report("redirect", url); }
        return send("go", url); // tell the background this one was the user's choice
      }
      // script-driven navigation to an ad hop, or the second half of a tab-under
      // (popup let through a moment ago, now this tab is being sent elsewhere)
      if (risky(url) || now() - allowedAt < 3000) { ev.preventDefault(); return report("redirect", url); }
      if (!e || now() - lastEvtAt > 5000) {
        // No gesture of our own, but the user just clicked inside a child frame (e.g. the video
        // player) and an ad script noticed via window blur. Legit widget flows talk to the
        // parent with postMessage first; the blur trick doesn't.
        if (clickedIntoFrame() && !(now() - lastMsgAt < 1000 && lastMsgFrom && lastMsgFrom === D.activeElement.contentWindow)) { ev.preventDefault(); return report("redirect", url); }
        // Forced redirect with no interaction, started by a script from a third site
        // (not this page, not the destination): malvertising. Same-site SDK flows pass.
        const by = initiatorSite();
        const dest = new URL(url);
        const looksLikeLogin = /^(login|auth|sso|accounts?|id|signin|oauth|idp|secure)\./.test(dest.hostname) || /\/(oauth2?|authorize|saml|sso|login|signin)\b/i.test(dest.pathname);
        if (by && !looksLikeLogin && by !== site(here.hostname) && by !== site(topHost) && by !== site(dest.hostname)) { ev.preventDefault(); report("redirect", url); }
        return;
      }
      const ct = e.currentTarget;
      const hijack = ct === null // fired after the gesture finished (timer / async tab-under)
        ? blockedThisGesture()
        : isGlobalNode(ct) && (e.eventPhase === Event.CAPTURING_PHASE || !closestEl(e.target, INTERACTIVE)) || !!isOverlay(e.target);
      if (hijack) { ev.preventDefault(); report("redirect", url); }
    });
  }
  // ---------- known popunder libraries: disarm on definition ----------
  const disarm = (name, methods) => {
    let v;
    try {
      defineProperty(W, name, {
        configurable: true,
        get: () => v,
        set: x => { if (x && typeof x === "object") for (const m of methods) try { defineProperty(x, m, { value: () => {}, writable: false }); } catch {} v = x; },
      });
    } catch {}
  };
  disarm("aclib", ["runPop", "runAutoTag", "runInterstitial"]); // Adcash
})();
