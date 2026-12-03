# Bastion: ad + popup blocker (replaces Poper Blocker and Adblock Plus)

Load `ext/` as an unpacked extension (chrome://extensions, turn on Developer mode, then Load unpacked).

## What it does
- **Network blocking (DNR):** about 215k rules from EasyList, EasyPrivacy, uBlock filters/badware/privacy/unbreak, Peter Lowe and URLhaus. Cookie and annoyance lists are optional.
- **Element hiding:** about 13.7k generic and 8.7k site-specific selectors, plus your own filters and the element picker.
- **Popup / redirect guard** (`ext/main.js`, runs in the page before any site script, in every frame):
  - Blocks `window.open`, synthetic anchor clicks, form posts and `document.open` popups when the gesture's `currentTarget` is window, document or body (an ad hijacking every click), when they come from an invisible overlay, or when they fire from timers.
  - Blocks tab-unders and click-hijack redirects through the Navigation API. This covers the case where a click lands inside a player iframe and an ad script in the parent notices through `blur`.
  - Blocks forced redirects started by third-party scripts.
  - Hides invisible click-jacking overlays before the click lands.
  - If an ad cancels your link click to substitute its own popup, Bastion blocks the ad and opens the link you clicked.
- **Safety net:** the background worker closes any new tab that reaches one of 2.7k known popup ad hosts.
- **YouTube:** strips ad payloads from the player response and skips any ad that still plays.

## Maintain
    npm run lists && npm run build   # refresh filter lists, rebuild rulesets
    npm test                         # parser unit test + 30-case popup suite + 13 feature flows
    npm run test:raw                 # same suite, no extension: shows every attack case gets through Chrome's own blocker
    npm run test:sites               # mainstream-site smoke test
    npm run test:live -- <link-page-url> 5

## Filter lists
Network and cosmetic rules are compiled from EasyList and EasyPrivacy (eyeo, GPLv3 / CC BY-SA 3.0), uBlock Origin's lists (GPLv3), Peter Lowe's ad server list and URLhaus (abuse.ch). Run `npm run lists` to fetch the current versions.
