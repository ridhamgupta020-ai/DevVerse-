FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
COPY server/tsconfig.json ./server/tsconfig.json
RUN npm ci --workspace server --include-workspace-root=false
COPY server/src ./server/src
RUN npm --workspace server run build && npm prune --omit=dev --workspace server

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/server/package.json ./server/package.json
COPY --from=build --chown=node:node /app/server/node_modules ./server/node_modules
COPY --from=build --chown=node:node /app/server/dist ./server/dist
USER node
EXPOSE 5000
CMD ["node", "server/dist/index.js"]
