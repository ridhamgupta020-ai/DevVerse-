"""DevVerse HTTP API. Submitted code runs only inside a configured NsJail."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time
import uuid

ROOT = Path(__file__).resolve().parent
JAIL = os.environ.get("DEVVERSE_NSJAIL", "/usr/sbin/nsjail")
PROFILE = os.environ.get("DEVVERSE_NSJAIL_CONFIG", str(ROOT / "deploy/nsjail.cfg"))
MAX_BODY = 256_000
LANGUAGES = {"c", "cpp", "java", "python", "javascript"}
SLOTS = threading.BoundedSemaphore(2)
STATIC = {"/": ("index.html", "text/html; charset=utf-8"), "/app.css": ("app.css", "text/css; charset=utf-8"), "/app.js": ("app.js", "application/javascript; charset=utf-8")}

def sandbox_ready():
    return os.name == "posix" and shutil.which(JAIL) is not None and Path(PROFILE).is_file()

def failure(message, status="worker_error"):
    return {"status": status, "stdout": "", "stderr": message, "phase": "worker", "duration_ms": 0, "compile_ms": 0}

def validate(payload):
    if not isinstance(payload, dict) or payload.get("language") not in LANGUAGES:
        raise ValueError("Choose a supported language.")
    code, stdin = payload.get("code"), payload.get("stdin", "")
    if not isinstance(code, str) or not code.strip() or len(code.encode()) > 64_000:
        raise ValueError("Source code is required and must be at most 64 KB.")
    if not isinstance(stdin, str) or len(stdin.encode()) > 32_000:
        raise ValueError("Input must be at most 32 KB.")
    return {"language": payload["language"], "code": code, "stdin": stdin}

def run_sandbox(payload):
    """NsJail launches the worker in a new mount, PID, IPC and network namespace."""
    if not sandbox_ready():
        return failure("NsJail is unavailable or its profile is missing. Execution is disabled.")
    data = json.dumps(payload).encode()
    start = time.monotonic()
    try:
        result = subprocess.run([JAIL, "--config", PROFILE, "--", "python3", "-I", "/opt/devverse/execute.py"],
                                input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                timeout=28, check=False, cwd="/", env={"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"})
        if result.returncode != 0:
            return failure("NsJail rejected or terminated the execution request.")
        response = json.loads(result.stdout[:1_000_000])
        if not isinstance(response, dict) or response.get("status") not in {"success", "compile_error", "runtime_error", "timeout", "output_limit", "worker_error"}:
            return failure("Invalid worker response.")
        clean = {"status": response["status"]}
        for key in ("stdout", "stderr", "compiler_messages", "phase"):
            value = response.get(key, "")
            clean[key] = value[:65536] if isinstance(value, str) else ""
        for key in ("duration_ms", "compile_ms", "exit_code"):
            value = response.get(key, 0)
            clean[key] = value if isinstance(value, int) and abs(value) < 1_000_000 else 0
        clean["truncated"] = response.get("truncated") is True
        clean["memory_kb"] = 0
        return clean
    except (subprocess.TimeoutExpired, OSError, ValueError):
        return failure("NsJail worker failed or exceeded its overall time limit.", "timeout")

class Handler(BaseHTTPRequestHandler):
    server_version = "DevVerse/1"
    protocol_version = "HTTP/1.0"
    def reply(self, status, data, kind="application/json; charset=utf-8"):
        body = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(status); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store"); self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY"); self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data:; connect-src 'self' wss: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        if self.path == "/api/health": return self.reply(200, {"ready": sandbox_ready(), "languages": sorted(LANGUAGES), "engine": "nsjail"})
        entry = STATIC.get(self.path)
        if not entry: return self.reply(404, {"error": "Not found."})
        name, kind = entry
        return self.reply(200, (ROOT / "web" / name).read_bytes(), kind)
    def do_POST(self):
        if self.path != "/api/run": return self.reply(404, {"error": "Not found."})
        if self.headers.get("Sec-Fetch-Site") == "cross-site": return self.reply(403, {"error": "Cross-origin request rejected."})
        origin = self.headers.get("Origin")
        if origin and origin != f"https://{self.headers.get('Host')}" and origin != f"http://{self.headers.get('Host')}":
            return self.reply(403, {"error": "Cross-origin request rejected."})
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json": return self.reply(415, {"error": "Expected application/json."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BODY: return self.reply(413, {"error": "Submission too large or empty."})
            self.connection.settimeout(8); payload = validate(json.loads(self.rfile.read(size)))
        except (ValueError, UnicodeError, OSError): return self.reply(400, {"error": "Invalid submission."})
        if not SLOTS.acquire(False): return self.reply(429, {"error": "Workers are busy. Try shortly."})
        try:
            if not sandbox_ready(): return self.reply(503, failure("NsJail is not configured; execution is fail-closed."))
            return self.reply(200, run_sandbox(payload))
        finally: SLOTS.release()

def main():
    parser = argparse.ArgumentParser(); parser.add_argument("--port", type=int, default=8080); parser.add_argument("--host", default="127.0.0.1"); args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"DevVerse: http://{args.host}:{args.port} | NsJail {'ready' if sandbox_ready() else 'unavailable (fail-closed)'}", flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
if __name__ == "__main__": main()
