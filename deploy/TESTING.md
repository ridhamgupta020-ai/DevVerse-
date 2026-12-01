# Single-origin API smoke tests

Set the URL of the unified app (not `/api/v1`):

```sh
export BASE_URL="https://your-app.example.com"
```

Health response should be HTTP 200 and `{"status":"ok"}`:

```sh
curl -i "$BASE_URL/api/v1/health"
```

If `ACCESS_KEY` is set, add `-H "X-API-Key: $ACCESS_KEY"` to execute requests. Test normal runs:

```sh
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"python","code":"print(\"Hello from Python\")"}'
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"javascript","code":"console.log(\"Hello from JavaScript\")"}'
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"java","code":"class Main { public static void main(String[] args) { System.out.println(\"Hello from Java\"); } }"}'
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"c","code":"#include <stdio.h>\nint main(void){puts(\"Hello from C\");return 0;}"}'
```

Each should return `status: success` and the greeting in `stdout`. The UI sends every language to `/api/v1/execute` on the current origin.

Run these on a disposable **Docker-mode** host and one at a time:

```sh
# Invalid C should return compile_error.
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"c","code":"not valid C"}'

# Infinite loop should return timeout (5 second run deadline).
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"bash","code":"while :; do :; done"}'

# Memory allocation should be stopped by the runtime's memory limit.
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"typescript","code":"const a: Uint8Array[]=[]; while(true) a.push(new Uint8Array(1024*1024));"}'

# Fork bomb should stay within the container's PID limit.
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"bash","code":":(){ :|:& }; :"}'

# Network fetch should print BLOCKED in Docker mode (network namespace is disabled).
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"javascript","code":"fetch(\"https://example.com\").then(r=>console.log(\"REACHED\",r.status)).catch(()=>console.log(\"BLOCKED\"))"}'

# Writes outside the runner's writable tmpfs should fail in Docker mode.
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"bash","code":"echo bad > /etc/devverse-test"}'

# Output should be truncated at 64 KB.
curl -sS "$BASE_URL/api/v1/execute" -H 'Content-Type: application/json' -d '{"language":"bash","code":"yes x | head -c 100000"}'
```

Do not run hostile payloads directly on the host. **Local mode cannot contain network calls** on generic hosts and has weaker filesystem isolation; do not use it for untrusted public execution when those boundaries are required. The same code samples are useful as smoke tests, but network/file containment must be tested in Docker mode.
