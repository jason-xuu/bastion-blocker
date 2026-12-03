// ABP-style user filters -> DNR rules + cosmetic entries. Pure; unit-tested by test/filters.test.mjs.
const OPT_TYPES = { script: "script", image: "image", stylesheet: "stylesheet", xmlhttprequest: "xmlhttprequest", xhr: "xmlhttprequest", subdocument: "sub_frame", frame: "sub_frame", media: "media", font: "font", websocket: "websocket", ping: "ping", object: "object", other: "other", document: "main_frame", doc: "main_frame" };

// Minimal ABP network-filter -> DNR for user filters (the common forms people actually write).
export function parseNetFilter(line) {
  let allow = line.startsWith("@@");
  let f = allow ? line.slice(2) : line;
  const cond = {};
  let priority = allow ? 2 : 1;
  const di = f.lastIndexOf("$");
  if (di > 0 && !f.endsWith("$/")) {
    for (const o of f.slice(di + 1).split(",")) {
      const [k, v] = o.split("=");
      const neg = k.startsWith("~");
      const key = neg ? k.slice(1) : k;
      if (key === "third-party" || key === "3p") cond.domainType = neg ? "firstParty" : "thirdParty";
      else if (key === "domain") {
        const ds = v.split("|");
        const inc = ds.filter(d => !d.startsWith("~")), exc = ds.filter(d => d.startsWith("~")).map(d => d.slice(1));
        if (inc.length) cond.initiatorDomains = inc;
        if (exc.length) cond.excludedInitiatorDomains = exc;
      } else if (key === "important") priority = 3;
      else if (OPT_TYPES[key]) (neg ? (cond.excludedResourceTypes ||= []) : (cond.resourceTypes ||= [])).push(OPT_TYPES[key]);
      else return null; // unsupported option
    }
    f = f.slice(0, di);
  }
  if (!f) return null;
  if (/^\/.*\/$/.test(f)) cond.regexFilter = f.slice(1, -1);
  else cond.urlFilter = f;
  if (allow && cond.resourceTypes?.includes("main_frame")) return { priority: priority + 10, action: { type: "allowAllRequests" }, condition: { ...cond, resourceTypes: ["main_frame", "sub_frame"] } };
  return { priority, action: { type: allow ? "allow" : "block" }, condition: cond };
}

export function splitUserFilters(text) {
  const net = [], cos = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l || l.startsWith("!") || l.startsWith("[")) continue;
    const m = l.match(/^([^#]*)#(@?)#(.+)$/);
    if (m) cos.push({ hosts: m[1] ? m[1].split(",").filter(Boolean) : [], except: !!m[2], sel: m[3] });
    else { const r = parseNetFilter(l); if (r) net.push(r); }
  }
  return { net, cos };
}

