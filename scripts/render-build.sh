#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

cd frontend
node -e "const fs=require('fs'); const p=JSON.parse(fs.readFileSync('package.json','utf8')); delete p.devDependencies['@emergentbase/overlay']; delete p.devDependencies['@emergentbase/visual-edits']; fs.writeFileSync('package.json', JSON.stringify(p));"
rm -f package-lock.json
npm install --no-audit --no-fund --legacy-peer-deps

# schema-utils@4 needs ajv 8 through ajv-keywords and ajv-formats. npm often leaves those on ajv 6.
AJV8=$(node -e "const cands=['node_modules/schema-utils/node_modules/ajv','node_modules/workbox-build/node_modules/ajv','node_modules/ajv-formats/node_modules/ajv']; for (const p of cands) { try { if (require('./'+p+'/package.json').version.startsWith('8.')) { console.log(p); process.exit(0); } } catch {} } process.exit(1)")
mkdir -p node_modules/ajv-keywords/node_modules node_modules/ajv-formats/node_modules
rm -rf node_modules/ajv-keywords/node_modules/ajv node_modules/ajv-formats/node_modules/ajv
cp -a "$AJV8" node_modules/ajv-keywords/node_modules/ajv
cp -a "$AJV8" node_modules/ajv-formats/node_modules/ajv
node -e "require('schema-utils'); console.log('schema-utils ready')"

DISABLE_ESLINT_PLUGIN=true CI=false npm run build
test -f build/index.html

cd ../backend
pip install -r requirements-prod.txt
