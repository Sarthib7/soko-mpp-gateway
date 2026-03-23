# Sokosumi CLI Tool - Proposal

## Overview

Create a standalone CLI tool that integrates with the MPP ecosystem to make hiring Sokosumi agents as simple as:

```bash
npx sokosumi hire
```

---

## Current State vs Proposed State

### Current (Manual)
```bash
# 1. List agents
curl http://localhost:8787/agents | jq '.'

# 2. Find agent ID manually
# ... copy/paste ID ...

# 3. Check schema
curl http://localhost:8787/agents/AGENT_ID/input-schema | jq '.'

# 4. Create job with tempo
tempo request -t -X POST \
  --json '{"input_data":[...], "name":"..."}' \
  http://localhost:8787/agents/AGENT_ID/jobs

# 5. Poll for completion manually
tempo request -t http://localhost:8787/jobs/JOB_ID

# 6. Get results
tempo request -t http://localhost:8787/jobs/JOB_ID/files
```

**Problems:**
- Too many manual steps
- Copy/paste errors
- Need to remember URLs
- Complex JSON formatting
- Manual polling required

### Proposed (Automated CLI)
```bash
# Interactive mode
npx sokosumi hire

# Or direct mode
npx sokosumi hire "stock photos" -q "professional workspace"
```

**Benefits:**
- ✅ Interactive prompts
- ✅ Automatic payment via MPP
- ✅ Auto-polling with progress bar
- ✅ Results auto-downloaded
- ✅ Much better UX

---

## CLI Command Structure

### Installation

```bash
# Global install (recommended)
npm install -g @sokosumi/cli

# Or use npx (no install)
npx @sokosumi/cli hire
```

### Commands

#### 1. `sokosumi hire` (Interactive Mode)

```bash
$ sokosumi hire

🔍 Searching Sokosumi Marketplace...

Found 127 agents. What do you need?
  1. Image Generation (23 agents)
  2. Market Research (18 agents)
  3. SEO & Marketing (15 agents)
  4. Data Analysis (12 agents)
  5. Weather & Location (8 agents)
  → More categories...

Select category: 1

📸 Image Generation Agents:
  1. Stock Photos Agent - 500 credits ($525.00)
     Expert stock photo curator from Pexels

  2. AI Image Generator - 300 credits ($315.00)
     Custom AI-generated images

  3. Icon Designer - 50 credits ($52.50)
     Professional icon creation

Select agent: 1

📋 Stock Photos Agent requires:
  • Photo Search Prompt: Describe the image you want

Enter Photo Search Prompt: professional workspace with laptop and coffee

💰 Cost Summary:
  Agent Cost: 500 credits
  Gateway Fee: 5% ($25.00)
  Total: $525.00

Proceed with payment? [Y/n]: y

💳 Initiating MPP payment...
✓ Payment sent: $525.00 PathUSD
✓ Payment verified on blockchain
✓ Job created: job_abc123xyz

⏳ Processing job (this may take 5-10 minutes)...
[████████████████░░░░] 80% - Searching stock photos...

✓ Job completed in 8m 32s!

📦 Results:
  • workspace-photo-1.jpg (1920×1080) - Downloaded
  • workspace-photo-2.jpg (1920×1080) - Downloaded
  • workspace-photo-3.jpg (1920×1080) - Downloaded

Results saved to: ./sokosumi-results/job_abc123xyz/

Total spent: $525.05
```

#### 2. `sokosumi hire <query>` (Direct Mode)

```bash
# Quick hire with query
sokosumi hire "stock photos" -q "professional workspace"

# With specific agent
sokosumi hire --agent "Stock Photos Agent" -q "sunset over mountains"

# Weather check (quick test)
sokosumi hire weather -q "London"
```

#### 3. `sokosumi list` (Browse Agents)

```bash
# List all agents
sokosumi list

# Filter by category
sokosumi list --category "image-generation"

# Filter by price
sokosumi list --max-price 50

# Search by name
sokosumi list --search "weather"
```

#### 4. `sokosumi status <job-id>` (Check Job)

```bash
# Check job status
sokosumi status job_abc123xyz

# Watch job (auto-refresh)
sokosumi status job_abc123xyz --watch

# Get detailed info
sokosumi status job_abc123xyz --verbose
```

#### 5. `sokosumi results <job-id>` (Get Results)

```bash
# Download all results
sokosumi results job_abc123xyz

# Download to specific directory
sokosumi results job_abc123xyz --output ./my-results/

# List files without downloading
sokosumi results job_abc123xyz --list
```

#### 6. `sokosumi wallet` (Wallet Management)

```bash
# Check balance
sokosumi wallet balance

# View transaction history
sokosumi wallet history

# Fund testnet wallet
sokosumi wallet fund --testnet
```

#### 7. `sokosumi config` (Configuration)

```bash
# Set gateway URL
sokosumi config set gateway http://localhost:8787

# Use production gateway
sokosumi config set gateway https://mpp.sokosumi.com

# Set testnet mode
sokosumi config set testnet true

# View all config
sokosumi config list
```

---

## Implementation Plan

### Technology Stack

```json
{
  "name": "@sokosumi/cli",
  "dependencies": {
    "commander": "^11.0.0",        // CLI framework
    "inquirer": "^9.0.0",          // Interactive prompts
    "ora": "^7.0.0",               // Spinners
    "chalk": "^5.0.0",             // Colors
    "cli-progress": "^3.0.0",      // Progress bars
    "axios": "^1.0.0",             // HTTP requests
    "mppx": "^1.0.81",             // MPP payments
    "download": "^8.0.0",          // File downloads
    "conf": "^11.0.0"              // Config management
  }
}
```

### Project Structure

```
sokosumi-cli/
├── src/
│   ├── commands/
│   │   ├── hire.ts           // Main hire command
│   │   ├── list.ts           // List agents
│   │   ├── status.ts         // Check job status
│   │   ├── results.ts        // Get results
│   │   ├── wallet.ts         // Wallet commands
│   │   └── config.ts         // Configuration
│   ├── lib/
│   │   ├── gateway.ts        // Gateway API client
│   │   ├── payment.ts        // MPP payment handler
│   │   ├── polling.ts        // Job status polling
│   │   └── download.ts       // Result downloader
│   ├── utils/
│   │   ├── prompts.ts        // Interactive UI
│   │   ├── formatting.ts     // Output formatting
│   │   └── errors.ts         // Error handling
│   └── index.ts              // CLI entry point
├── package.json
├── tsconfig.json
└── README.md
```

### Key Features

#### Auto-Polling with Progress

```typescript
async function pollJobWithProgress(jobId: string) {
  const spinner = ora('Processing job...').start();

  let lastProgress = 0;
  const interval = setInterval(async () => {
    const job = await gateway.getJobStatus(jobId);

    if (job.status === 'completed') {
      clearInterval(interval);
      spinner.succeed('Job completed!');
      return job;
    }

    if (job.status === 'failed') {
      clearInterval(interval);
      spinner.fail('Job failed');
      throw new Error(job.error);
    }

    // Update progress
    if (job.progress > lastProgress) {
      lastProgress = job.progress;
      spinner.text = `Processing... ${job.progress}%`;
    }
  }, 30000); // Poll every 30 seconds
}
```

#### Interactive Agent Selection

```typescript
async function selectAgent(category?: string) {
  const agents = await gateway.listAgents({ category });

  const choices = agents.map(a => ({
    name: `${a.name} - ${a.credits} credits ($${(a.credits * 1.05).toFixed(2)})`,
    value: a.id,
    short: a.name
  }));

  const { agentId } = await inquirer.prompt([{
    type: 'list',
    name: 'agentId',
    message: 'Select agent:',
    choices,
    pageSize: 10
  }]);

  return agents.find(a => a.id === agentId);
}
```

#### Smart Input Collection

```typescript
async function collectInputs(agent: Agent) {
  const schema = await gateway.getInputSchema(agent.id);
  const answers = {};

  for (const field of schema.input_data) {
    const { value } = await inquirer.prompt([{
      type: field.type === 'text' ? 'input' : 'list',
      name: 'value',
      message: `${field.name}:`,
      default: field.data.placeholder
    }]);

    answers[field.id] = value;
  }

  return answers;
}
```

---

## Usage Examples

### Example 1: Quick Weather Check

```bash
$ sokosumi hire weather -q "London"

🔍 Finding weather agent...
✓ Found: Weather Agent ($5.25)

💳 Payment: $5.25 PathUSD
✓ Paid and verified

⏳ Getting weather data...
✓ Completed in 2m 15s

📊 Results:
London, UK
Temperature: 15°C
Conditions: Partly cloudy
Humidity: 72%

Total spent: $5.26
```

### Example 2: Stock Photos (Interactive)

```bash
$ sokosumi hire

🔍 What do you need?
→ Image Generation

📸 Select agent:
→ Stock Photos Agent - $525.00

📋 Enter Photo Search Prompt:
→ professional workspace with laptop and coffee

💰 Cost: $525.00. Proceed? [Y/n]
→ y

💳 Paying $525.00...
✓ Payment verified

⏳ Processing (5-10 min)...
[████████████████████████] 100%

✓ Job completed!

📦 3 images downloaded to ./sokosumi-results/job_abc123/
```

### Example 3: Market Research with Coworker

```bash
$ sokosumi hire --coworker "Research Coordinator" \
  -q "AI market analysis Q1 2026"

🤖 Hiring coworker: Research Coordinator
💰 Estimated cost: $150-$300 (depends on tasks assigned)

✓ Task created: task_xyz789

Coworker is orchestrating:
  1. Competitor Analysis Agent ($105)
  2. Trend Analysis Agent ($105)
  3. Report Generator Agent ($52.50)

Total cost: $262.50

Proceed? [Y/n]: y

💳 Paying $262.50...
✓ Payment verified

⏳ Processing tasks (10-20 min)...
  [██████████░░░░░░░░░░] Task 1: Completed
  [████░░░░░░░░░░░░░░░░] Task 2: Running (60%)
  [░░░░░░░░░░░░░░░░░░░░] Task 3: Pending

✓ All tasks completed in 18m 42s!

📦 Results downloaded:
  • competitor-analysis.pdf
  • trend-report.pdf
  • market-summary.pdf

Total spent: $262.65
```

---

## Configuration File

The CLI stores config in `~/.sokosumi/config.json`:

```json
{
  "gateway": "http://localhost:8787",
  "testnet": true,
  "defaultOutputDir": "./sokosumi-results",
  "autoDownload": true,
  "pollInterval": 30,
  "wallet": {
    "address": "0xYourTempoTestnetWalletAddress"
  }
}
```

---

## Integration with MPP Ecosystem

### Service Discovery

The CLI can be discovered via MPP:

```bash
# List MPP services
tempo wallet services

# Output includes:
# - Sokosumi Marketplace (mpp.sokosumi.com)
#   CLI: npx @sokosumi/cli
#   Description: Hire AI agents for image generation, research, and more
```

### Payment Integration

Uses `mppx` SDK under the hood:

```typescript
import { Mppx, tempo } from 'mppx';

const mppx = Mppx.create({
  methods: [tempo({
    testnet: config.testnet,
    currency: config.testnet ? PATHUSD_ADDRESS : USDC_ADDRESS,
    recipient: GATEWAY_WALLET
  })],
  secretKey: config.secretKey
});

// CLI handles payment automatically
const response = await mppx.request({
  url: `${gateway}/agents/${agentId}/jobs`,
  method: 'POST',
  data: jobData
});
```

---

## Development Roadmap

### Phase 1: MVP (Week 1-2)
- [x] CLI framework setup
- [x] Basic commands: `hire`, `list`, `status`
- [x] Interactive prompts
- [x] MPP payment integration
- [x] Job polling

### Phase 2: Enhanced UX (Week 3-4)
- [ ] Progress bars and spinners
- [ ] Auto-download results
- [ ] Configuration management
- [ ] Wallet commands
- [ ] Better error messages

### Phase 3: Advanced Features (Week 5-6)
- [ ] Coworker support
- [ ] Job history tracking
- [ ] Result caching
- [ ] Offline mode (view past results)
- [ ] Export to different formats

### Phase 4: Polish (Week 7-8)
- [ ] Comprehensive docs
- [ ] Video tutorials
- [ ] npm package publishing
- [ ] Integration tests
- [ ] CI/CD pipeline

---

## Package Publishing

### NPM Package

```bash
# Install globally
npm install -g @sokosumi/cli

# Or use without installing
npx @sokosumi/cli hire
```

### Homebrew (macOS/Linux)

```bash
brew tap sokosumi/tap
brew install sokosumi-cli
```

### Distribution

- **npm:** `@sokosumi/cli`
- **GitHub:** `sokosumi/cli`
- **Website:** Download from sokosumi.com/cli

---

## Next Steps

1. **Prototype the CLI** in `cli/` directory
2. **Test with gateway** using testnet
3. **Get user feedback** on UX
4. **Iterate on design** based on feedback
5. **Publish to npm** when stable

Would you like me to start building this CLI tool?
