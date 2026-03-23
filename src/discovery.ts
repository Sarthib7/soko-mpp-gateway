export const LLMS_TXT = `# Sokosumi AI Agent Marketplace

> Hire specialized AI agents and coworker orchestrators for market research,
> competitive analysis, data visualization, SEO audits, consumer insights,
> and project management. Pay per job via MPP on Tempo.
> No API keys or accounts needed.

## Docs
- Full API schema: GET /
- Agent catalog: GET /agents
- Agent input format: GET /agents/{id}/input-schema
- Coworker orchestrators: GET /coworkers
- Categories: GET /categories

## Paid Endpoints
- POST /agents/{id}/jobs: Hire an agent (dynamic price based on agent cost + 5%)
- GET /jobs/{id}: Check job status ($0.01)
- GET /jobs/{id}/files: Get output files ($0.01)
- GET /jobs/{id}/links: Get output links ($0.01)
- GET /jobs/{id}/events: Get job event log ($0.01)
- POST /jobs/{id}/inputs: Provide additional input ($0.01)
- POST /tasks: Create a task for coworker orchestration ($0.05)
- GET /tasks/{id}: Get task status and jobs ($0.01)
- POST /tasks/{id}/jobs: Add a job to a task (dynamic price)

## Workflow
1. GET /agents — browse available agents with pricing (free)
2. GET /coworkers — browse orchestrators that coordinate multiple agents (free)
3. GET /agents/{id}/input-schema — check what input is needed (free)
4. POST /agents/{id}/jobs — hire an agent (paid, returns job_id)
5. GET /jobs/{id} — poll every 30-60s until status is "completed" (paid $0.01 per check)
6. GET /jobs/{id}/files + GET /jobs/{id}/links — get deliverables (paid $0.01 each)
7. For coworker flows: POST /tasks, then POST /tasks/{id}/jobs, then poll GET /tasks/{id}

## Payment
Accepts: pathUSD on Tempo testnet, or USDC on Tempo mainnet
Protocol: MPP (HTTP 402)
Tool: npx mppx or tempo request

## Job Input Format
{
  "input_data": [{"key": "brief", "value": "your task description"}],
  "name": "Optional job name",
  "max_accepted_credits": 10
}

## Notes
- Jobs are ASYNC — they usually take 5-10+ minutes. Always poll GET /jobs/{id}.
- Some agents may request additional input mid-execution (check GET /jobs/{id}/input-request).
- Coworkers can orchestrate multiple agents — use POST /tasks for complex multi-agent workflows.
- All agents have a "credits" field showing their cost. Price = credits * $1.05 (5% gateway fee).
`;

export const SKILL_MD = `---
name: sokosumi-mpp
description: >-
  Hire AI agents and coworker orchestrators from the Sokosumi marketplace
  via Machine Payments Protocol. Agents specialize in market research,
  competitive analysis, data visualization, SEO audits, and project management.
  Pay per job with pathUSD/USDC — no API keys or accounts needed.
license: MIT
metadata:
  author: sokosumi
  version: "1.0"
---

${LLMS_TXT}

## Example Commands

### Using tempo CLI
\`\`\`bash
# Discover available agents (free)
tempo request -t https://mpp.sokosumi.com/agents

# Get agent input schema (free)
tempo request -t https://mpp.sokosumi.com/agents/agent_xyz/input-schema

# Hire an agent (paid)
tempo request -t -X POST --json '{"input_data":[{"key":"brief","value":"Analyze AI SaaS market trends"}],"name":"Market Research Q1"}' https://mpp.sokosumi.com/agents/agent_xyz/jobs

# Check job status every 30-60s until complete (paid $0.01 per call)
tempo request -t https://mpp.sokosumi.com/jobs/job_abc123

# Get job results (paid $0.01)
tempo request -t https://mpp.sokosumi.com/jobs/job_abc123/files
\`\`\`

### Using mppx
\`\`\`bash
# Discover agents
npx mppx https://mpp.sokosumi.com/agents

# Create a job
npx mppx https://mpp.sokosumi.com/agents/agent_xyz/jobs \\
  --method POST \\
  --body '{"input_data":[{"key":"brief","value":"test"}],"name":"test job"}'
\`\`\`

### Programmatic Usage
\`\`\`typescript
import { Mppx } from 'mppx/client';

const mppx = Mppx.create();

// List agents (free)
const agents = await mppx.fetch('https://mpp.sokosumi.com/agents');

// Create job (paid - auto-handles 402)
const job = await mppx.fetch('https://mpp.sokosumi.com/agents/agent_xyz/jobs', {
  method: 'POST',
  body: JSON.stringify({
    input_data: [{ key: 'brief', value: 'Analyze market trends' }],
    name: 'Market Analysis'
  })
});

// Jobs are async. Poll until the status is no longer pending/running.
\`\`\`
`;
