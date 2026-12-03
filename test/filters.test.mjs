import assert from "node:assert/strict";
import { parseNetFilter, splitUserFilters } from "../ext/filters.js";
assert.deepEqual(parseNetFilter("||ads.com^"), { priority: 1, action: { type: "block" }, condition: { urlFilter: "||ads.com^" } });
assert.deepEqual(parseNetFilter("@@||cdn.com^$script"), { priority: 2, action: { type: "allow" }, condition: { urlFilter: "||cdn.com^", resourceTypes: ["script"] } });
assert.deepEqual(parseNetFilter("||x.com^$third-party,domain=a.com|~b.com,important").condition, { urlFilter: "||x.com^", domainType: "thirdParty", initiatorDomains: ["a.com"], excludedInitiatorDomains: ["b.com"] });
assert.equal(parseNetFilter("||x.com^$important").priority, 3);
assert.equal(parseNetFilter("@@||site.com^$document").action.type, "allowAllRequests");
assert.equal(parseNetFilter("/ad[0-9]+/").condition.regexFilter, "ad[0-9]+");
assert.equal(parseNetFilter("||x.com^$redirect=noop.js"), null); // unsupported option -> skipped, not misapplied
const { net, cos } = splitUserFilters("! comment\n||a.com^\nsite.com,other.com##.ad\n##.banner\nsite.com#@#.ok\n\n");
assert.equal(net.length, 1);
assert.deepEqual(cos, [{ hosts: ["site.com", "other.com"], except: false, sel: ".ad" }, { hosts: [], except: false, sel: ".banner" }, { hosts: ["site.com"], except: true, sel: ".ok" }]);
console.log("filters.test: ok");
