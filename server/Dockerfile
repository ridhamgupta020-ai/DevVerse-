FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install
COPY src ./src
RUN npm run build && npm prune --omit=dev
EXPOSE 3001
CMD ["node","dist/src/index.js"]
