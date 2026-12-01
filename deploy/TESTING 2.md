# Deployed API smoke and containment checks

Set the deployed API base URL (without a trailing slash):

```sh
export API_BASE="https://api.YOUR_DOMAIN/api/v1"
```

Health should return HTTP 200 and `{"status":"ok"}`:

```sh
curl -i "$API_BASE/health"
```

Run hello world examples:

```sh
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"python","code":"print(\"Hello from Python\")"}'
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"javascript","code":"console.log(\"Hello from JavaScript\")"}'
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"java","code":"class Main { public static void main(String[] args) { System.out.println(\"Hello from Java\"); } }"}'
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"c","code":"#include <stdio.h>\u000aint main(void){puts(\"Hello from C\");return 0;}"}'
```

Each response should report `"status":"success"` and the corresponding greeting in `stdout`.

Containment checks (these intentionally exercise resource limits; run them one at a time on your own VPS):

```sh
# Compile error -> status compile_error
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"c","code":"not valid C"}'

# Infinite loop -> status timeout (runtime limit is 5 seconds)
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"bash","code":"while :; do :; done"}'

# Fork bomb -> constrained by pids-limit 64; expect contained failure/timeout
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"bash","code":":(){ :|:& }; :"}'

# Memory bomb -> cgroup memory limit 128 MiB; expect memory_limit or runtime_error
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"typescript","code":"const a: Uint8Array[]=[]; while(true) a.push(new Uint8Array(1024*1024));"}'

# Network -> should print BLOCKED; runner NetworkMode is none
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"javascript","code":"fetch(\"https://example.com\").then(r=>console.log(\"REACHED\",r.status)).catch(()=>console.log(\"BLOCKED\"))"}'

# Write outside tmpfs -> expected runtime_error; /etc is on read-only root
curl -sS "$API_BASE/execute" -H 'Content-Type: application/json' -d '{"language":"bash","code":"echo bad > /etc/devverse-test"}'
```

Never run test payloads outside the isolated runner containers.
