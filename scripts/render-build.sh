#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

cd frontend
node -e "const fs=require('fs'); const p=JSON.parse(fs.readFileSync('package.json','utf8')); delete p.devDependencies['@emergentbase/overlay']; delete p.devDependencies['@emergentbase/visual-edits']; fs.writeFileSync('package.json', JSON.stringify(p));"
npm install --no-audit --no-fund --legacy-peer-deps
DISABLE_ESLINT_PLUGIN=true CI=false npm run build
test -f build/index.html

cd ../backend
pip install -r requirements-prod.txt
