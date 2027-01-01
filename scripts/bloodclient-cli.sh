#!/usr/bin/env bash
# Blood Client unified CLI entrypoint.
#
# Supports standalone local operation and Docker container execution:
#   bloodclient verify      Headless P2P slot/shred/Ed25519/PoH verification telemetry
#   bloodclient replay      Blood sBPF VM replay runner or test suite
#   bloodclient state       Start the database and its RPC (state/)
#   bloodclient bench       Reproducible RPC & REST latency benchmark
#   bloodclient amm-verify  Verify byte-reproducible mainnet Blood AMM sBPF v3 ELF
#   bloodclient status      Live summary of /state/health, /live, /schedule

set -euo pipefail

SCRIPT_PATH="${BASH_SOURCE[0]}"
SCRIPT_DIR="$(cd "$(dirname "${SCRIPT_PATH}")" && pwd)"
if [[ -d "${SCRIPT_DIR}/../state" && -d "${SCRIPT_DIR}/../node" ]]; then
  REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
else
  REPO_ROOT=""
fi

usage() {
  cat <<'EOF'
Blood Client CLI

Usage:
  bloodclient <command> [options]

Commands:
  verify [--duration SEC]        Start headless blood-node and print live slot/shred/Ed25519/PoH telemetry
  replay [--test]                Run Blood SVM sBPF replay binary (or --test to run svm/blood.sh test)
  state [serve|fastload|health]  Start the database and its RPC, or load a snapshot into it (state/README.md)
  bench [URL] [--runs N]         Run reproducible RPC & /v1 latency benchmark (default: https://node.bloodclient.app/state/rpc)
  amm-verify [--rpc URL]         Build Blood AMM sBPF v3 ELF and sha256-verify against mainnet program
  status [--local]               Print live /state/health, /live and /schedule
  healthcheck                    Probe local state/node health endpoints (used by Docker HEALTHCHECK)
  help                           Show this help message

Key Environment Variables:
  BLOOD_NODE_BIN                 Path to compiled Blood node binary (default: auto-detected)
  BLOOD_SVM_BIN                  Path to compiled Blood SVM binary (default: auto-detected)
  BLOOD_STATE_BIN                Path to blood-state binary (default: auto-detected)
  STATE_URL                      State/RPC base URL for status (default: https://node.bloodclient.app)
  NODE_URL                       Node feed base URL for status (default: https://node.bloodclient.app)
  RPC_URL                        Mainnet RPC URL for bench or amm-verify
  STATE_HOST / STATE_PORT        blood-state bind host and port (defaults: 127.0.0.1 / 8090)
EOF
}

die() {
  printf 'bloodclient: error: %s\n' "$*" >&2
  exit 1
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "required command not found in PATH: $1"
}

find_bin() {
  local override="$1"
  shift
  if [[ -n "${override}" && -x "${override}" ]]; then
    printf '%s\n' "${override}"
    return 0
  fi
  local candidate
  for candidate in "$@"; do
    if [[ -n "${candidate}" && -x "${candidate}" ]]; then
      printf '%s\n' "${candidate}"
      return 0
    fi
  done
  return 1
}

print_blood_build_hint() {
  cat >&2 <<'EOF'
Blood 0.0.28 native binary not found.

Install Blood 0.0.28 on Linux (or WSL Ubuntu) and compile from source:
  curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
  sh install.sh --version 0.0.28
  bash node/blood.sh build --release
  bash svm/blood.sh build

Then point BLOOD_NODE_BIN / BLOOD_SVM_BIN at the built binary or re-run from the repo root.
EOF
}

cmd_verify() {
  local duration=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --duration)
        [[ $# -ge 2 ]] || die "--duration requires a value in seconds"
        duration="$2"
        shift 2
        ;;
      -h|--help)
        echo "Usage: bloodclient verify [--duration SEC]"
        return 0
        ;;
      *)
        die "unknown option for verify: $1"
        ;;
    esac
  done

  local work_dir="${BLOOD_CLIENT_WORK:-${HOME:-/tmp}/.cache/blood-client}"
  local node_bin=""
  if ! node_bin="$(find_bin "${BLOOD_NODE_BIN:-}" \
    "/usr/local/bin/blood-node" \
    "/usr/local/bin/bloodclient-node" \
    "${work_dir}/bin/bloodclient" \
    "$(command -v blood-node 2>/dev/null || true)")"; then
    print_blood_build_hint
    exit 1
  fi

  need_cmd curl

  local host="${HOST:-127.0.0.1}"
  local port="${PORT:-4790}"
  local feed_url="http://${host}:${port}/live"

  printf 'bloodclient verify: starting %s (feed %s)\n' "${node_bin}" "${feed_url}"
  HOST="${host}" PORT="${port}" "${node_bin}" &
  local pid=$!

  cleanup_verify() {
    if kill -0 "${pid}" 2>/dev/null; then
      kill "${pid}" 2>/dev/null || true
      wait "${pid}" 2>/dev/null || true
    fi
  }
  trap cleanup_verify EXIT INT TERM

  local started_at
  started_at="$(date +%s)"
  local has_jq=0
  command -v jq >/dev/null 2>&1 && has_jq=1

  printf '%-10s %-10s %-8s %-8s %-10s %-10s %-8s\n' \
    "ELAPSED" "SLOT" "PASSED" "MISSED" "SHREDS" "ED25519" "NODES"

  while kill -0 "${pid}" 2>/dev/null; do
    local now elapsed
    now="$(date +%s)"
    elapsed=$((now - started_at))
    if [[ "${duration}" -gt 0 && "${elapsed}" -ge "${duration}" ]]; then
      break
    fi

    local payload=""
    if payload="$(curl -fsS --max-time 1.5 "${feed_url}" 2>/dev/null)"; then
      if [[ "${has_jq}" -eq 1 ]]; then
        printf '%-10s %-10s %-8s %-8s %-10s %-10s %-8s\n' \
          "${elapsed}s" \
          "$(printf '%s' "${payload}" | jq -r '.head // .slot // .blocks[-1].slot // "-"')" \
          "$(printf '%s' "${payload}" | jq -r '.passed // 0')" \
          "$(printf '%s' "${payload}" | jq -r '.missed // 0')" \
          "$(printf '%s' "${payload}" | jq -r '.shreds // .blocks[-1].shreds // "-"')" \
          "$(printf '%s' "${payload}" | jq -r '.verified_sigs // .signatures // .blocks[-1].sigs // "-"')" \
          "$(printf '%s' "${payload}" | jq -r '.nodes // 0')"
      else
        printf '[%ss] %s\n' "${elapsed}" "$(printf '%s' "${payload}" | head -c 180)"
      fi
    else
      printf '%-10s waiting for gossip handshake and first verified shreds...\n' "${elapsed}s"
    fi
    sleep 1
  done
}

cmd_replay() {
  local run_tests=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --test)
        run_tests=1
        shift
        ;;
      -h|--help)
        echo "Usage: bloodclient replay [--test]"
        return 0
        ;;
      *)
        break
        ;;
    esac
  done

  if [[ "${run_tests}" -eq 1 ]]; then
    [[ -n "${REPO_ROOT}" && -f "${REPO_ROOT}/svm/blood.sh" ]] \
      || die "svm/blood.sh not found; run from a Blood Client repository checkout"
    exec bash "${REPO_ROOT}/svm/blood.sh" test
  fi

  local svm_work="${SVM_WORK:-${HOME:-/tmp}/.cache/blood-svm/runtime}"
  local svm_bin=""
  if ! svm_bin="$(find_bin "${BLOOD_SVM_BIN:-}" \
    "/usr/local/bin/blood-svm" \
    "${svm_work}/bin/svm" \
    "$(command -v blood-svm 2>/dev/null || true)")"; then
    print_blood_build_hint
    printf '\nTo inspect or run the 16,675-transaction LiteSVM differential parity harness, see svm/compare/.\n' >&2
    exit 1
  fi

  printf 'bloodclient replay: launching %s\n' "${svm_bin}"
  exec "${svm_bin}" "$@"
}

cmd_state() {
  local state_bin=""
  if ! state_bin="$(find_bin "${BLOOD_STATE_BIN:-}" \
    "/usr/local/bin/blood-state" \
    "${STATE_WORK:-${HOME:-/tmp}/.cache/blood-state/main}/bin/blood-state" \
    "$(command -v blood-state 2>/dev/null || true)")"; then
    cat >&2 <<'EOF'
blood-state binary not found.

Build it on Linux, with Blood 0.0.28:
  bash state/blood.sh build
EOF
    exit 1
  fi

  printf 'bloodclient state: %s (bind=%s:%s dir=%s node=%s)\n' \
    "${state_bin}" \
    "${STATE_HOST:-127.0.0.1}" \
    "${STATE_PORT:-8090}" \
    "${STATE_DIR:-/data/db}" \
    "${NODE_URL:-http://127.0.0.1:8080}"
  exec "${state_bin}" "$@"
}

bench_probe() {
  local label="$1"
  local method="$2"
  local url="$3"
  local body="$4"
  local runs="$5"

  local tmp_hdr tmp_times
  tmp_hdr="$(mktemp)"
  tmp_times="$(mktemp)"

  # Single warmup request to establish TLS / HTTP keep-alive path.
  if [[ "${method}" == "POST" ]]; then
    curl -sS -o /dev/null --max-time 5 \
      -H 'Content-Type: application/json' \
      -X POST "${url}" --data "${body}" 2>/dev/null || true
  else
    curl -sS -o /dev/null --max-time 5 "${url}" 2>/dev/null || true
  fi

  local ok=0
  local last_meta="-"
  local i
  for ((i = 1; i <= runs; i++)); do
    local out code secs
    if [[ "${method}" == "POST" ]]; then
      out="$(curl -sS -o /dev/null -D "${tmp_hdr}" --max-time 5 \
        -H 'Content-Type: application/json' \
        -X POST "${url}" --data "${body}" \
        -w '%{http_code} %{time_total}' 2>/dev/null || printf '000 0')"
    else
      out="$(curl -sS -o /dev/null -D "${tmp_hdr}" --max-time 5 \
        "${url}" \
        -w '%{http_code} %{time_total}' 2>/dev/null || printf '000 0')"
    fi

    code="${out%% *}"
    secs="${out#* }"
    if [[ "${code}" == "200" ]]; then
      ok=$((ok + 1))
      awk -v s="${secs}" 'BEGIN { printf "%.3f\n", s * 1000.0 }' >> "${tmp_times}"
      local src cache orig
      src="$(awk -F': ' 'tolower($1)=="x-blood-source"{gsub("\r","",$2); print $2}' "${tmp_hdr}" | tail -n 1)"
      cache="$(awk -F': ' 'tolower($1)=="x-blood-edge-cache"{gsub("\r","",$2); print $2}' "${tmp_hdr}" | tail -n 1)"
      orig="$(awk -F': ' 'tolower($1)=="x-blood-origin-ms"{gsub("\r","",$2); print $2}' "${tmp_hdr}" | tail -n 1)"
      if [[ -n "${cache}" || -n "${src}" ]]; then
        last_meta="${cache:-${src}}${orig:+ (origin ${orig}ms)}"
      fi
    fi
  done

  if [[ "${ok}" -eq 0 ]]; then
    printf '%-24s %3d/%-3d %9s %9s %9s %9s  %s\n' "${label}" 0 "${runs}" "-" "-" "-" "-" "n/a"
  else
    local stats
    stats="$(sort -n "${tmp_times}" | awk '
      { a[NR] = $1 }
      END {
        n = NR
        p50 = a[int((n + 1) * 0.50)]
        p95_idx = int(n * 0.95)
        if (p95_idx < 1) p95_idx = 1
        if (p95_idx > n) p95_idx = n
        printf "%.2f %.2f %.2f %.2f", a[1], p50, a[p95_idx], a[n]
      }
    ')"
    local min_ms p50_ms p95_ms max_ms
    read -r min_ms p50_ms p95_ms max_ms <<< "${stats}"
    printf '%-24s %3d/%-3d %8sms %8sms %8sms %8sms  %s\n' \
      "${label}" "${ok}" "${runs}" "${min_ms}" "${p50_ms}" "${p95_ms}" "${max_ms}" "${last_meta}"
  fi

  rm -f "${tmp_hdr}" "${tmp_times}"
}

cmd_bench() {
  need_cmd curl
  need_cmd awk
  need_cmd sort

  local target="${RPC_URL:-https://node.bloodclient.app/state/rpc}"
  local runs=10

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --runs)
        [[ $# -ge 2 ]] || die "--runs requires an integer"
        runs="$2"
        shift 2
        ;;
      -h|--help)
        echo "Usage: bloodclient bench [URL] [--runs N]"
        return 0
        ;;
      http://*|https://*)
        target="$1"
        shift
        ;;
      *)
        die "unknown argument for bench: $1"
        ;;
    esac
  done

  [[ "${runs}" =~ ^[0-9]+$ && "${runs}" -gt 0 ]] || die "--runs must be a positive integer"

  local base="${target%/}"
  printf 'Blood Client RPC Benchmark\n'
  printf 'Target : %s\n' "${base}"
  printf 'Runs   : %d (+1 warmup per method, sequential wall-clock RTT)\n\n' "${runs}"
  printf '%-24s %-7s %10s %10s %10s %10s  %s\n' \
    "METHOD" "OK" "MIN" "P50" "P95" "MAX" "METADATA"
  printf '%-24s %-7s %10s %10s %10s %10s  %s\n' \
    "------------------------" "-------" "----------" "----------" "----------" "----------" "--------------------"

  bench_probe "POST getHealth" "POST" "${base}" '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' "${runs}"
  bench_probe "POST getSlot" "POST" "${base}" '{"jsonrpc":"2.0","id":2,"method":"getSlot"}' "${runs}"
  bench_probe "POST getLatestBlockhash" "POST" "${base}" '{"jsonrpc":"2.0","id":3,"method":"getLatestBlockhash","params":[{"commitment":"processed"}]}' "${runs}"
  # The short answers stand beside the JSON-RPC address, not below it.
  bench_probe "GET /v1/slot" "GET" "${base%/rpc}/v1/slot" "" "${runs}"
}

cmd_amm_verify() {
  local rpc="${RPC_URL:-https://node.bloodclient.app/state/rpc}"
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --rpc)
        [[ $# -ge 2 ]] || die "--rpc requires a URL"
        rpc="$2"
        shift 2
        ;;
      -h|--help)
        echo "Usage: bloodclient amm-verify [--rpc MAINNET_RPC_URL]"
        return 0
        ;;
      *)
        die "unknown option for amm-verify: $1"
        ;;
    esac
  done

  [[ -n "${REPO_ROOT}" && -f "${REPO_ROOT}/amm/amm.sh" ]] \
    || die "amm/amm.sh not found; run from a Blood Client repository checkout"

  RPC_URL="${rpc}" exec bash "${REPO_ROOT}/amm/amm.sh" verify
}

fetch_json() {
  curl -fsS --max-time 4 "$1" 2>/dev/null || return 1
}

cmd_status() {
  need_cmd curl

  local state_url="${STATE_URL:-https://node.bloodclient.app}"
  local node_url="${NODE_URL:-https://node.bloodclient.app}"

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --local)
        state_url="http://127.0.0.1:${STATE_PORT:-8090}"
        node_url="http://127.0.0.1:${PORT:-4790}"
        shift
        ;;
      --state)
        [[ $# -ge 2 ]] || die "--state requires a URL"
        state_url="$2"
        shift 2
        ;;
      --node)
        [[ $# -ge 2 ]] || die "--node requires a URL"
        node_url="$2"
        shift 2
        ;;
      -h|--help)
        echo "Usage: bloodclient status [--local] [--state URL] [--node URL]"
        return 0
        ;;
      *)
        die "unknown option for status: $1"
        ;;
    esac
  done

  local has_jq=0
  command -v jq >/dev/null 2>&1 && has_jq=1

  printf 'Blood Client Status\n'
  printf '===================\n'

  local health_json=""
  if health_json="$(fetch_json "${state_url%/}/state/health")"; then
    if [[ "${has_jq}" -eq 1 ]]; then
      printf '[state]    url=%s ok=%s slot=%s snapshot=%s accounts=%s\n' \
        "${state_url%/}/state/health" \
        "$(printf '%s' "${health_json}" | jq -r '.ok // .status // "up"')" \
        "$(printf '%s' "${health_json}" | jq -r '.slot // .tipSlot // .snapshotSlot // "-"')" \
        "$(printf '%s' "${health_json}" | jq -r '.snapshotReady // .snapshot.status // "-"')" \
        "$(printf '%s' "${health_json}" | jq -r '.accounts // .totalAccounts // "-"')"
    else
      printf '[state]    %s -> %s\n' "${state_url%/}/state/health" "$(printf '%s' "${health_json}" | head -c 160)"
    fi
  else
    printf '[state]    unreachable (%s/state/health)\n' "${state_url%/}"
  fi

  local live_json=""
  if live_json="$(fetch_json "${node_url%/}/live")"; then
    if [[ "${has_jq}" -eq 1 ]]; then
      printf '[node]     url=%s passed=%s missed=%s nodes=%s head=%s\n' \
        "${node_url%/}/live" \
        "$(printf '%s' "${live_json}" | jq -r '.passed // "-"')" \
        "$(printf '%s' "${live_json}" | jq -r '.missed // "-"')" \
        "$(printf '%s' "${live_json}" | jq -r '.nodes // "-"')" \
        "$(printf '%s' "${live_json}" | jq -r '.head // .slot // .blocks[-1].slot // "-"')"
    else
      printf '[node]     %s -> %s\n' "${node_url%/}/live" "$(printf '%s' "${live_json}" | head -c 160)"
    fi
  else
    printf '[node]     unreachable (%s/live)\n' "${node_url%/}"
  fi

  local sched_json=""
  if sched_json="$(fetch_json "${node_url%/}/schedule")" || sched_json="$(fetch_json "${state_url%/}/state/schedule")"; then
    if [[ "${has_jq}" -eq 1 ]]; then
      printf '[schedule] epoch=%s leaders=%s warm=%s ready=%s\n' \
        "$(printf '%s' "${sched_json}" | jq -r '.epoch // .currentEpoch // "-"')" \
        "$(printf '%s' "${sched_json}" | jq -r '(.leaders // .upcoming // .turns // []) | length')" \
        "$(printf '%s' "${sched_json}" | jq -r '.warm // .warmLeaders // "-"')" \
        "$(printf '%s' "${sched_json}" | jq -r '.ready // .prophetReady // .ok // "-"')"
    else
      printf '[schedule] %s\n' "$(printf '%s' "${sched_json}" | head -c 160)"
    fi
  else
    printf '[schedule] unreachable (%s/schedule and %s/state/schedule)\n' "${node_url%/}" "${state_url%/}"
  fi
}

cmd_healthcheck() {
  need_cmd curl
  if curl -fsS --max-time 2 "http://127.0.0.1:${STATE_PORT:-8090}/state/health" >/dev/null 2>&1; then
    exit 0
  fi
  if curl -fsS --max-time 2 "http://127.0.0.1:${PORT:-4790}/live" >/dev/null 2>&1; then
    exit 0
  fi
  exit 1
}

main() {
  local cmd="${1:-help}"
  shift || true
  case "${cmd}" in
    verify) cmd_verify "$@" ;;
    replay) cmd_replay "$@" ;;
    state) cmd_state "$@" ;;
    bench) cmd_bench "$@" ;;
    amm-verify) cmd_amm_verify "$@" ;;
    status) cmd_status "$@" ;;
    healthcheck) cmd_healthcheck "$@" ;;
    help|-h|--help) usage ;;
    *)
      printf 'bloodclient: unknown command "%s"\n\n' "${cmd}" >&2
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
