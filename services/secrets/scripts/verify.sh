#!/usr/bin/env bash
# Prove the contract an application's server relies on (README.md), against the development
# platform (../compose.dev.yaml, up):
#
#   - the server's workload token logs in as `server`; provision's does not, nor the reverse
#   - a secret sealed with ws-<id> opens again, and so does one sealed with user-<sub>
#   - a key outside ws-* and user-* is refused, and `server` reads no key material
#   - erasing ws-<id> makes what it sealed unreadable
#   - a restart unseals with nobody present, and what was sealed before it still opens
#
# Run from services/: `secrets/scripts/verify.sh`. Needs: bash, curl, jq, docker compose.
# It restarts the `secrets` container.
set -euo pipefail

BAO=${BAO:-http://localhost:8200}
COMPOSE=(docker compose -f compose.dev.yaml)
ws="ws-verify-$RANDOM"
person="user-verify-$RANDOM"

token() { "${COMPOSE[@]}" exec -T secrets-issuer cat "/tokens/$1.jwt"; }
call() {  # call <token> <method> <path> [json]: prints the body, returns the HTTP status class
  local out status
  out=$(curl -s --noproxy '*' -w '\n%{http_code}' -X "$2" -H "X-Vault-Token: $1" ${4:+-d "$4"} "$BAO/v1/$3")
  status=${out##*$'\n'}
  printf '%s' "${out%$'\n'*}"
  [[ $status == 2* ]]
}
login() { curl -sf --noproxy '*' "$BAO/v1/auth/workload/login" -d "$(jq -nc --arg r "$1" --arg j "$2" '{role: $r, jwt: $j}')" | jq -r .auth.client_token; }
refused() { if "$@" >/dev/null; then echo "FAIL: allowed: ${*:2}" >&2; exit 1; fi; }
ok() { echo "ok: $*"; }

echo "== identities =="
SERVER=$(login server "$(token server)")
ok "the server's workload token logs in as server"
refused login server "$(token provision)"
refused login provision "$(token server)"
ok "neither token logs in as the other's role"

echo "== seal and open =="
plain=$(printf 'sk-ant-verify-%s' "$RANDOM" | base64)
ct=$(call "$SERVER" POST "transit/encrypt/$ws" "$(jq -nc --arg p "$plain" '{plaintext: $p}')" | jq -r .data.ciphertext)
[[ $ct == vault:v1:* ]] || { echo "FAIL: ciphertext $ct" >&2; exit 1; }
ok "sealed with $ws (the key made by the first encrypt): $ct"
back=$(call "$SERVER" POST "transit/decrypt/$ws" "$(jq -nc --arg c "$ct" '{ciphertext: $c}')" | jq -r .data.plaintext)
[[ $back == "$plain" ]] || { echo "FAIL: opened to $back" >&2; exit 1; }
ok "opened with $ws"
pct=$(call "$SERVER" POST "transit/encrypt/$person" "$(jq -nc --arg p "$plain" '{plaintext: $p}')" | jq -r .data.ciphertext)
call "$SERVER" POST "transit/decrypt/$person" "$(jq -nc --arg c "$pct" '{ciphertext: $c}')" >/dev/null
ok "sealed and opened with $person"

echo "== what the server may not do =="
refused call "$SERVER" POST transit/encrypt/other "$(jq -nc --arg p "$plain" '{plaintext: $p}')"
ok "a key outside ws-* and user-* is refused"
refused call "$SERVER" GET "transit/keys/$ws"
refused call "$SERVER" GET "transit/export/encryption-key/$ws"
ok "no read of a key, no export"
refused call "$SERVER" POST "transit/decrypt/$ws" "$(jq -nc --arg c "$pct" '{ciphertext: $c}')"
ok "a ciphertext opens only under the key that sealed it"

echo "== a restart unseals itself =="
"${COMPOSE[@]}" restart secrets >/dev/null 2>&1
"${COMPOSE[@]}" up -d --wait secrets >/dev/null 2>&1
SERVER=$(login server "$(token server)")
back=$(call "$SERVER" POST "transit/decrypt/$ws" "$(jq -nc --arg c "$ct" '{ciphertext: $c}')" | jq -r .data.plaintext)
[[ $back == "$plain" ]] || { echo "FAIL: after the restart, opened to $back" >&2; exit 1; }
ok "unsealed with nobody present, and $ws still opens what it sealed"

echo "== erasure =="
call "$SERVER" POST "transit/keys/$ws/config" '{"deletion_allowed": true}' >/dev/null
call "$SERVER" DELETE "transit/keys/$ws" >/dev/null
refused call "$SERVER" POST "transit/decrypt/$ws" "$(jq -nc --arg c "$ct" '{ciphertext: $c}')"
ok "with $ws deleted, what it sealed is unreadable"
call "$SERVER" POST "transit/keys/$person/config" '{"deletion_allowed": true}' >/dev/null
call "$SERVER" DELETE "transit/keys/$person" >/dev/null
