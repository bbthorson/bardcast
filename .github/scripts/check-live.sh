#!/usr/bin/env bash
# Is Bardcast up? The API answers (which also proves it can reach its database)
# and the home page is the app. Tries for about a minute.
#
#   check-live.sh <address> [<Worker version that must be the one answering>]
#
# TRIES and WAIT (seconds between tries) can be set in the environment.
set -uo pipefail
url="$1" version="${2:-}" tries="${TRIES:-10}" wait="${WAIT:-6}"

for ((i = 1; i <= tries; i++)); do
  health="$(curl -sS -i --max-time 10 "$url/healthz" 2>&1)"
  page="$(curl -sS --max-time 10 "$url/" 2>&1)"
  if ! grep -q '"service":"bardcast-orchestrator"' <<<"$health"; then why="/healthz didn't answer as the orchestrator"
  elif [ -n "$version" ] && ! grep -qi "^x-bardcast-version: $version" <<<"$health"; then why="the version just deployed isn't the one answering"
  elif ! grep -q 'id="root"' <<<"$page"; then why="the home page isn't the app"
  else
    echo "$url is up${version:+, on version $version}."
    exit 0
  fi
  echo "Try $i of $tries: $why. It answered: $(head -n 1 <<<"$health" | tr -d '\r')"
  [ "$i" -lt "$tries" ] && sleep "$wait"
done
exit 1
