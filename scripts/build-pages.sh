#!/usr/bin/env bash
# Assembles the folder that GitHub Pages publishes (_site/).
# The same script is used by the deploy workflow and for local preview,
# so what you see locally is exactly what goes live.
#
# Published layout (SPEC Section 4):
#   /index.html      <- site/index.html (the study site is the home page)
#   /site/...        <- the site's CSS and JS (index.html loads them as ./site/...)
#   /core/...        <- the shared math modules
#   /tests.html      <- browser test page
#   /dashboard/...   <- built React dashboard (dashboard/, Vite)
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf _site
mkdir -p _site

cp site/index.html _site/index.html
cp -r site _site/site
cp -r core _site/core
cp tests.html _site/tests.html
cp -r tests _site/tests

# Build the React dashboard (its data files come from sim/evaluate.mjs, in dashboard/public/data).
(cd dashboard && npm ci && npm run build)
cp -r dashboard/dist _site/dashboard

# Tell GitHub Pages not to run Jekyll (it would hide files starting with _).
touch _site/.nojekyll
echo "Built _site/"
