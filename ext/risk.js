// How much a URL looks like an ad/scam redirect hop. Plain script so it works both as
// the first file of the page guard (MAIN world) and as an import in the background worker.
// Score >= 4 means block. Each signal alone stays under that, so one odd trait (a weird TLD,
// a long token in a URL) never blocks a real site; it takes two.
(() => {
  // throwaway TLDs the rotating popunder networks live on; real destinations almost never use them
  const BAD_TLD = new Set("qpon cfd cyou sbs bond autos boats homes motorcycles yachts skin hair makeup quest mom beauty lol rest icu buzz monster cam pics zip mov click".split(" "));
  const BAD_PARAM = /^(ymid|clickid|click_id|zoneid|zone_id|subid|sub_id|var_\d|campaignid|cid_\d|pubid|placementid)$/i;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // a hostname label nobody would type: digits wedged between letters (w1fky, kh4iul...)
  // or a long consonant run (qqwxztgt)
  const gibberish = l => /[a-z]\d+[a-z]/.test(l) && !/^(web|mp|h|s|ipv)\d/.test(l) || /[bcdfghjklmnpqrstvwxz]{6,}/.test(l);

  const score = url => {
    let u;
    try { u = new URL(url); } catch { return 0; }
    if (!/^https?:$/.test(u.protocol)) return 0;
    const labels = u.hostname.split(".");
    let s = 0;
    if (BAD_TLD.has(labels[labels.length - 1])) s += 2;
    if (labels.slice(0, -1).some(gibberish)) s += 2;
    // opaque tracking token as a path segment: /cx/7Qo78R1u78fJ7*fLvT1pdZV2P4gOu5iz8lk1uipKV5...
    if (u.pathname.split("/").some(p => p.length >= 40 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p))) s += 2;
    let q = 0;
    for (const [k, v] of u.searchParams) if (BAD_PARAM.test(k) || UUID.test(v)) q = 1;
    return s + q;
  };
  Object.defineProperty(globalThis, "__bastionRisk", { value: score, configurable: true });
})();
