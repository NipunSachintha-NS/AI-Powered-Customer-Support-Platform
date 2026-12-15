#!/bin/sh
# Checks a running stack from outside: ./smoke-test.sh http://localhost:8080
# Creates a workspace, so it's meant for a fresh stack, not one in use.
set -eu
url=$1

echo "API is ready";       curl -fsS --retry 10 --retry-all-errors --retry-delay 2 "$url/api/health/ready" >/dev/null
echo "Web app answers";    curl -fsS "$url/login" | grep -q 'ResolveAI'
echo "Sign-up works";      token=$(curl -fsS "$url/api/auth/register" \
  -H 'content-type: application/json' -H "origin: $url" \
  -d "{\"organizationName\":\"Smoke test\",\"firstName\":\"Smoke\",\"lastName\":\"Test\",\"email\":\"smoke-$(date +%s)@example.com\",\"password\":\"$(openssl rand -hex 12)\"}" \
  | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
echo "The session works";  curl -fsS "$url/api/tickets" -H "authorization: Bearer $token" | grep -q '"data":\[\]'
echo "All good"
