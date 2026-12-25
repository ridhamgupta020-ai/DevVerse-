FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends gcc g++ libc6-dev python3 nodejs && rm -rf /var/lib/apt/lists/*
COPY execute.py /opt/codeforge/execute.py
RUN chmod 0555 /opt/codeforge/execute.py
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["python3", "-I", "/opt/codeforge/execute.py"]
