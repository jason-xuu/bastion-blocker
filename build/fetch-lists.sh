#!/bin/bash
# Refresh upstream filter lists into build/lists/. Then: npm run build
set -e
mkdir -p lists
while read n u; do curl -sfL --max-time 90 -o "lists/$n.txt" "$u" & done <<LISTS
easylist https://easylist.to/easylist/easylist.txt
easyprivacy https://easylist.to/easylist/easyprivacy.txt
ubo-filters https://ublockorigin.github.io/uAssets/filters/filters.txt
ubo-badware https://ublockorigin.github.io/uAssets/filters/badware.txt
ubo-privacy https://ublockorigin.github.io/uAssets/filters/privacy.txt
ubo-unbreak https://ublockorigin.github.io/uAssets/filters/unbreak.txt
peterlowe https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext
cookies https://secure.fanboy.co.nz/fanboy-cookiemonster.txt
annoyances https://secure.fanboy.co.nz/fanboy-annoyance.txt
urlhaus https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-ag-online.txt
LISTS
wait
wc -l lists/*.txt | tail -1
