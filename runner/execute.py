"""Inside the isolated worker. Never run untrusted programs on the host."""
import json
import os
import resource
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

LANGUAGES = {
    "c": ("main.c", ["gcc", "-std=c17", "-O2", "-Wall", "-Wextra", "-fdiagnostics-color=never", "main.c", "-lm", "-o", "program"], ["./program"]),
    "cpp": ("main.cpp", ["g++", "-std=c++20", "-O2", "-Wall", "-Wextra", "-fdiagnostics-color=never", "main.cpp", "-o", "program"], ["./program"]),
    "java": ("Main.java", ["javac", "-encoding", "UTF-8", "Main.java"], ["java", "-Xmx96m", "Main"]),
    "python": ("main.py", None, ["python3", "-I", "-B", "main.py"]),
    "javascript": ("main.js", None, ["node", "--max-old-space-size=96", "main.js"]),
}
MAX_OUTPUT = 32_768

def read_limited(file):
    file.seek(0)
    data = file.read(MAX_OUTPUT + 1)
    return data[:MAX_OUTPUT].decode("utf-8", "replace"), len(data) > MAX_OUTPUT

def limits(compiling):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (24 * 1024 * 1024 if compiling else 1024 * 1024,) * 2)
    resource.setrlimit(resource.RLIMIT_CPU, (10 if compiling else 3, 11 if compiling else 4))
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))

def execute(args, cwd, stdin, timeout, compiling=False):
    start = time.monotonic()
    with tempfile.TemporaryFile() as input_file, tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        input_file.write(stdin.encode("utf-8")); input_file.seek(0)
        process = subprocess.Popen(args, cwd=cwd, stdin=input_file, stdout=out, stderr=err,
                                   start_new_session=True, preexec_fn=lambda: limits(compiling),
                                   env={"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/tmp", "LANG": "C.UTF-8", "TMPDIR": "/tmp"})
        timed_out = False
        try:
            process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
        finally:
            # Also remove surviving children in the original process group.
            try: os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError: pass
            process.wait()
        stdout, a = read_limited(out); stderr, b = read_limited(err)
    if timed_out or process.returncode == -signal.SIGXCPU:
        status = "timeout"
    elif a or b or process.returncode == -signal.SIGXFSZ:
        status = "output_limit"
    elif process.returncode == 0:
        status = "success"
    else:
        status = "compile_error" if compiling else "runtime_error"
    return {"status": status, "stdout": stdout, "stderr": stderr,
            "exit_code": process.returncode, "duration_ms": round((time.monotonic()-start)*1000),
            "truncated": a or b}

def run(payload):
    language = payload["language"]
    code = payload["code"]
    stdin = payload.get("stdin", "")
    name, compile_cmd, run_cmd = LANGUAGES[language]
    with tempfile.TemporaryDirectory(prefix="codeforge-") as path:
        Path(path, name).write_text(code, encoding="utf-8")
        compiler = None
        if compile_cmd:
            compiler = execute(compile_cmd, path, "", 12, True)
            if compiler["status"] != "success":
                return {**compiler, "phase": "compile", "compile_ms": compiler["duration_ms"]}
        result = execute(run_cmd, path, stdin, 4)
        result["phase"] = "run"
        result["compile_ms"] = compiler["duration_ms"] if compiler else 0
        result["compiler_messages"] = compiler["stderr"] if compiler else ""
        return result

def main():
    try:
        payload = json.loads(sys.stdin.read(512_000))
        if payload["language"] not in LANGUAGES or not isinstance(payload["code"], str) or not isinstance(payload.get("stdin", ""), str):
            raise ValueError("Invalid submission")
        print(json.dumps(run(payload)), flush=True)
    except Exception:
        print(json.dumps({"status":"worker_error","stderr":"The execution worker encountered an internal error.","stdout":"","duration_ms":0,"phase":"worker"}), flush=True)

if __name__ == "__main__":
    main()
