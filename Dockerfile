# Durr & Zircon Operations Platform — one image, two roles (web, worker).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time placeholders only: nothing connects to a database during build.
ENV NEXT_TELEMETRY_DISABLED=1 \
    APP_SECRET=0000000000000000000000000000000000000000000000000000000000000000 \
    DATABASE_URL=postgres://build:build@localhost:5432/build
RUN npm run build && npm prune --omit=dev && npm install --no-save tsx dotenv

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN groupadd -r app && useradd -r -g app -d /app app && mkdir -p /app/storage /app/.data && chown app:app /app/storage /app/.data
COPY --from=build --chown=app:app /app/.next ./.next
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build --chown=app:app /app/src ./src
COPY --from=build --chown=app:app /app/scripts ./scripts
COPY --from=build --chown=app:app /app/db ./db
COPY --from=build --chown=app:app /app/ocr ./ocr
USER app
EXPOSE 9100
CMD ["npx", "next", "start", "-p", "9100"]
