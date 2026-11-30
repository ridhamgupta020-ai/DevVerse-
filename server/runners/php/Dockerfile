FROM php:8.4-cli-bookworm
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin runner && mkdir -p /workspace /tmp/build && chown 10001:10001 /workspace /tmp/build
WORKDIR /workspace
USER 10001:10001
