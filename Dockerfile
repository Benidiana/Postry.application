# One image: the React app and the API on the same host, so /api and OAuth callbacks share the public URL.
FROM node:22-bookworm-slim AS web

WORKDIR /src/frontend
COPY frontend/package.json frontend/.npmrc ./
# The overlay packages are only for the local dev server and are hosted outside npm.
RUN npm pkg delete \
      devDependencies.@emergentbase/overlay \
      devDependencies.@emergentbase/visual-edits \
 && npm install --no-audit --no-fund
COPY frontend/ ./
ENV DISABLE_EMERGENT_OVERLAY=true \
    DISABLE_ESLINT_PLUGIN=true \
    CI=false \
    NODE_OPTIONS=--max-old-space-size=2048
RUN npm run build && test -f build/index.html

FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
COPY backend/requirements-prod.txt /app/backend/requirements-prod.txt
RUN pip install --no-cache-dir -r /app/backend/requirements-prod.txt

COPY backend /app/backend
COPY --from=web /src/frontend/build /app/frontend/build

WORKDIR /app/backend
EXPOSE 10000
CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-10000}"]
