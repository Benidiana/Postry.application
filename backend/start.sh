#!/bin/sh
set -eu
if [ -n "${MONGO_URL:-}" ]; then mongo=set; else mongo=missing; fi
if [ -n "${TOKEN_ENCRYPTION_KEY:-}" ]; then token=set; else token=missing; fi
echo "postry starting: mongo=${mongo} token=${token} port=${PORT:-10000}"
exec python -m uvicorn server:app --host 0.0.0.0 --port "${PORT:-10000}"
