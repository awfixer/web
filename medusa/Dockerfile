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
# Runtime deps install from the same lockfile as the deps/build stages: a
# bare `npm install` would re-resolve ^ ranges and could ship different
# transitive versions than the code was built against. The built plugins
# land before the install because bun copies file: deps into node_modules.
COPY --from=deps /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./
COPY --from=build /app/plugins ./plugins
RUN bun install --frozen-lockfile --production
COPY --from=build /app/.medusa/server ./
EXPOSE 9000
CMD ["./node_modules/.bin/medusa", "start", "--host", "0.0.0.0", "--port", "9000"]
