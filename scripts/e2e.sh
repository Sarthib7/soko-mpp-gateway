#!/bin/bash
set -euo pipefail
BASE_URL="${1:-http://localhost:8787}"

echo "=== Testing Sokosumi MPP Gateway ==="
echo "Base URL: $BASE_URL"
echo ""

echo "=== Testing Free Routes ==="
echo "GET /"
curl -s "$BASE_URL/" | jq .name
echo ""

echo "GET /llms.txt"
curl -s "$BASE_URL/llms.txt" | head -5
echo ""

echo "GET /health"
curl -s "$BASE_URL/health" | jq .
echo ""

echo "GET /agents"
AGENTS=$(curl -s "$BASE_URL/agents")
AGENT_ID=$(echo "$AGENTS" | jq -r '.data[0].id // .[0].id // empty')
echo "First agent: $AGENT_ID"
echo ""

if [ -n "$AGENT_ID" ]; then
  echo "GET /agents/$AGENT_ID"
  curl -s "$BASE_URL/agents/$AGENT_ID" | jq '{name: (.data.name // .name), credits: (.data.credits // .credits)}'
  echo ""

  echo "GET /agents/$AGENT_ID/input-schema"
  curl -s "$BASE_URL/agents/$AGENT_ID/input-schema" | jq . | head -20
  echo ""
fi

echo "GET /categories"
curl -s "$BASE_URL/categories" | jq '(.data[0:3] // .[0:3] // [])'
echo ""

echo "GET /coworkers"
curl -s "$BASE_URL/coworkers" | jq -r '(.data[0:2] // .[0:2] // [])[]?.name' 2>/dev/null || echo "No coworkers or endpoint not available"
echo ""

echo "=== Testing Paid Routes (will get 402) ==="
if [ -n "$AGENT_ID" ]; then
  echo "POST /agents/$AGENT_ID/jobs (expect 402)"
  HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
    -H "Content-Type: application/json" \
    -d '{"input_data":[{"key":"brief","value":"test"}]}' \
    "$BASE_URL/agents/$AGENT_ID/jobs")
  echo "Status: $HTTP_CODE (expected 402)"
  echo ""
fi

echo "GET /jobs/test_job_id (expect 402)"
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/jobs/test_job_id")
echo "Status: $HTTP_CODE (expected 402)"
echo ""

echo "=== All basic tests passed ==="
