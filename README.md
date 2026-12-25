# CodeForge — self-hosted local code studio

CodeForge is an actual local web compiler, not a third-party compiler API wrapper. The browser talks to a Python HTTP server on the same machine. The server launches a new Docker container with GCC, G++, Python or Node.js for each submission.

## Quick start (macOS / Linux)

Requirements: Python 3.10+ and Docker Desktop (macOS) or Docker Engine (Linux). Windows users can use WSL2 with Docker Desktop integration.

1. Extract the ZIP and open a terminal in the extracted `CodeForge` directory.
2. Start Docker and wait for the engine to be ready.
3. Run:

   ```bash
   bash start.sh
   ```

4. Open **http://127.0.0.1:8080** in your browser.

First launch downloads the Debian base image and installs the compiler packages inside the image. Internet is required for this initial build only. Subsequent launches use the existing local image. No third-party execution API, API key, database, or paid account is needed. Every user program runs locally with container networking disabled.

To use a different port: `bash start.sh --port 8090`.
To rebuild the runner after changing it: `docker build -t codeforge-runner:local runner`.
To launch after building: `python3 server.py`.
Press Ctrl+C in the terminal to stop serving.

## Supported languages

| Language | Local engine | Source |
|---|---|---|
| C | GCC, C17 | main.c |
| C++ | G++, C++20 | main.cpp |
| Python | Python 3 | main.py |
| JavaScript | Node.js | main.js |

The UI includes per-language saved drafts, lightweight syntax highlighting, line numbers, indentation, custom stdin, starter snippets, a single custom test case with expected output, compiler/runtime diagnostics, output and execution timing, history of the 15 latest runs, dark/light theme, source download and keyboard shortcuts. Test comparison normalizes CRLF and ignores trailing whitespace at the end of the entire output. Drafts, input and run history are stored in the browser's local storage; no account is required.

## Try it

Select C and press **Run code** for Hello World. Choose **Read two numbers** and put `3 5` into Input. Output should be `8`. To test the same code, open Test cases, enter `3 5` in Test input and `8` in Expected output, then click Run test case.

Python and JavaScript run in local interpreters; C/C++ compile to native executables first. No interactive terminal or multi-file projects in this version. Input is submitted once as stdin; prompts that need live interaction are not supported.

## Architecture

```
Browser (HTML / CSS / JS)
         | same-origin HTTP, localhost
         v
Python standard-library server
         | Docker CLI (no external execution API)
         v
Fresh isolated container
    compile -> run -> return bounded result
         | container removed
         v
Browser console
```

The API is internal to your own application: `GET /api/health` and `POST /api/run`, JSON request with `language`, `code`, and optional `stdin`. An HTTP API is necessary for the web browser to communicate with the self-hosted server, but it never sends programs to a third-party compiler service.

## Resource controls and limitations

- Runs use a fresh non-root container, read-only root filesystem, temporary /tmp, no host volume mounts, no network, no added capabilities, no-new-privileges, bounded processes, one CPU and 512 MB memory/swap.
- Compilation wall timeout 12 seconds, execution wall timeout 4 seconds; CPU limits also apply. The request-level worker timeout is 23 seconds, plus cleanup.
- Source limited to 64 KB, stdin to 32 KB, stdout/stderr displayed up to 32 KB each; host protocol output also bounded.
- Two concurrent runs maximum; further submissions receive HTTP 429.
- The server intentionally binds only to loopback. It rejects cross-origin execution and unexpected Host values. No unsafe direct-host fallback.
- Docker is an isolation layer, not a complete hostile multi-tenant security boundary. Use a dedicated host/VM or hardened sandbox runtime, rootless Docker where appropriate, authenticated access, rate limiting, monitoring, patch management and security review before exposing this to other people or the public. Do not simply expose the local port to the internet. Anyone with access to the local web app can execute submitted code in containers.

## Verification

Run `python3 -m unittest discover -s tests -v`. The test suite exercises trusted sample programs directly against the worker logic and tests HTTP validation and the Docker configuration with mocks. It does **not** run arbitrary submissions on the host. The separate `tests/docker_smoke.py` script checks real Docker execution after the image is built:

```bash
python3 tests/docker_smoke.py
```

The 17 unit tests passed during development. JavaScript syntax and Python source checks passed. The development environment used to create this ZIP did not have Docker installed, so image build, container launch and full isolation behavior could not be verified here. Browser automation could not launch its Chromium executable, so visual and interactive browser QA remains unverified. The Docker smoke test is included for your machine.

## Files

- `server.py` — local HTTP server and Docker orchestration
- `runner/Dockerfile`, `runner/execute.py` — real local compile and run engine
- `web/` — responsive coding interface
- `start.sh` — build-on-first-run launcher
- `tests/` — unit tests and Docker smoke checks
