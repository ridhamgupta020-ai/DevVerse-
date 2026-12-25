# DevVerse

DevVerse is a browser coding workspace with a Python API and a self-hosted compiler worker. The repository now uses an NsJail integration path and supports C, C++, Java, Python, and JavaScript in the worker. The browser uses Monaco when its CDN loader is available and keeps a local textarea fallback.

## Current implementation status

Working in this checkout:

- Static responsive frontend, language starters, per-language local drafts, stdin, one custom test case, run history, theme/font controls, source download, and compile/runtime diagnostics.
- Monaco integration with editor language modes and basic completion when the CDN is reachable.
- Python API input validation, bounded requests, concurrency slots, CORS checks, and fail-closed execution when NsJail is not installed/configured.
- Worker compiler/interpreter commands for C17, C++20, Java, Python 3, and Node.js.
- Initial PostgreSQL schema with account-level RLS policies in `supabase/migrations/`.

Not implemented or not verified here: Supabase Auth UI/session integration, project/file CRUD, Supabase Storage integration, share links, authenticated API tokens, WebSocket interactive stdin/stop, job queue persistence, genuine GDB debugger, multi-file projects, challenge/admin/analytics UI, complete rate limiting, and live deployment. Execution requests currently use one bounded HTTP request with stdin supplied before launch. Monaco is loaded from a pinned CDN URL, so offline deployments use the textarea fallback.

## Local development

```sh
python3 server.py --port 8080
```

Open http://127.0.0.1:8080. On macOS this serves the UI and API validation, but execution stays disabled because the backend requires Linux NsJail. There is no host execution fallback and no Docker dependency.

## Linux execution host

Use a dedicated Linux VM with a kernel that supports NsJail namespaces and cgroups. Review `deploy/nsjail.cfg` against the target distribution and kernel before use. Install NsJail and compiler packages, set `DEVVERSE_NSJAIL` and `DEVVERSE_NSJAIL_CONFIG`, then run the API behind an HTTPS reverse proxy with authentication and rate limiting. `deploy/install-runner.sh` is a starting installation script, not a verified production deployment; it requires review and adaptation to the VPS provider's package names and NsJail config location. The API currently binds to loopback by default.

The profile uses isolated network, mount, PID, IPC, UTS, user and cgroup namespaces, a temporary filesystem, resource limits, and read-only toolchain mounts. NsJail/cgroup behavior and the profile have not been exercised on a Linux host in this environment. Do not expose it publicly until the profile and threat boundary are tested on the target VPS.

## Vercel

Set the Vercel Root Directory to `web`, Framework Preset to Other, Build Command empty, and Output Directory `.`. `web/vercel.json` contains the static output and SPA rewrite. Vercel hosting cannot run the compiler API; configure a separate authenticated HTTPS API origin and update the frontend API base URL before deployment. No Vercel credentials or project target were available, so no deployment was performed.

## Supabase

Apply migrations in `supabase/migrations` to a new Supabase project. The migration enables RLS and scopes user-owned rows to `auth.uid()`. Configure only public project URL and anon key in frontend runtime settings; service-role keys must stay server-side. This checkout does not yet connect the UI or API to Supabase, so the schema is a foundation rather than a completed account feature.

## Verification

```sh
python3 -m unittest discover -s tests -v
python3 -m py_compile server.py runner/execute.py
node --check web/app.js
```

The direct worker tests use fixed trusted fixtures in the development environment to confirm language commands. They do not prove sandbox isolation. Real NsJail integration and debugger verification require the target Linux host. HTTP tests may be skipped where local socket creation is prohibited.
