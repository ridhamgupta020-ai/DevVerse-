FROM rust:1.83-slim-bookworm
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin runner && mkdir -p /workspace /tmp/build /tmp/cargo && chown -R 10001:10001 /workspace /tmp/build /tmp/cargo
ENV CARGO_HOME=/tmp/cargo
WORKDIR /workspace
USER 10001:10001
