# DevVerse

DevVerse is a self-hosted code playground. JavaScript and Python run in a Web Worker in the browser; compiled and server languages run in short-lived, resource-limited Docker containers on your own server. It does not call a third-party code execution API.

## Stack and layout

```text
client/                 React, Vite, Tailwind, Monaco and browser workers
server/src/             Express API, language configuration and Docker runner
server/runners/<lang>/   One prebuilt runner image per server language
server/test/             Security configuration checks and Docker integration cases
docker-compose.yml       API service plus all image build definitions
```

Add a language by adding one config entry in `server/src/languages.ts` and a Dockerfile under `server/runners/<id>/`. Keep the image tag, filename and argument arrays fixed; do not derive commands from submitted text.

## Local development

Requirements: Node.js 20+, npm, Docker Engine/Desktop and Docker Compose v2.

1. Copy `server/.env.example` to `server/.env` and set `ALLOWED_ORIGINS=http://localhost:5173`. Copy `client/.env.example` to `client/.env.local`; it uses `VITE_API_URL=http://localhost:5000/api/v1`.
2. Build runner images: `docker compose build python node java c cpp go rust php ruby bash`.
3. Install JS dependencies from the repository root: `npm install`.
4. Start the API: `npm run dev:server` (the API needs access to the Docker socket and the images built in step 2).
5. In another terminal, start Vite: `npm run dev:client`. Open <http://localhost:5173>.
6. Check `curl http://localhost:5000/health` and `curl http://localhost:5000/api/v1/languages`.
7. Run the configuration checks with `npm test`; run the Docker containment cases with `bash server/test/security-cases.sh` after installing `jq`.

For convenience, `docker compose --profile images build` builds the API and runner images, then `docker compose up -d api` starts only the API service. Runner images are build-only services.

## API

- `GET /health` returns `{ "status": "ok" }`.
- `GET /api/v1/languages` lists language identifiers and versions.
- `POST /api/v1/execute` accepts `{"language":"c","code":"...","stdin":"..."}`. For Java, C and C++, an optional `files` list can add up to 8 safe basename files, for example `{"filename":"helpers.h","code":"..."}`. All source files combined are limited to 100 KB. Responses contain `stdout`, `stderr`, `exitCode`, `timeMs`, and `status` (`success`, `compile_error`, `runtime_error`, `timeout`, or `memory_limit`). JavaScript and Python are browser-only and return a 400 on this route.
- `VITE_API_URL` is the API base including `/api/v1`, with one slash between path segments and no trailing slash. Set it to the deployed API URL in Vercel project environment variables, for example `https://api.example.com/api/v1`.

The API uses strict CORS allowlists, Helmet, JSON body limits, per-IP rate limiting, a bounded FIFO queue, structured Pino logs and graceful shutdown. Keep the backend behind TLS and a reverse proxy; do not expose the Docker socket over TCP.

## Container security

Every job uses a fresh container, a disabled network namespace, 128 MiB memory and swap, 0.5 CPU, 64 PIDs, read-only root, 16 MiB `/tmp`, UID 10001, no capabilities and `no-new-privileges`. Source files are copied to the workspace in that container. Fixed argv arrays are used for compilation and execution; no submitted code is run on the host. Compile commands time out at 10 seconds and program commands at 5 seconds. Containers are force-removed in `finally` paths. Captured stdout/stderr are capped at 64 KiB, and source is capped at 100 KiB.

The Docker daemon is a privileged boundary. Run the API on a dedicated VPS and keep the daemon socket accessible only to the API process. Images are intentionally minimal and should be rebuilt and scanned as part of routine server maintenance. Browser JavaScript runs in a disposable Worker, but browser code still runs on the visitor's device; the browser worker denies common network entry points and is terminated on timeout.

## Security cases

With runner images built and the API listening, install `jq` and run `bash server/test/security-cases.sh`. It submits and asserts:

| Case | Expected containment |
|---|---|
| Infinite loop | Killed at the 5 second run deadline; status `timeout` |
| Memory bomb | Limited to 128 MiB; exits/fails without affecting the host |
| Fork bomb | Limited to 64 PIDs; other host processes stay outside the cgroup |
| Network attempt | Network namespace has no external interface |
| Filesystem write | Root is read-only; only bounded `/tmp` is writable |
| Large output | Output capture stops at 64 KiB |
| Compile error | Returns compiler stderr and `compile_error` |
| Stdin | Supplied bytes are connected to the program's stdin |

The script prints raw JSON for review; resource/network outcomes depend on host kernel and Docker settings. Run it on a disposable Docker host before exposing a deployment.

## VPS deployment

This layout works on an Oracle Cloud VM, Hetzner VPS or DigitalOcean droplet with a current Linux release and Docker Engine. Oracle free-tier shapes can vary; choose enough RAM/disk for image builds (Java, Rust and Go images are larger). For real public workloads, use a VPS with adequate memory rather than building images on the smallest free VM.

1. Provision a Linux VPS, open SSH and HTTP/HTTPS only, install Docker Engine plus the Compose plugin, and add a deploy user to the Docker group (Docker group membership is root-equivalent).
2. Clone the repository on the VPS. Configure `server/.env`: use the exact Vercel frontend origin in `ALLOWED_ORIGINS`, set rate/queue values for the machine, and leave `DOCKER_SOCKET` at `/var/run/docker.sock`.
3. Build images on the host: `docker compose build python node java c cpp go rust php ruby bash`.
4. Install server dependencies/build it (`cd server && npm install && npm run build`). Run the API with Compose or a process manager. To use Compose alone, create a production compose override exposing API port only on loopback, set `restart: unless-stopped`, mount the Docker socket and preserve the prebuilt image tags. To use PM2, run `pm2 start dist/src/index.js --name devverse-api` from `server/` and configure PM2 startup; ensure its process can reach the Docker socket.
5. Point an Nginx virtual host at `127.0.0.1:5000`, proxy `/` with HTTP/1.1 and forward `Host`, `X-Real-IP`, and `X-Forwarded-For`. Configure `trust proxy` only for the known reverse proxy hop if rate limiting should use client addresses.
6. Install Certbot and obtain a free Let's Encrypt certificate (`certbot --nginx -d api.example.com`). Set `ALLOWED_ORIGINS` to the Vercel site origin and add `VITE_API_URL=https://api.example.com/api/v1` to Vercel, then redeploy the client.
7. Verify health, CORS from the deployed frontend, normal input/output, and each case in `server/test/security-cases.sh`. Set up image updates, OS security updates, log rotation and monitoring.

Do not put the Docker socket behind Nginx or expose it publicly. The frontend can be hosted on Vercel; the backend and all server-mode execution remain on your VPS.
