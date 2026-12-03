# Bastion

I don't want to pay for a bunch of sports subscriptions, so I watch games on stream sites. The problem is those sites are covered in ads. You click play and a new tab opens, or your whole tab gets sent to some random .qpon site, or there's an invisible box over the player that eats your clicks.

I tried Adblock Plus and Poper Blocker and stuff still got through. The ad domains on those sites change too fast for the filter lists, and neither one did much about redirects or tab-unders.

So I made my own. I've been using it for a while now and it works pretty well, so I'm making it public for anyone who wants it.

## How to install

It's not on the Chrome Web Store, so you have to load it yourself:

1. Download the repo (Code > Download ZIP) and unzip it
2. Go to chrome://extensions and turn on Developer mode in the top right
3. Click Load unpacked and pick the ext folder

## What it does

It blocks regular ads and trackers with about 215k rules from EasyList, EasyPrivacy, uBlock Origin's lists, Peter Lowe's list and URLhaus. It also hides ad elements on the page, and you can right-click anything to block it yourself.

The popup blocking is the part I actually cared about. Most of these ad scripts listen for any click on the page and open a popup off of it. Bastion checks what you really clicked, so links and buttons still work, but a click that only hit the page, an invisible overlay or a timer doesn't open anything.

It also blocks tab-unders and redirects, including the one where you click inside the video player and the page behind it sends your tab somewhere else. If an ad cancels your link to open its own popup, Bastion blocks the ad and opens your link. If something still drags your tab to a sketchy site, it sends you back to the page you were on and blocks that site from then on.

On YouTube it strips the ads out of the player and skips any that still show up.

When it blocks a popup you'll see a small message where you can open it anyway or allow popups on that site.

## Dev stuff

If you want to mess with the code:

    npm install
    npm run lists && npm run build   # grab fresh filter lists and rebuild the rules
    npm test                         # unit tests + popup attack suite + UI flows + worker restart
    npm run test:raw                 # same attack suite with no extension, to see how much gets through Chrome by itself
    npm run test:sites               # make sure big normal sites don't break
    npm run test:yt                  # live YouTube check

If a site still gets popups through, open an issue with the link.

## License

GPL-3.0, so you can use it and change it however you want, but if you share your version it has to stay open source.

The filter lists come from EasyList and EasyPrivacy (eyeo, GPLv3 / CC BY-SA 3.0), uBlock Origin (GPLv3), Peter Lowe's ad server list and URLhaus (abuse.ch). Thanks to everyone who maintains those.
