"""CodeForge HTTP server: serves the UI and submits each run to a fresh Docker container."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import selectors
import time
import subprocess
import threading
import uuid

ROOT = Path(__file__).resolve().parent
IMAGE = os.environ.get("CODEFORGE_IMAGE", "codeforge-runner:local")
MAX_BODY = 256_000
LANGUAGES = {"c", "cpp", "python", "javascript"}
SLOTS = threading.BoundedSemaphore(2)
STATIC = {"/": ("index.html", "text/html; charset=utf-8"), "/app.css": ("app.css", "text/css; charset=utf-8"), "/app.js": ("app.js", "application/javascript; charset=utf-8")}

def docker_ready():
    if not shutil.which("docker"):
        return False
    try:
        result = subprocess.run(["docker", "image", "inspect", IMAGE], capture_output=True, timeout=5)
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False

def failure(message, status="worker_error"):
    return {"status":status,"stdout":"","stderr":message,"phase":"worker","duration_ms":0,"compile_ms":0}

def validate(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("language"), str) or payload["language"] not in LANGUAGES:
        raise ValueError("Choose a supported language.")
    code, stdin = payload.get("code"), payload.get("stdin", "")
    if not isinstance(code, str) or not code.strip() or len(code.encode("utf-8")) > 64_000:
        raise ValueError("Source code is required and must be at most 64 KB.")
    if not isinstance(stdin, str) or len(stdin.encode("utf-8")) > 32_000:
        raise ValueError("Input must be at most 32 KB.")
    return {"language": payload["language"], "code": code, "stdin": stdin}

def docker_command(name):
    return ["docker", "run", "--rm", "-i", "--name", name, "--pull", "never",
            "--network", "none", "--read-only", "--tmpfs", "/tmp:rw,nosuid,nodev,exec,size=64m,mode=1777",
            "--user", "65534:65534", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--pids-limit", "64", "--memory", "512m", "--memory-swap", "512m", "--cpus", "1",
            "--ulimit", "nofile=64:64", "--ulimit", "core=0:0", "--log-driver", "none", IMAGE]

def bounded_process(args, data):
    """Bound host-side reads even if a hostile worker writes directly to its stdout."""
    process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    deadline = time.monotonic() + 23
    stdout, stderr = bytearray(), bytearray()
    offset = 0
    try:
        with selectors.DefaultSelector() as sel:
            for stream in (process.stdin, process.stdout, process.stderr):
                os.set_blocking(stream.fileno(), False)
            sel.register(process.stdin, selectors.EVENT_WRITE, "input")
            sel.register(process.stdout, selectors.EVENT_READ, "stdout")
            sel.register(process.stderr, selectors.EVENT_READ, "stderr")
            while sel.get_map():
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise subprocess.TimeoutExpired(args, 23)
                for key, _ in sel.select(remaining):
                    stream = key.fileobj
                    if key.data == "input":
                        try: offset += os.write(stream.fileno(), data[offset:offset+16384])
                        except BrokenPipeError: offset = len(data)
                        if offset == len(data):
                            sel.unregister(stream); stream.close()
                    else:
                        chunk = os.read(stream.fileno(), 16384)
                        if not chunk:
                            sel.unregister(stream); stream.close(); continue
                        target = stdout if key.data == "stdout" else stderr
                        target.extend(chunk)
                        if len(stdout)+len(stderr)>1_000_000:
                            raise ValueError("Worker output exceeded host protocol limit")
        remaining = max(0.001, deadline-time.monotonic())
        return process.wait(timeout=remaining), bytes(stdout)
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
        for stream in (process.stdin, process.stdout, process.stderr):
            if not stream.closed: stream.close()

def run_container(payload):
    name = "codeforge-" + uuid.uuid4().hex
    try:
        returncode, stdout = bounded_process(docker_command(name), json.dumps(payload).encode())
        if returncode:
            return failure("Execution container stopped unexpectedly. Check Docker and runner image.")
        result = json.loads(stdout)
        if not isinstance(result, dict) or result.get("status") not in {"success","compile_error","runtime_error","timeout","output_limit","worker_error"}:
            return failure("Invalid worker response.")
        # Only expose bounded fields of the worker response to the client.
        clean = {"status": result["status"]}
        for k in ("stdout", "stderr", "compiler_messages", "phase"):
            value = result.get(k, "")
            clean[k] = value[:65536] if isinstance(value, str) else ""
        for k in ("duration_ms", "compile_ms", "exit_code"):
            value = result.get(k, 0)
            clean[k] = value if isinstance(value, int) and abs(value) < 1000000 else 0
        clean["truncated"] = result.get("truncated") is True
        return clean
    except subprocess.TimeoutExpired:
        return failure("The worker exceeded its overall time limit.", "timeout")
    except (OSError, ValueError):
        return failure("Local worker unavailable or returned invalid output. Check Docker and the worker image.")
    finally:
        try: subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=5)
        except (OSError, subprocess.TimeoutExpired): pass

class Handler(BaseHTTPRequestHandler):
    server_version = "CodeForge/1"
    protocol_version = "HTTP/1.0"

    def send_common_headers(self, status, ctype, length):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()

    def reply(self, status, data):
        body = json.dumps(data).encode()
        self.send_common_headers(status, "application/json; charset=utf-8", len(body))
        self.wfile.write(body)

    def local_host(self):
        host = self.headers.get("Host", "")
        port = self.server.server_address[1]
        return host in {f"127.0.0.1:{port}", f"localhost:{port}"} or (port == 80 and host in {"127.0.0.1", "localhost"})

    def do_GET(self):
        if not self.local_host():
            return self.reply(403, {"error":"Only local requests are allowed."})
        if self.path == "/api/health":
            return self.reply(200, {"ready": docker_ready(), "languages": sorted(LANGUAGES), "engine":"local-docker"})
        if self.path not in STATIC:
            return self.reply(404, {"error":"Not found."})
        name, kind = STATIC[self.path]
        body = (ROOT / "web" / name).read_bytes()
        self.send_common_headers(200, kind, len(body)); self.wfile.write(body)

    def do_POST(self):
        if not self.local_host():
            return self.reply(403, {"error":"Only local requests are allowed."})
        if self.path != "/api/run":
            return self.reply(404, {"error":"Not found."})
        # No cross-origin submissions or form POSTs; the UI is same-origin.
        origin = self.headers.get("Origin")
        expected_origin = "http://" + self.headers.get("Host", "")
        if (origin and origin != expected_origin) or self.headers.get("Sec-Fetch-Site") == "cross-site":
            return self.reply(403, {"error":"Cross-origin execution is not allowed."})
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
            return self.reply(415, {"error":"Expected application/json."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size <= 0 or size > MAX_BODY:
                return self.reply(413, {"error":"Submission too large or empty."})
            self.connection.settimeout(8)
            payload = validate(json.loads(self.rfile.read(size)))
        except (ValueError, UnicodeError, OSError):
            return self.reply(400, {"error":"Invalid submission. Check language, source and input size."})
        if not SLOTS.acquire(blocking=False):
            return self.reply(429, {"error":"Workers are busy. Try again shortly."})
        try:
            if not docker_ready():
                return self.reply(503, failure("Docker or the runner image is not ready. See the setup instructions."))
            return self.reply(200, run_container(payload))
        finally:
            SLOTS.release()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    # Deliberately bind only to loopback for the local prototype.
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"CodeForge: http://127.0.0.1:{args.port}", flush=True)
    print("Worker ready." if docker_ready() else "Worker unavailable: build the runner image first.", flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()

if __name__ == "__main__":
    main()
