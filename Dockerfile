# One image: the React app and the API on the same host.
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip python3-venv \
  && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:${PATH}" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
COPY backend/requirements-prod.txt /app/backend/requirements-prod.txt
RUN pip install --no-cache-dir -r /app/backend/requirements-prod.txt

WORKDIR /app/frontend
COPY frontend/package.json frontend/.npmrc /app/frontend/
RUN node -e "const fs=require('fs'); const p=JSON.parse(fs.readFileSync('package.json','utf8')); delete p.devDependencies['@emergentbase/overlay']; delete p.devDependencies['@emergentbase/visual-edits']; fs.writeFileSync('package.json', JSON.stringify(p));" \
  && npm install --no-audit --no-fund --legacy-peer-deps
COPY frontend/ /app/frontend/
ENV DISABLE_EMERGENT_OVERLAY=true \
    DISABLE_ESLINT_PLUGIN=true \
    CI=false
RUN npm run build && test -f build/index.html

COPY backend /app/backend
RUN chmod +x /app/backend/start.sh
WORKDIR /app/backend
EXPOSE 10000
CMD ["/app/backend/start.sh"]
