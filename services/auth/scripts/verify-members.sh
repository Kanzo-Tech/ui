#!/usr/bin/env bash
# The members service (../members), checked on the development realm with real tokens: who may
# read and change an organization's members, the last manager staying, an invitation accepted
# through Keycloak's own registration form and arriving with its role, a removal that keeps the
# account, and an outside collaborator's account created by address.
#
#   scripts/verify-members.sh
#
# Needs: bash, curl, jq, openssl, and the stack of ../compose.dev.yaml up (the members service on
# :8091, Mailpit on :8025). Each run invites a new address, so it can run again on the same realm.
# Env: MEMBERS_URL, MAILPIT_URL, KC_URL, PASSWORD.
set -euo pipefail
cd "$(dirname "$0")"

MEMBERS_URL=${MEMBERS_URL:-http://localhost:8091}
MAILPIT_URL=${MAILPIT_URL:-http://localhost:8025}
PASSWORD=${PASSWORD:-kanzo-dev-password}
RUN=$(date +%s)$RANDOM
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT

token() { ./login.sh "$1" 2>/dev/null | jq -r .access_token; }
sub() { cut -d. -f2 <<<"$1" | tr '_-' '/+' | base64 -d 2>/dev/null | jq -r .sub; }
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }

# call TOKEN METHOD PATH [BODY] -> body in $WORK/body, status on stdout
call() {
  curl -s -o "$WORK/body" -w '%{http_code}' -X "$2" -H "authorization: Bearer $1" -H 'content-type: application/json' \
    ${4:+--data-binary "$4"} "$MEMBERS_URL/v1/organizations$3"
}
expect() { # expect STATUS [CODE] -- what
  local status=$1 code=${2:-}; shift 2; local got=$REPLY
  [ "$got" = "$status" ] || fail "$* answered $got, not $status: $(cat "$WORK/body")"
  [ -z "$code" ] || [ "$(jq -r .code "$WORK/body")" = "$code" ] || fail "$* carried $(jq -r .code "$WORK/body"), not $code"
  ok "$*"
}

ANA=$(token ana); BRUNO=$(token bruno); CARLA=$(token carla)

REPLY=$(call "$ANA" GET /acme/members); expect 200 "" "a manager reads acme's members"
jq -e '.members | map(.username) | index("fede")' "$WORK/body" >/dev/null || fail "fede is not among acme's members"
jq -e '.members[] | select(.username == "ana") | .roles == ["high"]' "$WORK/body" >/dev/null || fail "ana's role in acme is not [high]"

REPLY=$(call "$BRUNO" GET /acme/members); expect 200 "" "a member without the manager role reads them too"
FEDE=$(jq -r '.members[] | select(.username == "fede") | .id' "$WORK/body")
REPLY=$(call "$BRUNO" PUT "/acme/members/$FEDE/role" '{"role":"high"}'); expect 403 members/forbidden "and may not change them"
REPLY=$(call "$BRUNO" GET /globex/members); expect 403 organization/denied "nobody reads an organization their token does not name"
REPLY=$(call "$ANA" PUT "/acme/members/$FEDE/role" '{"role":"low"}'); expect 409 members/role "a role two groups map is refused, never guessed"

CARLA_ID=$(sub "$CARLA")
REPLY=$(call "$CARLA" PUT "/globex/members/$CARLA_ID/role" '{"role":"low"}'); expect 409 members/last-manager "the last manager cannot demote themselves"
REPLY=$(call "$CARLA" DELETE "/globex/members/$CARLA_ID"); expect 409 members/last-manager "nor leave"

# ── An invitation, accepted ───────────────────────────────────────────────────
EMAIL="invited-$RUN@out.test"
REPLY=$(call "$ANA" POST /acme/invitations "{\"email\":\"$EMAIL\",\"role\":\"high\"}"); expect 201 "" "a manager invites $EMAIL as high"
jq -e '.role == "high" and .status == "PENDING"' "$WORK/body" >/dev/null || fail "the invitation does not say high, pending: $(cat "$WORK/body")"
REPLY=$(call "$BRUNO" GET /acme/invitations); expect 403 members/forbidden "a member does not see the invitations"

LINK=""
for _ in $(seq 20); do
  ID=$(curl -sf "$MAILPIT_URL/api/v1/search?query=to:$EMAIL" | jq -r '.messages[0].ID // empty')
  [ -n "$ID" ] && LINK=$(curl -sf "$MAILPIT_URL/api/v1/message/$ID" | jq -r .Text | grep -o 'http[^ ]*registrations[^ ]*' | head -1 |
    sed 's/&#61;/=/g; s/&amp;/\&/g' | tr -d '\r') && break
  sleep 1
done
[ -n "$LINK" ] || fail "no invitation reached $EMAIL in Mailpit"
PAGE=$(curl -sL -c "$WORK/jar" -b "$WORK/jar" "$LINK")
ACTION=$(grep -o 'action="[^"]*"' <<<"$PAGE" | head -1 | sed 's/^action="//; s/"$//; s/&amp;/\&/g')
[ -n "$ACTION" ] || fail "the invitation link showed no registration form"
curl -sL -c "$WORK/jar" -b "$WORK/jar" -o /dev/null --data-urlencode "username=invited-$RUN" --data-urlencode "email=$EMAIL" \
  --data-urlencode "firstName=Invited" --data-urlencode "lastName=Person" \
  --data-urlencode "password=$PASSWORD" --data-urlencode "password-confirm=$PASSWORD" "$ACTION"
ok "$EMAIL registers through the link"

REPLY=$(call "$ANA" GET "/acme/members?search=$EMAIL"); expect 200 "" "and is a member"
jq -e '.members[0].roles == ["high"]' "$WORK/body" >/dev/null || fail "$EMAIL joined without the invited role: $(cat "$WORK/body")"
ok "with the role the invitation was sent with"
INVITED=$(jq -r '.members[0].id' "$WORK/body")
REPLY=$(call "$ANA" GET /acme/invitations); expect 200 "" "the accepted invitation is spent"
jq -e --arg e "$EMAIL" 'all(.invitations[]; .email != $e)' "$WORK/body" >/dev/null || fail "the invitation to $EMAIL is still listed"

REPLY=$(call "$ANA" DELETE "/acme/members/$INVITED"); expect 204 "" "a manager removes them"
REPLY=$(call "$ANA" GET "/acme/people?email=$EMAIL"); expect 200 "" "and their account stays"
jq -e '.member == false' "$WORK/body" >/dev/null || fail "$EMAIL is still a member"

# ── An outside collaborator ───────────────────────────────────────────────────
OUTSIDE="outside-$RUN@out.test"
REPLY=$(call "$BRUNO" GET "/acme/people?email=$OUTSIDE"); expect 404 members/unknown "an address with no account is unknown"
REPLY=$(call "$BRUNO" POST /acme/people "{\"email\":\"$OUTSIDE\"}"); expect 201 "" "any member creates its account, in no organization"
jq -e '.member == false and (.id | length) > 0' "$WORK/body" >/dev/null || fail "the new account is not an outsider with an id"
REPLY=$(call "$BRUNO" POST /acme/people "{\"email\":\"$OUTSIDE\"}"); expect 200 "" "and the second time finds it"

echo "members: all checks passed"
