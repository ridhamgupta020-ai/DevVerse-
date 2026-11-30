FROM golang:1.23-bookworm
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin runner && mkdir -p /workspace /tmp/build /tmp/gocache && chown -R 10001:10001 /workspace /tmp/build /tmp/gocache
ENV GOCACHE=/tmp/gocache GOPATH=/tmp/gopath GOTOOLCHAIN=local
WORKDIR /workspace
USER 10001:10001
