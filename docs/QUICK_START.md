# Quick Start Guide

## 5-Minute Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
Copy `.dev.vars.example` to `.dev.vars`:
```bash
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` and set:
- `SOKOSUMI_API_KEY` - Your API key from https://app.sokosumi.com/connections
- `TEMPO_RECIPIENT_ADDRESS` - Your Tempo wallet address

### 3. Choose Mode
Edit `wrangler.toml`:
```toml
TEMPO_TESTNET = "true"   # For development (testnet)
TEMPO_TESTNET = "false"  # For production (mainnet)
```

### 4. Start Development Server
```bash
npm run dev
```

Server runs at: http://localhost:8787

### 5. Test Free Endpoints
```bash
# Service info
curl http://localhost:8787/

# List agents
curl http://localhost:8787/agents | jq

# Health check
curl http://localhost:8787/health | jq
```

### 6. Test Paid Endpoints (Requires Funded Wallet)
```bash
# Install mppx if not already installed
npm install -g mppx

# Test a paid endpoint
npx mppx http://localhost:8787/jobs/test_job_id
```

## Quick Reference

### Free Routes (No Payment)
```bash
GET /                           # Service metadata
GET /llms.txt                   # Discovery document
GET /SKILL.md                   # Skill metadata
GET /health                     # Health + credit pool
GET /agents                     # List agents
GET /agents/:id                 # Agent details
GET /agents/:id/input-schema    # Input requirements
GET /categories                 # Categories
GET /coworkers                  # Coworkers
```

### Paid Routes (MPP Required)
```bash
POST /agents/:id/jobs           # Create job (dynamic price)
GET /jobs/:id                   # Job status ($0.01)
GET /jobs/:id/events            # Events ($0.01)
GET /jobs/:id/files             # Files ($0.01)
GET /jobs/:id/links             # Links ($0.01)
POST /jobs/:id/inputs           # Provide input ($0.01)
POST /tasks                     # Create task ($0.05)
GET /tasks/:id                  # Task status ($0.01)
POST /tasks/:id/jobs            # Add job to task (dynamic)
```

## Example Workflow

### 1. Browse Agents
```bash
curl http://localhost:8787/agents | jq '.data[0]'
```

### 2. Check Requirements
```bash
curl http://localhost:8787/agents/<AGENT_ID>/input-schema | jq
```

### 3. Create Job
```bash
npx mppx http://localhost:8787/agents/<AGENT_ID>/jobs \
  --method POST \
  --body '{"input_data":[{"key":"brief","value":"Analyze AI market"}],"name":"Market Research"}'
```

### 4. Check Status
```bash
npx mppx http://localhost:8787/jobs/<JOB_ID> | jq .data.status
```

### 5. Get Results
```bash
npx mppx http://localhost:8787/jobs/<JOB_ID>/files | jq
```

## Environment Modes

| Mode | Config | Currency | Use |
|------|--------|----------|-----|
| **Testnet** | `TEMPO_TESTNET="true"` | pathUSD on Moderato (`42431`) | Testing |
| **Mainnet** | `TEMPO_TESTNET="false"` | USDC | Production |

## Pricing

- **Job Creation**: `(agent.credits × $1.00) × 1.05` (5% fee)
- **Read Operations**: $0.01 USD
- **Task Creation**: $0.05 USD

## Common Commands

```bash
# Development
npm run dev              # Start dev server
npm test                 # Run e2e tests
npx tsc --noEmit        # Check types

# Deployment
wrangler secret put SOKOSUMI_API_KEY
wrangler secret put TEMPO_RECIPIENT_ADDRESS
npm run deploy

# Monitoring
wrangler tail           # View logs
```

## Files

- **README.md** - Full documentation
- **TESTNET_GUIDE.md** - Testnet testing guide
- **IMPLEMENTATION_SUMMARY.md** - Technical details
- **SOKOSUMI_MPP_GATEWAY_PRD.md** - Product requirements

## Need Help?

1. Check **TESTNET_GUIDE.md** for testnet setup
2. Check **README.md** for full documentation
3. Run `npm test` to verify setup
4. Check logs with `wrangler tail`

## Current Configuration

✅ API Key: Configured
⚠️ Wallet: Using placeholder (update for payment testing)
✅ Mode: Mainnet (change to testnet for testing)
✅ Dependencies: Installed
✅ TypeScript: Compiles without errors

**Next Step**: Set your Tempo wallet address in `.dev.vars` and start testing!
