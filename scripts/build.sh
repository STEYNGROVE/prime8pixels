#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
output=${1:-dist}
mkdir -p "$output"
cp site/index.html site/style.css site/app.js site/mascot.webp \
  site/prime8pixels-share.jpg site/sitemap.xml site/robots.txt \
  cloudflare/_headers cloudflare/404.html cloudflare/favicon.ico "$output/"
python3 scripts/check-links.py "$output"
node --check "$output/app.js"
