#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
output=${1:-dist}
mkdir -p "$output"
cp site/index.html site/i18n.js site/style.css site/app.js site/mascot.webp \
  site/studio.html site/studio.css site/studio.js site/opportunity.js site/opportunity-model.mjs site/prime8pixels-share.jpg site/sitemap.xml site/robots.txt \
  cloudflare/_headers cloudflare/_routes.json cloudflare/404.html cloudflare/favicon.ico "$output/"
python3 scripts/localize.py "$output"
python3 scripts/check-links.py "$output"
node --check "$output/app.js"
node --check "$output/studio.js"
