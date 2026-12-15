#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
output=${1:-dist}
mkdir -p "$output"
cp site/index.html site/i18n.js site/style.css site/app.js site/pricing.mjs site/mascot.webp \
  site/studio.html site/studio.css site/studio.js site/opportunity.js site/opportunity-model.mjs site/prime8pixels-share.jpg site/sitemap.xml site/robots.txt \
  site/modules.html site/demos.html site/demos.mjs site/demos-page.js site/factory.html site/factory.js site/factory-model.mjs site/command.html site/command.js site/website-vault.js site/business-fact-editor.js site/service-admin.js site/regions.html site/launch.css \
  site/pwa.js site/sw.js site/manifest.webmanifest site/app-icon-192.png site/app-icon-512.png \
  cloudflare/_headers cloudflare/_routes.json cloudflare/404.html cloudflare/favicon.ico "$output/"
node --input-type=module -e 'import {packageStyles} from "./functions/lib/website-package.mjs"; process.stdout.write(packageStyles)' > "$output/website-package.css"
{
  printf '/*\n'
  cat node_modules/@simplewebauthn/browser/LICENSE.md
  printf '\n*/\n'
  cat node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js
} > "$output/webauthn.js"
cp site/owner-browser.js site/owner-login.js "$output/"
cp site/google5d8c510e9d1c9000.html "$output/"
python3 scripts/localize.py "$output"
python3 scripts/check-links.py "$output"
node --check "$output/app.js"
node --check "$output/studio.js"
