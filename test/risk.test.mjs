// Risk scorer: real ad hops from the wild must score >= 4, real sites must stay under.
import assert from "node:assert";
import "../ext/risk.js";
const risk = globalThis.__bastionRisk;
const BAD = [
  "https://yz.woolderstrolld.qpon/cx/7Qo78R1u78fJ7*fLvT1pdZV2P4gOu5iz8lk1uipKV5lCU9D0SMkrXdFY3_M2jUiwrJZHYNIUVLh_9WLTRpsie3XQ",
  "https://ra.keckedgrucche.cfd/cx/8MoxhwxuxBeR14zJVA2IItuJjm*boSO7Se69GUnOeulG6f*gkAIjsP94Rv",
  "https://ru.mendeprivier.cyou/cx/2KtnY1elxP1*KbC0o5ixm57yO2erjvwWopfpbfF_b0*OoQ5sTC0YyE8Ebt",
  "https://q.kh4iuliqqwxztgty1f9mfxpx.cfd/kZiu5TVOGjY2e9TUT8XlhzYY/vmlWM",
];
const GOOD = [
  "https://www.nflbite.is/", "https://links.nflbite.run/Las-Vegas-Raiders-vs-Seattle-Seahawks/80512",
  "https://live.totalsportek.gives/Las-Vegas-Raiders-vs-Seattle-Seahawks/80512",
  "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEFG/edit",
  "https://accounts.google.com/o/oauth2/v2/auth?client_id=799222349882-x.apps.googleusercontent.com&state=c484512b-6ca2-4989-9999-c0aa9fd95a92",
  "https://www.wikipedia.org/wiki/Main_Page", "https://abc4news.com/", "https://nflbite.cfd/", "https://s3.amazonaws.com/x/y",
  "https://web3auth.io/", "https://www.mp4upload.com/x", "https://github.com/user/repo/commit/6ad1810e277c83ea993cd235b3dc3699a1b2c3d4",
];
for (const u of BAD) assert(risk(u) >= 4, `should be risky (${risk(u)}): ${u}`);
for (const u of GOOD) assert(risk(u) < 4, `should be safe (${risk(u)}): ${u}`);
console.log(`risk scorer: ${BAD.length} ad hops >= 4, ${GOOD.length} real sites < 4`);
