# Halley Desk Renewal Voice: one image for the server and the web app.
# Build from the repository root:  docker build -f deploy/Dockerfile -t halleydesk-renewal-voice .
# (docker compose does this for you: see deploy/docker-compose.yml)

# ---- 1. production dependencies only (these are what the final image carries) ----
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---- 2. build: all dependencies, then the server, the admin tool and the web app ----
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# npm run build       -> dist/            (server, migrations copied to dist/server/db/migrations)
# npm run build:admin -> dist-admin/      (tools/admin.ts as plain JavaScript, so the image needs no tsx)
# npm run build:web   -> src/web/dist/    (the screens, served by the server)
RUN npm run build && npm run build:admin && npm run build:web

# ---- 3. the image that runs ----
FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    APP_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-admin ./dist-admin
# the server looks for the web app at ../../src/web/dist relative to dist/server
COPY --from=build /app/src/web/dist ./src/web/dist

# DATA_DIR holds the audio cache and call recordings (and the built-in database when
# DATABASE_URL is empty). It is a volume so it survives a new image. The "node" user
# (uid 1000) of the base image owns it; a named volume copies this ownership on first use.
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]

USER node
EXPOSE 8080

# /healthz answers while the process runs. /readyz also checks the database.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "dist/server/main.js"]
