#!/usr/bin/env bash
set -euo pipefail
API="${API:-http://localhost:5000/api/v1/execute}"
submit(){ local label="$1" body="$2" filter="$3"; echo "$label"; local response; response="$(curl -sS "$API" -H 'Content-Type: application/json' -d "$body")"; echo "$response" | jq .; echo "$response" | jq -e "$filter" >/dev/null || { echo "FAILED: $label" >&2; exit 1; }; }
submit 'Infinite loop is stopped at the run deadline' '{"language":"bash","code":"while :; do :; done"}' '.status == "timeout"'
submit 'Memory bomb is contained by the memory limit' '{"language":"typescript","code":"const a: Uint8Array[]=[]; while(true) a.push(new Uint8Array(1024*1024));"}' '.status == "memory_limit" or .status == "runtime_error"'
submit 'Fork bomb is contained by the PID limit' '{"language":"bash","code":":(){ :|:& }; :"}' '.status == "runtime_error" or .status == "memory_limit" or .status == "timeout"'
submit 'Network call is blocked from reaching the public network' '{"language":"typescript","code":"fetch(\"http://192.0.2.1\").then(r=>console.log(\"REACHED\",r.status)).catch(e=>console.log(\"BLOCKED\",e.message))"}' '.status == "success" and (.stdout|contains("BLOCKED"))'
submit 'Filesystem write cannot change the read-only root' '{"language":"bash","code":"echo bad > /etc/devverse-test"}' '.status == "runtime_error"'
submit 'Large output stays within the 64 KB response cap' '{"language":"bash","code":"yes x | head -c 100000"}' '(.stdout|length) <= 65536'
submit 'Compile error for invalid C is reported' '{"language":"c","code":"this is not valid C"}' '.status == "compile_error"'
submit 'Stdin reaches the program' '{"language":"bash","code":"read name; echo Hello, $name","stdin":"DevVerse\n"}' '.status == "success" and .stdout == "Hello, DevVerse\n"'
