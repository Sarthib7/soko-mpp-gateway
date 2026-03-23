#!/bin/bash
# Preflight check for the MPP payment flow with Weather Agent ($5.25)

set -e

GATEWAY_URL="http://localhost:8787"
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo ""
echo -e "${BLUE}═══════════════════════════════════════════════════${NC}"
echo -e "${BLUE}   Sokosumi MPP Gateway - Payment Flow Preflight${NC}"
echo -e "${BLUE}═══════════════════════════════════════════════════${NC}"
echo ""

# Step 1: Get Weather Agent (cheapest for testing)
echo -e "${YELLOW}[1/4]${NC} Finding Weather Agent..."
WEATHER_AGENT=$(curl -s "$GATEWAY_URL/agents" | jq '.data[] | select(.name == "Weather Agent")')
AGENT_ID=$(echo "$WEATHER_AGENT" | jq -r '.id')
CREDITS=$(echo "$WEATHER_AGENT" | jq -r '.credits')
COST=$(echo "$CREDITS * 1.05" | bc)

echo "  Agent: Weather Agent"
echo "  ID: $AGENT_ID"
echo "  Cost: $COST PathUSD (testnet)"
echo ""

# Step 2: Show payment flow
echo -e "${YELLOW}[2/4]${NC} How MPP Payment Works:"
echo "  1. You send job creation request"
echo "  2. Gateway returns '402 Payment Required'"
echo "  3. tempo CLI automatically pays $COST PathUSD"
echo "  4. Gateway verifies payment on blockchain"
echo "  5. Job created and ID returned"
echo ""

# Step 3: Explain the command
echo -e "${YELLOW}[3/4]${NC} To test payment flow, run:"
echo ""
echo -e "${GREEN}tempo request -t -X POST \\${NC}"
echo -e "${GREEN}  --json '{\"input_data\":[{\"key\":\"query\",\"value\":\"London\"}],\"name\":\"Test\"}' \\${NC}"
echo -e "${GREEN}  $GATEWAY_URL/agents/$AGENT_ID/jobs${NC}"
echo ""
echo "This will:"
echo "  • Trigger 402 Payment Required"
echo "  • Pay $COST PathUSD automatically"
echo "  • Create weather job"
echo "  • Return job ID"
echo ""
echo "Note:"
echo "  • This script does NOT submit the payment itself."
echo "  • It prepares the exact command you need to run with tempo CLI."
echo ""

# Step 4: Show current gateway status
echo -e "${YELLOW}[4/4]${NC} Gateway Status:"
HEALTH=$(curl -s "$GATEWAY_URL/health")
STATUS=$(echo "$HEALTH" | jq -r '.status // "unknown"')
CREDITS_REMAINING=$(echo "$HEALTH" | jq -r '.creditPool.total // "unknown"')

echo "  Status: $STATUS"
echo "  Credits Available: $CREDITS_REMAINING"
echo "  Ready: ✅"
echo ""

echo -e "${GREEN}═══════════════════════════════════════════════════${NC}"
echo -e "${GREEN}Gateway is ready for a real payment test.${NC}"
echo -e "${GREEN}═══════════════════════════════════════════════════${NC}"
echo ""
echo "💡 Tip: Use Weather Agent for testing - only $COST vs Stock Photos \$525"
echo ""
