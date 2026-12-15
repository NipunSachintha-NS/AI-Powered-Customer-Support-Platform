# syntax=docker/dockerfile:1

FROM node:24-slim AS base
WORKDIR /app

# Dev tools included: compiles the app, and has the Prisma CLI for `migrate`
FROM base AS build
# Prisma's migration engine needs OpenSSL
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# Scripts would generate the Prisma client, but the schema isn't here yet, so
# that a change to it doesn't install everything again. Only the engine is
# needed now. npm's downloads are kept between builds
RUN --mount=type=cache,target=/root/.npm \
  npm ci --ignore-scripts && npm rebuild @prisma/engines
COPY . .
RUN npm run db:generate && npm run build

# Applies pending migrations, then exits. Runs once per release, before the API starts
FROM build AS migrate
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM base AS production-deps
COPY package.json package-lock.json ./
# No scripts: the only one generates the Prisma client, which is compiled into dist/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts \
  # npm keeps the Prisma CLI, an optional peer of the client: 230 MB that only
  # the migrate image uses
  && cd node_modules && rm -rf prisma @prisma/engines @prisma/studio-core @prisma/dev \
    @electric-sql effect typescript

# The API: compiled code and production dependencies only
FROM base AS api
ENV NODE_ENV=production
# Node looks up host names on these threads, at most half of them at once. With
# the default 4, Redis clients retrying a host that's gone hold up new Postgres
# connections for many seconds
ENV UV_THREADPOOL_SIZE=32
COPY package.json ./
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 4000}/api/health/ready`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/main.js"]
