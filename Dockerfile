FROM node:22-bookworm-slim AS node-runtime

FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci
COPY client ./client
COPY server/src ./server/src
COPY server/tsconfig.json ./server/tsconfig.json
RUN npm run build

FROM python:3.13-slim-bookworm AS runtime
ENV NODE_ENV=production PORT=5000 DEVVERSE_TEMP_DIR=/var/lib/devverse-work
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc g++ default-jdk golang-go rustc cargo php-cli ruby-full sudo util-linux procps passwd \
    ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/bin/npm /usr/local/bin/npm
COPY --from=node-runtime /usr/local/bin/npx /usr/local/bin/npx
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
COPY --from=build /repo/node_modules/typescript /usr/local/lib/node_modules/typescript
RUN ln -sf ../lib/node_modules/typescript/bin/tsc /usr/local/bin/tsc \
    && tsc --version
RUN groupadd --gid 1001 runner \
    && useradd --uid 1001 --gid runner --home-dir /home/runner --create-home --shell /usr/sbin/nologin runner \
    && useradd --uid 1000 --create-home --shell /usr/sbin/nologin app \
    && install -d -o app -g runner -m 2711 /var/lib/devverse-work \
    && printf 'app ALL=(runner) NOPASSWD: /usr/bin/prlimit, /usr/bin/pkill\n' > /etc/sudoers.d/devverse-runner \
    && chmod 0440 /etc/sudoers.d/devverse-runner \
    && visudo -cf /etc/sudoers.d/devverse-runner
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /repo/server/dist ./dist
COPY --from=build /repo/client/dist /app/client/dist
USER app
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
