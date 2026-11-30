# One image: the React app and the API on the same host, so /api and OAuth callbacks share the public URL.
FROM node:22-bookworm-slim AS web

WORKDIR /src/frontend
COPY frontend/package.json frontend/.npmrc ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
ENV DISABLE_EMERGENT_OVERLAY=true
ENV DISABLE_ESLINT_PLUGIN=true
ENV CI=false
RUN npm run build && test -f build/index.html

FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends libjq1 \
  && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend /app/backend
COPY --from=web /src/frontend/build /app/frontend/build

WORKDIR /app/backend
EXPOSE 10000
CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-10000}"]
