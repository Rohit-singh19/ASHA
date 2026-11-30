# syntax=docker/dockerfile:1

# ---- Build: install, build the web app, bundle the server and the workspace packages into one file ----
FROM node:22-alpine AS build
WORKDIR /app

# Copy manifests first so `npm ci` is cached until a dependency changes.
COPY package.json package-lock.json ./
COPY packages/config/package.json packages/config/
COPY packages/design-tokens/package.json packages/design-tokens/
COPY packages/domain/package.json packages/domain/
COPY packages/i18n/package.json packages/i18n/
COPY packages/voice-core/package.json packages/voice-core/
COPY packages/api-client/package.json packages/api-client/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# Retry flaky networks and keep downloaded packages between attempts (BuildKit cache mount).
RUN --mount=type=cache,target=/root/.npm     npm config set fetch-retries 6     && npm config set fetch-retry-mintimeout 5000     && npm config set fetch-timeout 180000     && npm ci

COPY packages packages
COPY apps/server apps/server
COPY apps/web apps/web
# The web app (typechecked, then bundled; the Silero VAD files are copied in) and the server bundle.
RUN npm run build

# ---- Runtime: a slim image with the bundle and the SQL migrations, nothing else ----
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    MIGRATIONS_DIR=/app/drizzle \
    WEB_DIR=/app/web

COPY --from=build /app/apps/server/dist/server.mjs ./server.mjs
COPY --from=build /app/apps/server/drizzle ./drizzle

# The built web app, served by the server from WEB_DIR on the same port as the API.
COPY --from=build /app/apps/web/dist ./web

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.mjs"]
