# DevVerse

DevVerse is a self-hosted online compiler. One production image serves the React editor and `/api/v1` API from the same origin. Every language is sent to your server; no third-party code execution API is used.

## Build and develop

Use Node.js 22 or newer. Install dependencies and build both workspaces from the repository root:

```sh
npm install
npm run build
npm test
```

For local development, copy `server/.env.example` to `server/.env`, set `EXEC_MODE=docker` and start the API and Vite client with `npm run dev`. Vite proxies `/api` to `http://localhost:5001`. `VITE_API_URL` is optional; if unset, the app uses `/api/v1` on its current origin.

## Execution modes

- `EXEC_MODE=docker`: every run gets a fresh Docker container with networking disabled, 128 MiB memory and swap, 0.5 CPU, a 64 PID limit, a read-only root, 16 MiB tmpfs mounts, UID 10001, dropped capabilities and `no-new-privileges`. Compile/runtime deadlines are 10/5 seconds; containers are removed after each run. The server must access `/var/run/docker.sock` and the runner images must be built with `bash deploy/build-runners.sh`.
- `EXEC_MODE=local`: compilers/runtimes are included in the production image. Commands come from fixed argv arrays and use `spawn`, a fresh temporary working directory, a separate `runner` user, minimal child environment, `prlimit`, process-group timeouts, output caps and cleanup. This is **less isolated**: it is not a container per run and it cannot guarantee network isolation on generic Render/Railway hosts. Do not use it for hostile public workloads that require network denial or Docker-grade filesystem isolation. Node/JVM need larger virtual address mappings; their managed heaps are separately capped.

Both modes use `server/src/languages.ts`. Available languages are Python 3.13, JavaScript/Node, Java, C, C++, Go, Rust, TypeScript, PHP, Ruby and Bash. API responses contain `stdout`, `stderr`, `exitCode`, `timeMs` and a status (`success`, `compile_error`, `runtime_error`, `timeout` or `memory_limit`).

## API

- `GET /api/v1/health`
- `GET /live` (process liveness; does not check runner readiness)
- `GET /api/v1/languages`
- `POST /api/v1/execute` with `{"language":"python","code":"print('hello')","stdin":""}`

Code is limited to 100 KB; combined source files are limited to 100 KB and stdin to 64 KB. The API uses Helmet, an origin allowlist, per-IP rate limiting, a bounded execution queue and an optional `ACCESS_KEY`. When configured, the client asks for the key and keeps it only in session storage. CORS is not authentication.

`/api/v1/health` is a readiness check and returns HTTP 503 until runner setup succeeds. `/live` only indicates that the HTTP process is responding. Configure `ALLOWED_ORIGINS` with comma-separated exact origins and set a strong `ACCESS_KEY` before exposing an instance publicly. The current optional key is shared by all users; it is not user identity or per-user quota enforcement.

## Deploy one service

### Render or Railway

Create one web service from the repository root and select the root `Dockerfile`. Set `EXEC_MODE=local`, `NODE_ENV=production`, and the platform-provided `PORT`. Optionally set `ACCESS_KEY`. No `VITE_API_URL` or separate Vercel project is needed; the image serves both editor and API on the same origin. See [deployment instructions](deploy/DEPLOY.md).

Local mode has weaker isolation than Docker mode, as described above. Run the Docker-mode hostile-code checks on a disposable VPS before making the service public.

### VPS with Docker

Set `EXEC_MODE=docker` in `server/.env`, build the language runner images, then start the `app-docker` Compose profile. It mounts the Docker socket, which gives the API root-equivalent authority over the VPS. Follow [deploy/DEPLOY.md](deploy/DEPLOY.md) for Nginx and HTTPS steps.

When the unified deployment is live and verified, delete the old separate Vercel **server** project. The old Vercel client is also no longer the live site; repoint any custom domain to the unified service, verify it, then retire that client project. No Vercel environment variable is needed.

## Verify

Use the curl examples and containment checks in [deploy/TESTING.md](deploy/TESTING.md). Network and hostile-process containment claims apply to Docker mode; local mode cannot provide network namespace isolation on arbitrary hosts.
