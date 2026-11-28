#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/build.sh cloudflare-dist
