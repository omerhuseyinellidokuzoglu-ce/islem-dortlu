FROM node:22-alpine

WORKDIR /app

# Install production server dependencies first for Docker layer caching
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

# Copy static client assets
COPY index.html styles.css engine.js bot.js audio.js tutorial.js online.js app.js ui-render.js ui-online.js privacy.html manifest.json service-worker.js ./
COPY icons/ ./icons/
COPY textures/ ./textures/

# Copy server source
COPY server/http.js server/rooms.js server/server.js ./server/

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8765

USER node
EXPOSE 8765

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O - http://127.0.0.1:${PORT:-8765}/health || exit 1

CMD ["node", "server/server.js"]
