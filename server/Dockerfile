FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY dist ./dist
USER 10001:10001
EXPOSE 3001
CMD ["node","dist/src/index.js"]
