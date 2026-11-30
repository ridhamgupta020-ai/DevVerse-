FROM node:22-bookworm-slim
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin runner && mkdir -p /workspace /tmp/build && chown 10001:10001 /workspace /tmp/build
RUN npm install --global typescript@5.7.2
WORKDIR /workspace
USER 10001:10001
