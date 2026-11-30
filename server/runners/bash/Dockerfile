FROM bash:5.2
RUN adduser -D -u 10001 runner && mkdir -p /workspace /tmp/build && chown 10001:10001 /workspace /tmp/build
WORKDIR /workspace
USER 10001:10001
