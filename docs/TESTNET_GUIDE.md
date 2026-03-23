# Testnet Testing Guide

This guide explains how to test the Sokosumi MPP Gateway using Tempo's testnet before deploying to production with real payments.

## Overview

The gateway supports both **testnet** and **mainnet** modes:

| Mode | Currency | Chain ID | Use Case |
|------|----------|----------|----------|
| **Testnet** | pathUSD (`0x20c0...0000`) | 42431 | Development/testing with test tokens |
| **Mainnet** | USDC (`0x20C0...8b50`) | 4217 | Production with real USDC payments |

This repo targets **Tempo Moderato Testnet** for MPP testing. Tempo's validator docs now mark the older `andantino` chainspec as deprecated.

## Quick Start: Enable Testnet Mode

### 1. Configure Testnet in wrangler.toml

```toml
[vars]
TEMPO_TESTNET = "true"  # Change to "true" for testnet
```

### 2. Set Your Testnet Wallet Address

Update `.dev.vars`:
```bash
TEMPO_RECIPIENT_ADDRESS=0xYourTestnetWalletAddress
```

### 3. Start the Gateway

```bash
npm run dev
```

The gateway will now:
- Accept pathUSD payments (testnet currency)
- Advertise Moderato chain ID `42431`
- Work with testnet Tempo wallets

Recommended public endpoints for this repo's test mode:

```text
Network: Tempo Moderato Testnet
Chain ID: 42431
RPC: https://rpc.moderato.tempo.xyz
Explorer: https://explore.tempo.xyz
```

## Setting Up a Testnet Wallet

### Preferred: Repo-Local Demo Wallets (No Keychain)

This project can keep demo wallets entirely inside the repo sandbox instead of the macOS Keychain:

```bash
npm run wallets:demo
```

That creates:
- `.sandbox/demo-wallets/demo-payer.json`
- `.sandbox/demo-wallets/demo-service.json`

Use them like this:

```bash
# Service/recipient wallet for the gateway
SERVICE_ADDRESS="$(jq -r '.address' .sandbox/demo-wallets/demo-service.json)"

# Client/payer wallet for mppx requests
MPPX_PRIVATE_KEY="$(jq -r '.privateKey' .sandbox/demo-wallets/demo-payer.json)"
```

Set `TEMPO_RECIPIENT_ADDRESS=$SERVICE_ADDRESS` in `.dev.vars`.

### Option 1: Using tempo CLI

```bash
# Install tempo CLI
curl -fsSL https://tempo.xyz/install | bash

# Create/authenticate wallet
"$HOME/.tempo/bin/tempo" wallet login

# Check wallet status
"$HOME/.tempo/bin/tempo" wallet -t whoami
# Returns: address, balance, network
```

### Option 2: Using mppx

```bash
# Create a new testnet account in the OS keychain
npx mppx account create

# View account details (including address)
npx mppx account view --show-key

# Save the address and use it in TEMPO_RECIPIENT_ADDRESS
```

## Funding Your Testnet Wallet

**Important**: The provided documentation doesn't specify a testnet faucet. You may need to:

1. Check Tempo's official documentation for testnet faucet
2. Contact Tempo support for testnet tokens
3. Use `tempo wallet fund` (may work for testnet)

To check if your wallet is funded:
```bash
tempo wallet -t whoami
# Look for "balance" field
```

## Testing Payment Flows

### 1. Test Free Endpoints (No Payment Required)

These work the same in testnet and mainnet:

```bash
# Service metadata
curl http://localhost:8787/

# List agents
curl http://localhost:8787/agents | jq

# Get agent details
curl http://localhost:8787/agents/<AGENT_ID> | jq

# Health check
curl http://localhost:8787/health | jq
```

### 2. Test Paid Endpoints (Testnet Payments)

Using `mppx` with a repo-local payer wallet (automatically handles 402 payment flow):

```bash
# Test job status endpoint ($0.01 in pathUSD)
MPPX_PRIVATE_KEY="$(jq -r '.privateKey' .sandbox/demo-wallets/demo-payer.json)" \
  npx mppx http://localhost:8787/jobs/test_job_id

# Expected flow:
# 1. mppx sends GET request
# 2. Gateway returns 402 Payment Required
# 3. mppx pays with pathUSD from your testnet wallet
# 4. mppx retries request with payment credential
# 5. Gateway verifies payment and returns 200 OK
```

Using `tempo` CLI:

```bash
# Check job status (paid)
tempo request -t http://localhost:8787/jobs/test_job_id

# Create a job (dynamic pricing)
tempo request -t -X POST \
  --json '{"input_data":[{"key":"brief","value":"test"}],"name":"test job"}' \
  http://localhost:8787/agents/<AGENT_ID>/jobs
```

### 3. Verify Payment Headers

Use verbose mode to see the MPP protocol in action:

```bash
# With mppx
npx mppx http://localhost:8787/jobs/test_job_id --verbose

# With curl (manual flow)
curl -v http://localhost:8787/jobs/test_job_id
# Look for:
# < HTTP/1.1 402 Payment Required
# < Payment: tempo amount="0.01" currency="0x20c0..." recipient="0x..."
```

## End-to-End Testnet Workflow

### 1. Discover and Inspect Agent

```bash
# List all agents (free)
AGENTS=$(curl -s http://localhost:8787/agents)
echo "$AGENTS" | jq '.data[0]'

# Get first agent ID
AGENT_ID=$(echo "$AGENTS" | jq -r '.data[0].id')
echo "Testing with agent: $AGENT_ID"

# Check agent's input requirements (free)
curl -s "http://localhost:8787/agents/$AGENT_ID/input-schema" | jq
```

### 2. Create a Job (Paid)

```bash
# This will trigger testnet payment
npx mppx "http://localhost:8787/agents/$AGENT_ID/jobs" \
  --method POST \
  --body '{"input_data":[{"key":"brief","value":"Test from testnet"}],"name":"Testnet Job"}'

# Save the job ID from response
JOB_ID="<job_id_from_response>"
```

### 3. Poll for Completion (Paid, $0.01 each)

```bash
# Check status (costs 0.01 pathUSD per call)
npx mppx "http://localhost:8787/jobs/$JOB_ID"

# Keep checking until status is "completed" or "failed"
# Jobs typically take 1-10 minutes
```

### 4. Retrieve Results (Paid, $0.01 each)

```bash
# Get output files
npx mppx "http://localhost:8787/jobs/$JOB_ID/files" | jq

# Get output links
npx mppx "http://localhost:8787/jobs/$JOB_ID/links" | jq

# Get event log
npx mppx "http://localhost:8787/jobs/$JOB_ID/events" | jq
```

## Monitoring Testnet Payments

### Check Wallet Balance

```bash
# Using tempo CLI
tempo wallet -t whoami | jq .balance

# Using mppx
npx mppx account view
```

### View Gateway Logs

```bash
# Local dev server logs
# (automatically visible in terminal running npm run dev)

# For deployed testnet:
wrangler tail
```

### Track Sokosumi Credit Pool

```bash
curl http://localhost:8787/health | jq .creditPool
```

## Common Testnet Issues

### Issue: "Payment verification failed"

**Causes**:
1. Wallet not funded with pathUSD
2. Wrong wallet address in `TEMPO_RECIPIENT_ADDRESS`
3. Testnet mode not enabled (`TEMPO_TESTNET != "true"`)

**Solution**:
```bash
# Verify configuration
cat wrangler.toml | grep TEMPO_TESTNET  # Should be "true"
cat .dev.vars | grep TEMPO_RECIPIENT   # Should be your testnet wallet

# Check wallet balance
tempo wallet -t whoami
```

### Issue: 402 response but no payment prompt

**Causes**:
1. Not using mppx or tempo CLI (manual curl doesn't auto-pay)
2. Client wallet not set up

**Solution**:
```bash
# Ensure you're using mppx or tempo CLI, not raw curl
npx mppx <url>  # Correct
curl <url>       # Will return 402 but won't auto-pay
```

### Issue: "Sokosumi API error: 401"

**Cause**: Invalid Sokosumi API key

**Solution**:
```bash
# Verify API key is set
cat .dev.vars | grep SOKOSUMI_API_KEY

# Test Sokosumi API directly
curl -H "Authorization: Bearer $SOKOSUMI_API_KEY" \
  https://api.sokosumi.com/v1/agents | jq
```

## Switching to Mainnet

Once testnet testing is successful:

### 1. Update Configuration

Edit `wrangler.toml`:
```toml
[vars]
TEMPO_TESTNET = "false"  # Switch to mainnet
```

### 2. Update Wallet Address

Edit `.dev.vars`:
```bash
TEMPO_RECIPIENT_ADDRESS=0xYourProductionWalletAddress
```

### 3. Fund Sokosumi Account

Ensure your Sokosumi account has sufficient credits:
```bash
# Check credit balance
curl http://localhost:8787/health | jq .creditPool

# If low, top up at https://app.sokosumi.com/billing
```

### 4. Deploy

```bash
# Set production secrets
wrangler secret put SOKOSUMI_API_KEY
wrangler secret put TEMPO_RECIPIENT_ADDRESS

# Deploy to production
npm run deploy
```

## Testnet vs Mainnet Comparison

| Aspect | Testnet | Mainnet |
|--------|---------|---------|
| **Currency** | pathUSD (test tokens) | USDC (real money) |
| **Currency Address** | `0x20c0...0000` | `0x20C0...8b50` |
| **Chain ID** | 42431 | 4217 |
| **Wallet Funding** | Faucet/test funds | Real USDC deposit |
| **Risk** | Zero financial risk | Real payments |
| **Use Case** | Development/testing | Production |
| **Config** | `TEMPO_TESTNET="true"` | `TEMPO_TESTNET="false"` |

## Testing Checklist

Before deploying to production, verify:

- [ ] All free endpoints return correct data
- [ ] Paid endpoints return 402 on first request
- [ ] Payment with testnet wallet succeeds
- [ ] 402 → payment → 200 flow works end-to-end
- [ ] Job creation charges correct amount
- [ ] Read operations charge $0.01 pathUSD
- [ ] Dynamic pricing works (agent credits × 1.05)
- [ ] Response headers are correct (Retry-After, Receipt, etc.)
- [ ] Error handling works (invalid JSON, missing fields, etc.)
- [ ] Logs show payment verification
- [ ] Sokosumi API integration works
- [ ] Credit pool monitoring works

## Advanced Testing

### Test Different Agent Costs

```bash
# Find agents with different credit costs
curl http://localhost:8787/agents | jq '.data[] | {id, name, credits}'

# Test dynamic pricing calculation
# Expected: (agent.credits × $1.00) × 1.05
```

### Test Error Scenarios

```bash
# Invalid agent ID
npx mppx http://localhost:8787/agents/invalid_id/jobs \
  --method POST \
  --body '{"input_data":[{"key":"brief","value":"test"}]}'
# Expected: 404 Not Found

# Invalid JSON body
npx mppx http://localhost:8787/agents/<AGENT_ID>/jobs \
  --method POST \
  --body 'not json'
# Expected: 400 Bad Request

# Missing required field
npx mppx http://localhost:8787/agents/<AGENT_ID>/jobs \
  --method POST \
  --body '{}'
# Expected: 400 Bad Request
```

### Test Task/Coworker Workflow

```bash
# List coworkers
curl http://localhost:8787/coworkers | jq

# Create task ($0.05 pathUSD)
TASK_RESPONSE=$(npx mppx http://localhost:8787/tasks \
  --method POST \
  --body '{"name":"Test Task","status":"open"}')

TASK_ID=$(echo "$TASK_RESPONSE" | jq -r '.data.id')

# Add job to task (dynamic pricing)
npx mppx "http://localhost:8787/tasks/$TASK_ID/jobs" \
  --method POST \
  --body "{\"agentId\":\"$AGENT_ID\",\"input_data\":[{\"key\":\"brief\",\"value\":\"test\"}]}"

# Get task status ($0.01 pathUSD)
npx mppx "http://localhost:8787/tasks/$TASK_ID" | jq
```

## Resources

- **Tempo Documentation**: https://tempo.xyz/SKILL.md
- **MPP Protocol**: https://mpp.dev/llms-full.txt
- **Sokosumi Docs**: https://docs.sokosumi.com
- **mppx GitHub**: https://github.com/tempoplatform/mppx

## Need Help?

1. Check the main README.md for general setup
2. Review IMPLEMENTATION_SUMMARY.md for architecture
3. Inspect logs with `wrangler tail`
4. Test Sokosumi API directly (see v1.json for endpoint reference)
5. Reach out to Tempo/Sokosumi support for testnet-specific issues

---

**Happy Testing!** 🧪
