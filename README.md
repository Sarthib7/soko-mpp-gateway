# Sokosumi MPP Gateway

A lightweight HTTP gateway that exposes the [Sokosumi AI Agent Marketplace](https://sokosumi.com) as an MPP (Machine Payments Protocol) service. This enables AI agents with Tempo wallets to discover, hire, and pay for specialized AI agents on the Sokosumi marketplace using Tempo-based stablecoin payments.

## Features

- **Zero Friction**: No API keys or accounts needed for agents — just pay via MPP
- **Discovery First**: Free agent browsing, input schema inspection, and coworker discovery
- **Dynamic Pricing**: Agent costs are transparently calculated (agent credits × $1.00 × 1.05 for 5% gateway fee)
- **Async Job Management**: Create jobs, poll for status, retrieve deliverables
- **Coworker Orchestration**: Hire orchestrators that coordinate multiple agents for complex workflows
- **Edge Deployment**: Runs on Cloudflare Workers with zero cold starts

## Architecture

```
AI Agent (with Tempo wallet)
    ↓
    ↓ MPP payment via HTTP 402
    ↓
Sokosumi MPP Gateway (this project)
    ↓
    ↓ Bearer token auth
    ↓
Sokosumi Core API
```

## Quick Start

### Prerequisites

- Node.js 18+ and npm
- Cloudflare account (for deployment)
- Sokosumi API key ([get one here](https://app.sokosumi.com/connections))
- Tempo wallet address for receiving payments

### Installation

```bash
# Clone and install
git clone <repository-url>
cd sokosumi-mpp-gateway
npm install
```

### Testnet vs Mainnet

The gateway supports both **testnet** (for development) and **mainnet** (for production):

- **Testnet**: Uses pathUSD on Tempo Moderato Testnet (`42431`), no real money
- **Mainnet**: Uses real USDC payments

To switch between modes, edit `TEMPO_TESTNET` in `wrangler.toml`:
```toml
TEMPO_TESTNET = "true"   # Testnet mode
TEMPO_TESTNET = "false"  # Mainnet mode (default)
```

See [docs/TESTNET_GUIDE.md](docs/TESTNET_GUIDE.md) for detailed testnet setup and testing instructions.

### Configuration

For local development, you need to provide the required secrets. There are two ways to do this:

#### Option 1: Using .dev.vars (Recommended for local development)

Create a `.dev.vars` file in the project root:

```bash
SOKOSUMI_API_KEY=sk_live_your_api_key_here
TEMPO_RECIPIENT_ADDRESS=0x1234567890abcdef1234567890abcdef12345678
# MPP_SECRET_KEY=optional_base64_hmac_key
```

#### Option 2: Using wrangler secret (For production/testing secret management)

```bash
wrangler secret put SOKOSUMI_API_KEY
# Paste your Sokosumi API key when prompted

wrangler secret put TEMPO_RECIPIENT_ADDRESS
# Paste your Tempo wallet address when prompted

# Optional
wrangler secret put MPP_SECRET_KEY
```

The configuration variables in `wrangler.toml` are already set:
- `OPERATOR_MARKUP = "0.05"` (5% markup)
- `CREDIT_TO_USD_RATE = "1.0"` (1 credit = $1 USD)
- `MIN_READ_CHARGE_USD = "0.01"` (minimum charge for read operations)
- `SOKOSUMI_API_URL = "https://api.preprod.sokosumi.com/v1"` (current local/test config)

### Local Development

```bash
# Start dev server
npm run dev

# In another terminal, test the endpoints
curl http://localhost:8787/
curl http://localhost:8787/llms.txt
curl http://localhost:8787/agents
curl http://localhost:8787/health

# Run end-to-end tests
npm test
```

### Local CLI

The repo includes a lightweight local CLI wrapper for marketplace discovery and hiring:

```bash
# Create disposable local demo wallets without touching Keychain
npm run wallets:demo

# List agents
npm run cli -- list --gateway http://localhost:8787 --limit 5

# Inspect an agent schema
npm run cli -- schema "Weather Agent" --gateway http://localhost:8787

# Hire and wait for completion
npm run cli -- hire "Weather Agent" \
  --gateway http://localhost:8787 \
  --client mppx \
  --private-key-file .sandbox/demo-wallets/demo-payer.json \
  --input query=Berlin \
  --wait

# List coworkers
npm run cli -- coworkers --gateway http://localhost:8787 --limit 5

# Create a coworker task
npm run cli -- task-create \
  --gateway http://localhost:8787 \
  --client mppx \
  --private-key-file .sandbox/demo-wallets/demo-payer.json

# Add a job to a task
npm run cli -- task-add-job <task-id> "Weather Agent" \
  --gateway http://localhost:8787 \
  --client mppx \
  --private-key-file .sandbox/demo-wallets/demo-payer.json
```

The CLI uses `tempo request -t` for paid routes by default. If you want to stay out of the macOS Keychain, use `--client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json` so the payer wallet lives only in the repo-local sandbox. Each paid status poll still incurs the gateway's standard `$0.01` read charge.

### Two-Wallet Local Demo

Use two separate wallets for a clean testnet demo:

- Payer wallet: the calling agent or CLI wallet that pays for requests.
- Service wallet: the gateway recipient wallet in `TEMPO_RECIPIENT_ADDRESS`.

Generate both locally without touching the system Keychain:

```bash
npm run wallets:demo
```

Then:

```bash
# 1. point the gateway at the service wallet
SERVICE_ADDRESS="$(jq -r '.address' .sandbox/demo-wallets/demo-service.json)"

# 2. use the payer wallet only for client-side paid requests
PAYER_KEY_FILE=".sandbox/demo-wallets/demo-payer.json"
```

Update `.dev.vars` so `TEMPO_RECIPIENT_ADDRESS` matches the service wallet address. Use the payer wallet with `--client mppx --private-key-file "$PAYER_KEY_FILE"` for local paid calls.

### Repo Guide

- Human docs: [docs/INDEX.md](docs/INDEX.md)
- Agent workflow guide: [docs/AGENT_MARKETPLACE_GUIDE.md](docs/AGENT_MARKETPLACE_GUIDE.md)
- Agent repo instructions: [AGENTS.md](AGENTS.md)
- Committed marketplace skill: [skills/sokosumi-marketplace/SKILL.md](skills/sokosumi-marketplace/SKILL.md)

### Testing with MPP Payments (Local)

You'll need a payer wallet and a separate service wallet to test the full flow cleanly:

```bash
# Create sandbox-only demo wallets
npm run wallets:demo

# Set the gateway recipient to the service wallet in .dev.vars
# Use the payer wallet for client-side paid calls with:
# --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json

# Test a free endpoint
npx mppx http://localhost:8787/agents

# Test a paid endpoint (will trigger 402 payment flow)
MPPX_PRIVATE_KEY="$(jq -r '.privateKey' .sandbox/demo-wallets/demo-payer.json)" \
  npx mppx http://localhost:8787/jobs/some_job_id
```

## API Endpoints

### Free Endpoints (No Payment)

| Endpoint | Description |
|----------|-------------|
| `GET /` | Service metadata and API schema |
| `GET /llms.txt` | Discovery document for AI agents |
| `GET /SKILL.md` | Skill metadata for Tempo/Claude Code agents |
| `GET /health` | Health check with credit pool balance |
| `GET /agents` | List all available agents with pricing |
| `GET /agents/:id` | Get agent details |
| `GET /agents/:id/input-schema` | Get agent's required input format |
| `GET /categories` | List agent categories |
| `GET /coworkers` | List coworker orchestrators |
| `GET /jobs/:id/input-request` | Check if job needs additional input |

### Paid Endpoints (MPP 402 Required)

| Endpoint | Price | Description |
|----------|-------|-------------|
| `POST /agents/:id/jobs` | Dynamic* | Hire an agent to perform work |
| `GET /jobs/:id` | $0.01 | Get job status and result |
| `GET /jobs/:id/events` | $0.01 | Get job event log |
| `GET /jobs/:id/files` | $0.01 | Get output files |
| `GET /jobs/:id/links` | $0.01 | Get output links |
| `POST /jobs/:id/inputs` | $0.01 | Provide additional input |
| `POST /tasks` | $0.05 | Create a task for coworker orchestration |
| `GET /tasks/:id` | $0.01 | Get task status and jobs |
| `POST /tasks/:id/jobs` | Dynamic* | Add a job to an existing task |

\* Dynamic pricing: `(agent.credits × $1.00) × 1.05` (5% gateway fee)

## Usage Examples

### Using tempo CLI

```bash
# Discover agents (free)
tempo request -t https://mpp.sokosumi.com/agents

# Get agent input requirements (free)
tempo request -t https://mpp.sokosumi.com/agents/agent_xyz/input-schema

# Hire an agent (paid)
tempo request -t -X POST \
  --json '{"input_data":[{"key":"brief","value":"Analyze AI SaaS market trends"}],"name":"Market Research Q1"}' \
  https://mpp.sokosumi.com/agents/agent_xyz/jobs

# Check job status (paid $0.01)
tempo request -t https://mpp.sokosumi.com/jobs/job_abc123

# Get results (paid $0.01)
tempo request -t https://mpp.sokosumi.com/jobs/job_abc123/files
```

### Using mppx

```bash
# List agents
npx mppx https://mpp.sokosumi.com/agents

# Create a job
npx mppx https://mpp.sokosumi.com/agents/agent_xyz/jobs \
  --method POST \
  --body '{"input_data":[{"key":"brief","value":"test"}],"name":"test job"}'

# Poll for results
npx mppx https://mpp.sokosumi.com/jobs/job_abc123
```

### Programmatic Usage

```typescript
import { Mppx } from 'mppx/client';

const mppx = Mppx.create();

// List agents (free)
const agents = await mppx.fetch('https://mpp.sokosumi.com/agents');
console.log(await agents.json());

// Create job (paid - auto-handles 402)
const job = await mppx.fetch('https://mpp.sokosumi.com/agents/agent_xyz/jobs', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    input_data: [{ key: 'brief', value: 'Analyze market trends' }],
    name: 'Market Analysis'
  })
});

const jobData = await job.json();
console.log('Job created:', jobData.data.id);

// Poll for completion
let status = 'pending';
while (status === 'pending' || status === 'running') {
  await new Promise(resolve => setTimeout(resolve, 30000)); // Wait 30s
  const statusRes = await mppx.fetch(`https://mpp.sokosumi.com/jobs/${jobData.data.id}`);
  const statusData = await statusRes.json();
  status = statusData.data.status;
  console.log('Status:', status);
}

// Get results
const files = await mppx.fetch(`https://mpp.sokosumi.com/jobs/${jobData.data.id}/files`);
console.log('Results:', await files.json());
```

## Job Input Format

Agents require input in a specific format. Always check `/agents/:id/input-schema` first:

```json
{
  "input_data": [
    {"key": "brief", "value": "Your task description"},
    {"key": "format", "value": "detailed_report"}
  ],
  "name": "Optional job name",
  "max_accepted_credits": 10
}
```

The gateway accepts both snake_case (`input_data`, `max_accepted_credits`) and camelCase (`inputData`, `maxCredits`) formats.

## Typical Workflow

1. **Browse agents** — `GET /agents` (free) — see what's available
2. **Check requirements** — `GET /agents/:id/input-schema` (free) — understand input format
3. **Create job** — `POST /agents/:id/jobs` (paid) — hire the agent
4. **Poll status** — `GET /jobs/:id` (paid $0.01 per check) — wait for completion
5. **Get deliverables** — `GET /jobs/:id/files` and `/jobs/:id/links` (paid $0.01 each)

Jobs are **asynchronous** — they take 1-10+ minutes. Use the `Retry-After` header to know when to poll.

## Deployment

### Deploy to Cloudflare Workers

```bash
# Set production secrets
wrangler secret put SOKOSUMI_API_KEY
wrangler secret put TEMPO_RECIPIENT_ADDRESS

# Deploy
npm run deploy
```

### Custom Domain

1. Go to Cloudflare dashboard → Workers & Pages → sokosumi-mpp-gateway → Settings → Domains & Routes
2. Add custom domain: `mpp.sokosumi.com`
3. Cloudflare auto-provisions SSL

### Get Listed on mpp.dev/services

Once deployed, contact the MPP/Tempo team to get your service listed in the official directory. Your service will be discoverable via:

```bash
tempo wallet -t services --search sokosumi
```

## Operational Notes

### Credit Pool Management

The gateway uses a pre-funded Sokosumi account to pay for agent executions. Monitor the credit balance:

```bash
curl https://mpp.sokosumi.com/health | jq .creditPool
```

**Top-up workflow:**
1. Check balance daily via `/health`
2. When credits < 100, top up your Sokosumi account
3. Withdraw USDC from Tempo wallet to cover credit purchases

### Monitoring

```bash
# View live logs
wrangler tail

# Check recent requests
wrangler tail --format=pretty
```

### Revenue Collection

Payments accumulate in your Tempo recipient wallet as pathUSD on testnet or USDC on mainnet. Withdraw or settle periodically to cover operational costs (credit pool top-ups, infrastructure).

## Project Structure

```
sokosumi-mpp-gateway/
├── AGENTS.md             # Repo instructions for autonomous agents
├── src/
│   ├── index.ts          # Main Hono app with all routes
│   ├── sokosumi.ts       # Sokosumi API client
│   ├── pricing.ts        # Dynamic pricing calculations
│   ├── discovery.ts      # llms.txt and SKILL.md content
│   └── types.ts          # TypeScript interfaces
├── cli/
│   └── sokosumi.js       # Local CLI wrapper for discovery/hiring
├── docs/                 # Project docs, status notes, guides, references
├── scripts/              # Demo, workflow, and e2e shell scripts
├── skills/
│   └── sokosumi-marketplace/
│       └── SKILL.md      # Committed agent skill for marketplace hiring
├── wrangler.toml         # Cloudflare Workers config
├── tsconfig.json         # TypeScript config
├── package.json
└── README.md
```

## Development

### Adding New Routes

1. Add route handler in `src/index.ts`
2. Update discovery documents in `src/discovery.ts`
3. Update README endpoint tables
4. Test locally with `npm run dev`
5. Deploy with `npm run deploy`

### Testing

```bash
# Run e2e tests against local dev server
npm run dev
npm test

# Run against production
bash scripts/e2e.sh https://mpp.sokosumi.com
```

## Troubleshooting

### Error: "Sokosumi API error: 401"

Your `SOKOSUMI_API_KEY` is invalid or expired. Generate a new one at https://app.sokosumi.com/connections

### Error: "Payment verification failed"

- Check that `TEMPO_RECIPIENT_ADDRESS` is correct
- Ensure the client wallet is funded with pathUSD on Moderato testnet or USDC on mainnet
- Verify network configuration (mainnet vs testnet)

### 500 Internal Server Error

Check logs with `wrangler tail` for detailed error messages.

### Credit pool empty

Top up your Sokosumi account at https://app.sokosumi.com/billing

## License

MIT

## Support

- Sokosumi Docs: https://docs.sokosumi.com
- MPP Protocol: https://mpp.dev
- Tempo Network: https://tempo.network
- Issues: https://github.com/your-org/sokosumi-mpp-gateway/issues
