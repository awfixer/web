FROM oven/bun:1.5.0 AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY plugins ./plugins
RUN bun install --frozen-lockfile

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN node scripts/build-plugins.mjs && ./node_modules/.bin/medusa build

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY --from=build /app/plugins ./plugins
RUN npm install --omit=dev --legacy-peer-deps --no-audit --no-fund
COPY --from=build /app/.medusa/server ./
EXPOSE 9000
CMD ["./node_modules/.bin/medusa", "start", "--host", "0.0.0.0", "--port", "9000"]
