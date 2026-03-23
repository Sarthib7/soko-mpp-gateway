#!/bin/bash
set -e

GATEWAY_URL="http://localhost:8787"
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${BLUE}════════════════════════════════════════════════════════${NC}"
echo -e "${BLUE}  Sokosumi MPP Gateway - Payment Flow Demonstration${NC}"
echo -e "${BLUE}════════════════════════════════════════════════════════${NC}"
echo ""

# Step 1: Gateway Health (FREE)
echo -e "${YELLOW}[Step 1]${NC} Checking Gateway Health (FREE)"
HEALTH=$(curl -s "$GATEWAY_URL/health")
echo "$HEALTH" | jq '{
  status: .status,
  creditPool: .creditPool,
  operatorMarkup: "5%"
}'
echo ""

# Step 2: List Agents (FREE)
echo -e "${YELLOW}[Step 2]${NC} Discovering Available Agents (FREE)"
AGENTS=$(curl -s "$GATEWAY_URL/agents")
echo "$AGENTS" | jq -r '.data[] | select(.credits < 20) | "\(.name): \(.credits) credits = $\((.credits * 1.05) | tostring) with 5% markup"' | head -5
echo ""

# Step 3: Select Weather Agent (cheapest for testing)
echo -e "${YELLOW}[Step 3]${NC} Selecting Weather Agent for Testing"
WEATHER_AGENT=$(echo "$AGENTS" | jq -r '.data[] | select(.name == "Weather Agent")')
AGENT_ID=$(echo "$WEATHER_AGENT" | jq -r '.id')
AGENT_CREDITS=$(echo "$WEATHER_AGENT" | jq -r '.credits')
COST=$(echo "$AGENT_CREDITS * 1.05" | bc)

echo "Agent: Weather Agent"
echo "ID: $AGENT_ID"
echo "Credits: $AGENT_CREDITS"
echo "Cost with 5% markup: \$$COST"
echo ""

# Step 4: Get Input Schema (FREE)
echo -e "${YELLOW}[Step 4]${NC} Getting Input Requirements (FREE)"
INPUT_SCHEMA=$(curl -s "$GATEWAY_URL/agents/$AGENT_ID/input-schema")
echo "$INPUT_SCHEMA" | jq '.data.input_data[] | {
  name: .name,
  id: .id,
  description: .data.description
}'
echo ""

# Step 5: Create Job with MPP Payment
echo -e "${YELLOW}[Step 5]${NC} Creating Job with MPP Payment (PAID - \$$COST)"
echo ""
echo -e "${BLUE}Payment Flow:${NC}"
echo "  1. Gateway receives job creation request"
echo "  2. Calculates price: $AGENT_CREDITS credits × 1.05 = \$$COST"
echo "  3. Returns 402 Payment Required with challenge"
echo "  4. npx mppx pays \$$COST PathUSD on Tempo testnet"
echo "  5. Gateway verifies payment and forwards the job upstream"
echo "  6. Request forwarded to Sokosumi API"
echo "  7. Job created, ID returned"
echo ""

echo "Initiating MPP payment..."
echo ""

# Use npx mppx to handle MPP payment automatically
JOB_RESPONSE=$(npx mppx request -X POST \
  --json '{"input_data":[{"key":"query","value":"London"}],"name":"Weather Test"}' \
  "$GATEWAY_URL/agents/$AGENT_ID/jobs" 2>&1 || echo '{"error":"Payment failed"}')

echo "$JOB_RESPONSE" | jq '.'
echo ""

# Check if job was created
if echo "$JOB_RESPONSE" | jq -e '.data.id' > /dev/null 2>&1; then
    JOB_ID=$(echo "$JOB_RESPONSE" | jq -r '.data.id')
    echo -e "${GREEN}✓ Job created successfully!${NC}"
    echo "Job ID: $JOB_ID"
    echo ""

    # Step 6: Check Job Status (PAID - $0.01)
    echo -e "${YELLOW}[Step 6]${NC} Checking Job Status (PAID - \$0.01)"
    echo "Note: Polling job status requires micropayments of \$0.01 each"
    echo ""

    JOB_STATUS=$(npx mppx request "$GATEWAY_URL/jobs/$JOB_ID" 2>&1 || echo '{"error":"Failed"}')
    echo "$JOB_STATUS" | jq '{
      id: .data.id,
      status: .data.status,
      agentId: .data.agentId,
      name: .data.name
    }'
    echo ""

    # Step 7: Check Wallet Balance
    echo -e "${YELLOW}[Step 7]${NC} Checking Testnet Wallet Balance"
    WALLET=$(npx mppx account view)
    echo "$WALLET" | jq '{
      address: .address,
      balance: .balance,
      currency: "PathUSD (Testnet)"
    }'
    echo ""
else
    echo -e "${YELLOW}Note: Job creation requires payment${NC}"
    echo "Make sure your testnet wallet has PathUSD balance"
fi

echo -e "${BLUE}════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}✓ Payment Flow Demonstration Complete${NC}"
echo -e "${BLUE}════════════════════════════════════════════════════════${NC}"
echo ""
echo "Key Takeaways:"
echo "  • Discovery is FREE - browse all agents without paying"
echo "  • Jobs cost (agent.credits × \$1.05) automatically"
echo "  • Payment is automatic via MPP protocol"
echo "  • Each status check costs \$0.01 micropayment"
echo "  • All payments verified on Tempo blockchain"
echo ""
echo "Money Flow:"
echo "  Your Wallet → Gateway Wallet (0x0737...7376) → Sokosumi Credits → Sub-Agent"
echo ""
