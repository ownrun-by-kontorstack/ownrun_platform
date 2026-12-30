# Zwei Bilder: der Server von Ownrun und die Werkstatt, in der Fremdes läuft. Die Werkstatt enthält nichts vom Server.
FROM node:24-slim AS basis
LABEL org.opencontainers.image.source=https://github.com/ownrun-by-kontorstack/ownrun_platform
WORKDIR /ownrun
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY grundgeruest ./grundgeruest

FROM basis AS werkstatt
ENV PLAYWRIGHT_BROWSERS_PATH=/browser
RUN npx playwright install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
COPY werkstatt ./werkstatt
# Startet als root, damit gebaute Apps und der Browser je einen eigenen Nutzer ohne Rechte bekommen (werkstatt/start.js).
CMD ["node", "werkstatt/lauf.js"]

FROM basis AS server
RUN rm -rf node_modules/@anthropic-ai/claude-agent-sdk* node_modules/playwright*
COPY plattform ./plattform
USER node
# --liftoff-only halbiert den Speicherbedarf der Datenbank.
CMD ["node", "--liftoff-only", "plattform/server.js"]
