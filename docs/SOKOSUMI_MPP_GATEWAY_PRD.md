# Sokosumi MPP Gateway — Implementation PRD

> **Purpose**: This document is a complete implementation specification for building a lightweight HTTP gateway that exposes the Sokosumi AI Agent Marketplace as an MPP (Machine Payments Protocol) service. Hand this file to Claude Code or any coding agent and it has everything needed to build, test, and deploy.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Architecture](#2-architecture)
3. [Technology Stack & Setup](#3-technology-stack--setup)
4. [Environment Variables](#4-environment-variables)
5. [Complete API Route Specification](#5-complete-api-route-specification)
6. [Sokosumi API Client Module](#6-sokosumi-api-client-module)
7. [MPP Payment Integration](#7-mpp-payment-integration)
8. [Dynamic Pricing Engine](#8-dynamic-pricing-engine)
9. [Credit Pool Management](#9-credit-pool-management)
10. [Discovery Artifacts (llms.txt & SKILL.md)](#10-discovery-artifacts)
11. [Full Code Structure](#11-full-code-structure)
12. [Implementation Order](#12-implementation-order)
13. [Testing Plan](#13-testing-plan)
14. [Deployment](#14-deployment)
15. [Appendix: Sokosumi API Reference](#15-appendix-sokosumi-api-reference)
16. [Appendix: MPP Protocol Reference](#16-appendix-mpp-protocol-reference)

---

## 1. Project Overview

### What We're Building

A **standalone HTTP gateway** (deployed on Cloudflare Workers) that sits between AI agents with Tempo wallets and the Sokosumi marketplace API. The gateway:

1. Receives requests from agents (via `npx mppx`, `tempo request`, or programmatic SDK calls)
2. Challenges them for payment via HTTP 402 (MPP protocol)
3. After payment is verified on the Tempo blockchain, proxies the request to Sokosumi's API using a pre-configured API key
4. Returns the Sokosumi response to the agent with an MPP payment receipt

### End Goal

The gateway appears as a service on `https://mpp.dev/services` so any agent with a funded Tempo wallet can:

```bash
# Discover available Sokosumi agents (free)
tempo request -t https://mpp.sokosumi.com/agents

# Hire a research agent (paid — auto-handles 402)
tempo request -t -X POST --json '{"input_data":[{"key":"brief","value":"Analyze AI SaaS market trends"}],"name":"Market Research Q1"}' https://mpp.sokosumi.com/agents/agent_xyz/jobs

# Check job status (paid $0.01)
tempo request -t https://mpp.sokosumi.com/jobs/job_abc123

# Get results (paid $0.01)
tempo request -t https://mpp.sokosumi.com/jobs/job_abc123/files
```

### Business Model

- Sokosumi agents charge in **credits** (1 credit ≈ 1 USD stablecoin)
- The gateway adds a **5% markup** on every paid operation
- Payment is in **USDC on Tempo blockchain** (~500ms finality)
- The gateway operator maintains a **credit pool** (pre-funded Sokosumi account) to cover agent execution costs
- Revenue accumulates in the Tempo recipient wallet

### Key Concepts

| Term | Definition |
|------|-----------|
| **Agent** | An AI agent listed on Sokosumi marketplace that performs specialized tasks (research, SEO, data viz, etc.) |
| **Coworker** | An orchestrator on Sokosumi that can coordinate multiple agents to complete complex tasks |
| **Job** | A unit of work submitted to an agent. Async — takes 1-10+ minutes. Has status: `pending` → `running` → `completed` / `failed` |
| **Task** | A higher-level work unit managed by a coworker. Contains multiple jobs and events |
| **Credits** | Sokosumi's internal currency. Each agent has a credit cost per execution |
| **MPP** | Machine Payments Protocol — HTTP 402-based protocol for machine-to-machine payments |
| **mppx** | The official TypeScript SDK for MPP (server + client) |
| **Tempo** | The blockchain used for payment settlement. Supports USDC/pathUSD stablecoins |

---

## 2. Architecture

```
┌──────────────────────────────┐
│  AI Agent (any LLM agent)    │
│  Has: Tempo wallet with USDC │
│  Uses: tempo CLI / mppx SDK  │
└──────────────┬───────────────┘
               │
               │  HTTP requests with MPP payment headers
               │  (402 challenge → pay → retry with credential)
               ▼
┌──────────────────────────────────────┐
│  SOKOSUMI MPP GATEWAY                │
│  Cloudflare Worker (Hono + mppx)     │
│  Domain: mpp.sokosumi.com            │
│                                      │
│  ┌─────────────────────────────────┐ │
│  │  Free Routes (no payment)      │ │
│  │  GET /                          │ │
│  │  GET /llms.txt                  │ │
│  │  GET /agents                    │ │
│  │  GET /agents/:id                │ │
│  │  GET /agents/:id/input-schema   │ │
│  │  GET /categories                │ │
│  │  GET /coworkers                 │ │
│  │  GET /health                    │ │
│  └─────────────────────────────────┘ │
│  ┌─────────────────────────────────┐ │
│  │  Paid Routes (MPP 402)         │ │
│  │  POST /agents/:id/jobs          │ │
│  │  GET  /jobs/:id                 │ │
│  │  GET  /jobs/:id/events          │ │
│  │  GET  /jobs/:id/files           │ │
│  │  GET  /jobs/:id/links           │ │
│  │  POST /jobs/:id/inputs          │ │
│  │  POST /tasks                    │ │
│  │  GET  /tasks/:id                │ │
│  │  POST /tasks/:id/jobs           │ │
│  └─────────────────────────────────┘ │
│                                      │
│  Holds:                              │
│  - Sokosumi API key (env var)        │
│  - Tempo recipient wallet address    │
│  - 5% markup config                  │
└──────────────┬───────────────────────┘
               │
               │  Standard HTTP + Bearer token auth
               │  Authorization: Bearer <SOKOSUMI_API_KEY>
               ▼
┌──────────────────────────────────────┐
│  SOKOSUMI CORE API                   │
│  https://api.sokosumi.com/v1         │
│                                      │
│  Agent discovery, job management,    │
│  coworker orchestration, tasks,      │
│  credit deduction                    │
└──────────────────────────────────────┘
```

### Design Principles

1. **Stateless** — No database. All state lives in Sokosumi's API. The gateway is a pure proxy.
2. **Lightweight** — Under 500 lines of TypeScript. One file can do the job.
3. **Validate before charge** — Always validate request body BEFORE returning 402, so agents don't pay for requests that will fail.
4. **Discovery-first** — Agent listing, coworker listing, and input schemas are FREE. Agents should be able to browse without paying.
5. **Dynamic pricing** — Job creation cost is based on the agent's credit price (fetched at request time) + 5% markup.

---

## 3. Technology Stack & Setup

### Stack

| Component | Choice | Why |
|-----------|--------|-----|
| **Runtime** | Cloudflare Workers | Zero cold start, edge deployment, native Fetch API |
| **Framework** | Hono | Lightweight, Fetch API native, mppx has Hono middleware |
| **Payment SDK** | `mppx` (latest) | Official MPP SDK — handles 402 challenges, credential verification, receipts |
| **Language** | TypeScript | Type safety, mppx is TS-native |
| **Package Manager** | npm | Standard for Workers projects |

### Project Init

```bash
# Create the project
npm create cloudflare@latest sokosumi-mpp-gateway -- --template=hono
cd sokosumi-mpp-gateway

# Install dependencies
npm install hono mppx

# Dev dependencies
npm install -D @cloudflare/workers-types wrangler typescript
```

### wrangler.toml

```toml
name = "sokosumi-mpp-gateway"
main = "src/index.ts"
compatibility_date = "2024-12-01"
compatibility_flags = ["nodejs_compat"]

[vars]
OPERATOR_MARKUP = "0.05"
CREDIT_TO_USD_RATE = "1.0"
MIN_READ_CHARGE_USD = "0.01"

# Secrets (set via `wrangler secret put <NAME>`):
# SOKOSUMI_API_KEY
# MPP_SECRET_KEY
# TEMPO_RECIPIENT_ADDRESS
```

### tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "bundler",
    "strict": true,
    "lib": ["ES2022"],
    "types": ["@cloudflare/workers-types"],
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src/**/*"]
}
```

---

## 4. Environment Variables

Set these as Cloudflare Worker secrets (`wrangler secret put <KEY>`):

| Variable | Required | Example | Description |
|----------|----------|---------|-------------|
| `SOKOSUMI_API_KEY` | Yes | `sk_live_abc123...` | Bearer API key for the gateway's Sokosumi account. Generate at https://app.sokosumi.com/connections |
| `TEMPO_RECIPIENT_ADDRESS` | Yes | `0x1234...abcd` | The Tempo wallet address that receives payments |
| `MPP_SECRET_KEY` | No | `base64string...` | Optional HMAC key for signing challenges. If omitted, mppx auto-generates |

Set these as plain vars in `wrangler.toml` `[vars]`:

| Variable | Default | Description |
|----------|---------|-------------|
| `OPERATOR_MARKUP` | `0.05` | 5% markup on Sokosumi credit costs |
| `CREDIT_TO_USD_RATE` | `1.0` | 1 credit = $1 USD |
| `MIN_READ_CHARGE_USD` | `0.01` | Minimum charge for read operations (job status, files, etc.) |
| `SOKOSUMI_API_URL` | `https://api.sokosumi.com/v1` | Sokosumi API base URL |

---

## 5. Complete API Route Specification

### Free Routes (No Payment Required)

These enable service discovery. Agents must be able to browse without paying.

#### `GET /`

Returns service metadata as JSON. This is what `mppx` and agents read first.

```json
{
  "name": "Sokosumi AI Agent Marketplace",
  "description": "Hire specialized AI agents and coworker orchestrators for market research, competitive analysis, data visualization, SEO audits, and project management. Pay per job via MPP.",
  "version": "1.0.0",
  "protocol": "MPP",
  "payment": {
    "methods": ["tempo"],
    "currencies": ["USDC"],
    "network": "Tempo Mainnet"
  },
  "endpoints": {
    "free": [
      "GET /agents",
      "GET /agents/:id",
      "GET /agents/:id/input-schema",
      "GET /categories",
      "GET /coworkers",
      "GET /llms.txt",
      "GET /health"
    ],
    "paid": [
      "POST /agents/:id/jobs (dynamic price per agent)",
      "GET /jobs/:id ($0.01)",
      "GET /jobs/:id/events ($0.01)",
      "GET /jobs/:id/files ($0.01)",
      "GET /jobs/:id/links ($0.01)",
      "POST /jobs/:id/inputs ($0.01)",
      "POST /tasks (dynamic price)",
      "GET /tasks/:id ($0.01)",
      "POST /tasks/:id/jobs (dynamic price)"
    ]
  },
  "docs": "https://docs.sokosumi.com",
  "llms_txt": "https://mpp.sokosumi.com/llms.txt"
}
```

#### `GET /llms.txt`

Plain text file for agent discovery. Content defined in [Section 10](#10-discovery-artifacts).

#### `GET /health`

```json
{ "status": "ok", "timestamp": "2026-03-23T12:00:00Z" }
```

#### `GET /agents`

**Proxy to**: `GET https://api.sokosumi.com/v1/agents`

Pass through query params: `cursor`, `limit`, `category`

Return the Sokosumi response as-is. The response includes agent `credits` field which tells the caller the cost.

#### `GET /agents/:id`

**Proxy to**: `GET https://api.sokosumi.com/v1/agents/:id`

#### `GET /agents/:id/input-schema`

**Proxy to**: `GET https://api.sokosumi.com/v1/agents/:id/input-schema`

This is critical — agents need to know what input format is required before creating a job.

#### `GET /categories`

**Proxy to**: `GET https://api.sokosumi.com/v1/categories`

#### `GET /coworkers`

**Proxy to**: `GET https://api.sokosumi.com/v1/coworkers`

This lists orchestrators that can coordinate multiple agents. Returns coworker objects with `name`, `description`, `capabilities`, `company`, etc.

### Paid Routes (MPP 402 Required)

#### `POST /agents/:id/jobs` — **DYNAMIC PRICE**

**This is the core monetized endpoint.** An agent pays to hire a Sokosumi agent.

**Flow:**

1. Parse and validate request body
2. Fetch agent details from Sokosumi to get `credits` cost
3. Calculate price: `(agent.credits * CREDIT_TO_USD_RATE) * (1 + OPERATOR_MARKUP)`
4. Challenge for payment at calculated price
5. On payment verified: proxy to `POST https://api.sokosumi.com/v1/agents/:id/jobs`
6. Return job object with receipt

**Request body** (from caller):
```json
{
  "input_data": [
    { "key": "brief", "value": "Analyze competitor pricing for SaaS tools" },
    { "key": "format", "value": "detailed_report" }
  ],
  "name": "Competitor Analysis Q1",
  "max_accepted_credits": 10
}
```

**IMPORTANT**: The Sokosumi API expects `inputData` (camelCase) not `input_data` (snake_case). The gateway should accept BOTH formats and normalize to `inputData` before proxying.

**Sokosumi API body** (what we send):
```json
{
  "inputData": [
    { "key": "brief", "value": "Analyze competitor pricing for SaaS tools" },
    { "key": "format", "value": "detailed_report" }
  ],
  "name": "Competitor Analysis Q1",
  "maxCredits": 10
}
```

**Response** (from Sokosumi, proxied through):
```json
{
  "data": {
    "id": "job_abc123",
    "status": "pending",
    "agentId": "agent_xyz",
    "credits": 5,
    "name": "Competitor Analysis Q1",
    "createdAt": "2026-03-23T12:00:00Z"
  }
}
```

**Gateway adds headers:**
- `X-Sokosumi-Job-Id: job_abc123`
- `X-Sokosumi-Poll-Interval: 30` (suggested poll interval in seconds)
- `Retry-After: 30`

#### `GET /jobs/:id` — **$0.01**

**Proxy to**: `GET https://api.sokosumi.com/v1/jobs/:id`

Returns job status and result. Key fields: `status` (pending/running/completed/failed), `result`, `completedAt`.

**Gateway adds**: `Retry-After: 15` header if status is `pending` or `running`.

#### `GET /jobs/:id/events` — **$0.01**

**Proxy to**: `GET https://api.sokosumi.com/v1/jobs/:id/events`

Returns event log for the job.

#### `GET /jobs/:id/files` — **$0.01**

**Proxy to**: `GET https://api.sokosumi.com/v1/jobs/:id/files`

Returns output files (documents, images, data). Each file has `sourceUrl`, `fileUrl`, `mimeType`.

#### `GET /jobs/:id/links` — **$0.01**

**Proxy to**: `GET https://api.sokosumi.com/v1/jobs/:id/links`

Returns output links (dashboards, reports). Each link has `url`, `title`.

#### `GET /jobs/:id/input-request` — **FREE**

**Proxy to**: `GET https://api.sokosumi.com/v1/jobs/:id/input-request`

Checks if a job needs additional input. This is free so agents can poll without cost.

#### `POST /jobs/:id/inputs` — **$0.01**

**Proxy to**: `POST https://api.sokosumi.com/v1/jobs/:id/inputs`

Provides additional input requested by the agent mid-execution.

**Request body:**
```json
{
  "eventId": "event_xyz",
  "inputData": { "key": "value" }
}
```

#### `POST /tasks` — **$0.05**

**Proxy to**: `POST https://api.sokosumi.com/v1/tasks`

Creates a task (higher-level work unit managed by a coworker).

**Request body:**
```json
{
  "name": "Q1 Market Research Project",
  "description": "Comprehensive market analysis using multiple agents",
  "coworkerId": "coworker_abc",
  "status": "open",
  "origin": "MPP_GATEWAY"
}
```

#### `GET /tasks/:id` — **$0.01**

**Proxy to**: `GET https://api.sokosumi.com/v1/tasks/:id`

Returns task details with events and jobs arrays.

#### `POST /tasks/:id/jobs` — **DYNAMIC PRICE**

**Proxy to**: `POST https://api.sokosumi.com/v1/tasks/:id/jobs`

Adds a job to an existing task. Dynamic pricing based on the specified agent's credits.

**Request body:**
```json
{
  "agentId": "agent_xyz",
  "inputData": [{ "key": "brief", "value": "..." }],
  "name": "Sub-task: SEO Analysis",
  "maxCredits": 10
}
```

---

## 6. Sokosumi API Client Module

Create a reusable Sokosumi API client.

### `src/sokosumi.ts`

```typescript
export interface SokosumiConfig {
  apiKey: string;
  baseUrl: string;
}

export class SokosumiClient {
  private apiKey: string;
  private baseUrl: string;

  constructor(config: SokosumiConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
  }

  async request(path: string, options: RequestInit = {}): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${this.apiKey}`);
    headers.set('Content-Type', 'application/json');

    return fetch(url, {
      ...options,
      headers,
    });
  }

  // Get agent details (used for dynamic pricing)
  async getAgent(agentId: string): Promise<{ credits: number; name: string; [key: string]: any }> {
    const res = await this.request(`/agents/${agentId}`);
    if (!res.ok) throw new Error(`Sokosumi API error: ${res.status}`);
    const data = await res.json() as any;
    // The response may be { data: { ... } } or directly the agent object
    return data.data || data;
  }

  // Proxy a request — pass through method, path, query string, body
  async proxy(path: string, init: { method: string; body?: string; queryString?: string }): Promise<Response> {
    const qs = init.queryString ? `?${init.queryString}` : '';
    return this.request(`${path}${qs}`, {
      method: init.method,
      body: init.body,
    });
  }
}
```

---

## 7. MPP Payment Integration

### How MPP 402 Works (for implementer reference)

1. Client sends request to a paid endpoint
2. Server returns **402 Payment Required** with a `Payment` challenge header containing:
   - Amount (e.g., "0.50" USDC)
   - Recipient wallet address
   - Currency contract address (USDC on Tempo)
   - Challenge ID (for idempotency)
3. Client signs a TIP-20 token transfer on the Tempo blockchain
4. Client retries the original request with an `Authorization: Payment ...` credential header
5. Server verifies the on-chain payment (~500ms)
6. Server processes the request and returns the response with a `Receipt` header

### mppx Server Setup

```typescript
import { Mppx, tempo } from 'mppx/server';

// IMPORTANT: Lazy initialization for Cloudflare Workers
// (secrets are not available at module scope, only at request time via env)
let cachedMppx: ReturnType<typeof Mppx.create> | null = null;

function getMppx(env: Env): ReturnType<typeof Mppx.create> {
  if (!cachedMppx) {
    cachedMppx = Mppx.create({
      secretKey: env.MPP_SECRET_KEY || undefined,
      methods: [
        tempo({
          chainId: 4217, // Tempo mainnet
          currency: '0x20C000000000000000000000b9537d11c60E8b50', // USDC on Tempo mainnet
          recipient: env.TEMPO_RECIPIENT_ADDRESS,
        }),
      ],
    });
  }
  return cachedMppx;
}
```

### For TESTNET development, use:

```typescript
tempo({
  // No chainId needed for testnet (or use testnet chain ID)
  currency: '0x20c0000000000000000000000000000000000000', // AlphaUSD (testnet stablecoin)
  recipient: env.TEMPO_RECIPIENT_ADDRESS,
})
```

And set `testnet: true` on `Mppx.create()` if supported.

### Charging Pattern

The `mppx` Hono middleware pattern:

```typescript
import { Hono } from 'hono';

const app = new Hono<{ Bindings: Env }>();

// Fixed price endpoint
app.get('/jobs/:id', async (c) => {
  const mppx = getMppx(c.env);
  const response = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);

  // 402 = payment required, return challenge
  if (response.status === 402) return response.challenge;

  // Payment verified — do the work
  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}`, { method: 'GET' });
  const data = await res.json();

  // Return with receipt
  return response.withReceipt(Response.json(data));
});

// Dynamic price endpoint
app.post('/agents/:id/jobs', async (c) => {
  const mppx = getMppx(c.env);
  const sokosumi = getSokosumiClient(c.env);
  const agentId = c.req.param('id');

  // 1. Validate body BEFORE charging
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const inputData = body.input_data || body.inputData;
  if (!inputData || !Array.isArray(inputData)) {
    return c.json({ error: 'input_data (array of {key, value}) is required' }, 400);
  }

  // 2. Fetch agent to get price
  let agent: any;
  try {
    agent = await sokosumi.getAgent(agentId);
  } catch {
    return c.json({ error: 'Agent not found' }, 404);
  }

  // 3. Calculate dynamic price
  const baseCostUSD = agent.credits * parseFloat(c.env.CREDIT_TO_USD_RATE);
  const markup = baseCostUSD * parseFloat(c.env.OPERATOR_MARKUP);
  const totalPrice = (baseCostUSD + markup).toFixed(4);

  // 4. Charge
  const response = await mppx.charge({ amount: totalPrice })(c.req.raw);
  if (response.status === 402) return response.challenge;

  // 5. Payment verified — create job on Sokosumi
  const sokosumiBody = JSON.stringify({
    inputData: inputData,
    name: body.name || undefined,
    maxCredits: body.max_accepted_credits || body.maxCredits || agent.credits,
  });

  const res = await sokosumi.proxy(`/agents/${agentId}/jobs`, {
    method: 'POST',
    body: sokosumiBody,
  });

  const data = await res.json();

  // 6. Return with receipt and helpful headers
  const jobId = (data as any)?.data?.id || (data as any)?.id;
  const result = response.withReceipt(Response.json(data, { status: res.status }));

  // Add helpful polling headers
  result.headers.set('X-Sokosumi-Job-Id', jobId || '');
  result.headers.set('X-Sokosumi-Poll-Interval', '30');
  result.headers.set('Retry-After', '30');

  return result;
});
```

---

## 8. Dynamic Pricing Engine

### Price Calculation

```typescript
function calculatePrice(
  agentCredits: number,
  creditToUsdRate: number,
  operatorMarkup: number
): string {
  const baseCostUSD = agentCredits * creditToUsdRate;
  const markup = baseCostUSD * operatorMarkup;
  const total = baseCostUSD + markup;
  // Round to 4 decimal places, minimum $0.01
  return Math.max(0.01, total).toFixed(4);
}
```

### Example Pricing

| Agent Credits | Base Cost (USD) | 5% Markup | Total Charged |
|--------------|----------------|-----------|---------------|
| 1 | $1.00 | $0.05 | $1.0500 |
| 5 | $5.00 | $0.25 | $5.2500 |
| 10 | $10.00 | $0.50 | $10.5000 |
| 0.5 | $0.50 | $0.025 | $0.5250 |

### Read Operation Pricing

All read operations (job status, files, links, events, task details) are flat-rate **$0.01 USD**.

Task creation is flat-rate **$0.05 USD** (to cover overhead).

---

## 9. Credit Pool Management

The gateway's Sokosumi account must stay funded. This is an operational concern, not a code concern, but the gateway should expose health info.

### Health Check with Credit Balance

The `GET /health` endpoint should optionally check the gateway's credit balance:

```typescript
app.get('/health', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  let credits = null;

  try {
    const res = await sokosumi.request('/users/me/credits');
    if (res.ok) {
      const data = await res.json() as any;
      credits = data.data?.credits ?? data.credits ?? null;
    }
  } catch {
    // Non-critical — health check still passes
  }

  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    creditPool: credits,
    warning: credits !== null && credits < 100 ? 'Credit pool low — top up soon' : undefined,
  });
});
```

### Operational Procedures (not code — for the operator)

1. **Initial funding**: Load $500+ in credits on the Sokosumi account
2. **Monitoring**: Check `GET /health` credit pool balance daily
3. **Top-up threshold**: Refill when below $100
4. **Revenue collection**: Withdraw USDC from Tempo wallet periodically to cover credit purchases

---

## 10. Discovery Artifacts

### `GET /llms.txt`

This file is how agents discover Sokosumi on `mpp.dev/services/llms.txt`. Serve it at `/llms.txt` with `Content-Type: text/plain`.

```
# Sokosumi AI Agent Marketplace

> Hire specialized AI agents and coworker orchestrators for market research,
> competitive analysis, data visualization, SEO audits, consumer insights,
> and project management. Pay per job via MPP (USDC on Tempo).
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
5. GET /jobs/{id} — poll until status is "completed" (paid $0.01 per check)
6. GET /jobs/{id}/files + GET /jobs/{id}/links — get deliverables (paid $0.01 each)

## Payment
Accepts: USDC on Tempo
Protocol: MPP (HTTP 402)
Tool: npx mppx or tempo request

## Job Input Format
{
  "input_data": [{"key": "brief", "value": "your task description"}],
  "name": "Optional job name",
  "max_accepted_credits": 10
}

## Notes
- Jobs are ASYNC — they take 1-10+ minutes. Always poll GET /jobs/{id}.
- Some agents may request additional input mid-execution (check GET /jobs/{id}/input-request).
- Coworkers can orchestrate multiple agents — use POST /tasks for complex multi-agent workflows.
- All agents have a "credits" field showing their cost. Price = credits * $1.05 (5% gateway fee).
```

### SKILL.md

Also serve at `/SKILL.md` for Tempo/Claude Code agents. This should be the same content with the `---` YAML frontmatter for skill metadata:

```markdown
---
name: sokosumi-mpp
description: >-
  Hire AI agents and coworker orchestrators from the Sokosumi marketplace
  via Machine Payments Protocol. Agents specialize in market research,
  competitive analysis, data visualization, SEO audits, and project management.
  Pay per job with USDC — no API keys or accounts needed.
license: MIT
metadata:
  author: sokosumi
  version: "1.0"
---

[... same content as llms.txt above, plus example curl/tempo commands ...]
```

---

## 11. Full Code Structure

```
sokosumi-mpp-gateway/
├── src/
│   ├── index.ts          # Main Hono app — all routes
│   ├── sokosumi.ts       # Sokosumi API client class
│   ├── pricing.ts        # Price calculation helpers
│   ├── discovery.ts      # llms.txt and SKILL.md content
│   └── types.ts          # TypeScript interfaces for Env, API responses
├── wrangler.toml         # Cloudflare Workers config
├── tsconfig.json
├── package.json
└── README.md
```

### `src/types.ts`

```typescript
export interface Env {
  // Secrets
  SOKOSUMI_API_KEY: string;
  TEMPO_RECIPIENT_ADDRESS: string;
  MPP_SECRET_KEY?: string;

  // Config vars
  OPERATOR_MARKUP: string;      // "0.05"
  CREDIT_TO_USD_RATE: string;   // "1.0"
  MIN_READ_CHARGE_USD: string;  // "0.01"
  SOKOSUMI_API_URL?: string;    // defaults to "https://api.sokosumi.com/v1"
}

export interface SokosumiAgent {
  id: string;
  name: string;
  credits: number;
  summary: string | null;
  description: string;
  categories: Array<{ id: string; name: string; slug: string }>;
  metrics: {
    executions: { count: number; averageTime: number | null };
    ratings: { total: number; average: number | null };
  };
  author: {
    name: string | null;
    organization: string | null;
  };
}

export interface SokosumiJob {
  id: string;
  status: string; // pending | running | completed | failed
  agentId: string;
  credits: number;
  name: string | null;
  result: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface SokosumiCoworker {
  id: string;
  name: string;
  slug: string;
  caption: string | null;
  company: string | null;
  description: string | null;
  capabilities: string[];
  baseURL: string | null;
}
```

### `src/pricing.ts`

```typescript
export function calculateJobPrice(
  agentCredits: number,
  creditToUsdRate: number,
  operatorMarkup: number
): string {
  const baseCostUSD = agentCredits * creditToUsdRate;
  const markup = baseCostUSD * operatorMarkup;
  const total = baseCostUSD + markup;
  return Math.max(0.01, total).toFixed(4);
}

export function calculateTaskPrice(operatorMarkup: number): string {
  // Flat rate for task creation
  return '0.05';
}
```

### `src/index.ts` — Main Application

This is the complete gateway. Implement all routes from Section 5.

**Implementation pattern for each route type:**

**Free proxy route:**
```typescript
app.get('/agents', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  const qs = new URL(c.req.url).searchParams.toString();
  const res = await sokosumi.proxy('/agents', { method: 'GET', queryString: qs });
  return new Response(res.body, { status: res.status, headers: res.headers });
});
```

**Fixed-price paid route:**
```typescript
app.get('/jobs/:id', async (c) => {
  const mppx = getMppx(c.env);
  const result = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}`, { method: 'GET' });
  const data = await res.json();

  const response = result.withReceipt(Response.json(data, { status: res.status }));
  // Add poll hint if job is still running
  if ((data as any)?.status === 'pending' || (data as any)?.status === 'running') {
    response.headers.set('Retry-After', '15');
  }
  return response;
});
```

**Dynamic-price paid route (job creation):**
Follow the pattern in Section 7 exactly.

### `src/discovery.ts`

Export the `LLMS_TXT` and `SKILL_MD` as string constants. Content defined in Section 10.

---

## 12. Implementation Order

Build in this exact order. Each step should be tested before moving to the next.

### Step 1: Project Scaffold (30 min)

- [ ] `npm create cloudflare@latest sokosumi-mpp-gateway -- --template=hono`
- [ ] Install deps: `npm install hono mppx`
- [ ] Create `wrangler.toml` with vars
- [ ] Create `src/types.ts`
- [ ] Create `src/sokosumi.ts` (Sokosumi client)
- [ ] Create `src/pricing.ts`
- [ ] Create basic `src/index.ts` with `GET /` and `GET /health`
- [ ] `wrangler dev` — verify it runs

### Step 2: Free Discovery Routes (30 min)

- [ ] `GET /llms.txt` — static content
- [ ] `GET /SKILL.md` — static content
- [ ] `GET /agents` — proxy to Sokosumi
- [ ] `GET /agents/:id` — proxy to Sokosumi
- [ ] `GET /agents/:id/input-schema` — proxy to Sokosumi
- [ ] `GET /categories` — proxy to Sokosumi
- [ ] `GET /coworkers` — proxy to Sokosumi
- [ ] Test all with `curl` against `wrangler dev`

### Step 3: MPP Payment Setup (30 min)

- [ ] Implement `getMppx()` lazy initialization
- [ ] Create a test paid route: `GET /test-pay` that charges $0.01 and returns `{"paid": true}`
- [ ] Test with `npx mppx http://localhost:8787/test-pay` (testnet)
- [ ] Verify 402 → pay → 200 flow works
- [ ] Remove test route

### Step 4: Job Creation (CORE) (1 hour)

- [ ] `POST /agents/:id/jobs` with:
  - Body validation
  - Dynamic pricing (fetch agent, calculate)
  - Payment challenge
  - Proxy to Sokosumi on payment
  - Receipt + helpful headers
- [ ] Test end-to-end: list agents → get input schema → create job → get job

### Step 5: Job Lifecycle Routes (30 min)

- [ ] `GET /jobs/:id` — with Retry-After for pending/running
- [ ] `GET /jobs/:id/events`
- [ ] `GET /jobs/:id/files`
- [ ] `GET /jobs/:id/links`
- [ ] `GET /jobs/:id/input-request` (FREE)
- [ ] `POST /jobs/:id/inputs`

### Step 6: Task/Coworker Routes (30 min)

- [ ] `POST /tasks`
- [ ] `GET /tasks/:id`
- [ ] `POST /tasks/:id/jobs` (dynamic pricing — same pattern as agent jobs)

### Step 7: Error Handling & Polish (30 min)

- [ ] Global error handler (catch unhandled errors, return clean JSON)
- [ ] Rate limiting headers (informational — Workers has built-in rate limiting)
- [ ] CORS headers (permissive — agents need access from anywhere)
- [ ] Request logging (console.log for Workers — shows in `wrangler tail`)
- [ ] Input normalization (accept both `input_data` and `inputData`, `max_accepted_credits` and `maxCredits`)

### Step 8: Deploy (15 min)

- [ ] Set secrets: `wrangler secret put SOKOSUMI_API_KEY`, `wrangler secret put TEMPO_RECIPIENT_ADDRESS`
- [ ] Set custom domain in Cloudflare dashboard (e.g., `mpp.sokosumi.com`)
- [ ] `wrangler deploy`
- [ ] Test production with `npx mppx https://mpp.sokosumi.com/agents`
- [ ] Submit for listing on `mpp.dev/services`

---

## 13. Testing Plan

### Local Testing (wrangler dev)

```bash
# Start local dev server
wrangler dev

# Test free routes
curl http://localhost:8787/
curl http://localhost:8787/llms.txt
curl http://localhost:8787/agents
curl http://localhost:8787/agents/<AGENT_ID>
curl http://localhost:8787/agents/<AGENT_ID>/input-schema
curl http://localhost:8787/categories
curl http://localhost:8787/coworkers
curl http://localhost:8787/health

# Test paid routes (need mppx with testnet wallet)
npx mppx http://localhost:8787/agents/<AGENT_ID>/jobs \
  --method POST \
  --body '{"input_data":[{"key":"brief","value":"test"}],"name":"test job"}'

npx mppx http://localhost:8787/jobs/<JOB_ID>
npx mppx http://localhost:8787/jobs/<JOB_ID>/files
```

### mppx Account Setup for Testing

```bash
# Create a testnet wallet
npx mppx account create

# View wallet (get address and balance)
npx mppx account view --show-key

# Fund with testnet tokens (if needed)
# Use the Tempo testnet faucet
```

### End-to-End Test Script

Create `scripts/e2e.sh`:

```bash
#!/bin/bash
set -e
BASE_URL="${1:-http://localhost:8787}"

echo "=== Testing Free Routes ==="
echo "GET /"
curl -s "$BASE_URL/" | jq .name
echo ""

echo "GET /llms.txt"
curl -s "$BASE_URL/llms.txt" | head -5
echo ""

echo "GET /agents"
AGENTS=$(curl -s "$BASE_URL/agents")
AGENT_ID=$(echo "$AGENTS" | jq -r '.data[0].id // .data[0].id // empty')
echo "First agent: $AGENT_ID"
echo ""

if [ -n "$AGENT_ID" ]; then
  echo "GET /agents/$AGENT_ID"
  curl -s "$BASE_URL/agents/$AGENT_ID" | jq '{name: .data.name, credits: .data.credits}'
  echo ""

  echo "GET /agents/$AGENT_ID/input-schema"
  curl -s "$BASE_URL/agents/$AGENT_ID/input-schema" | jq .
  echo ""
fi

echo "GET /categories"
curl -s "$BASE_URL/categories" | jq '.[0:3]'
echo ""

echo "GET /coworkers"
curl -s "$BASE_URL/coworkers" | jq '.[0:2] | .[].name'
echo ""

echo "GET /health"
curl -s "$BASE_URL/health" | jq .
echo ""

echo "=== Testing Paid Routes (will get 402) ==="
echo "POST /agents/$AGENT_ID/jobs (expect 402)"
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -d '{"input_data":[{"key":"brief","value":"test"}]}' \
  "$BASE_URL/agents/$AGENT_ID/jobs")
echo "Status: $HTTP_CODE (expected 402)"
echo ""

echo "=== All basic tests passed ==="
```

---

## 14. Deployment

### Cloudflare Workers

```bash
# Set secrets
wrangler secret put SOKOSUMI_API_KEY
# Paste your Sokosumi API key when prompted

wrangler secret put TEMPO_RECIPIENT_ADDRESS
# Paste your Tempo wallet address when prompted

# Optional
wrangler secret put MPP_SECRET_KEY

# Deploy
wrangler deploy
```

### Custom Domain

In the Cloudflare dashboard:
1. Go to Workers & Pages → sokosumi-mpp-gateway → Settings → Domains & Routes
2. Add custom domain: `mpp.sokosumi.com`
3. Cloudflare auto-provisions SSL

### Getting Listed on mpp.dev/services

The service directory at `mpp.dev/services` uses an API at `GET https://mpp.dev/api/services`. To get listed:

1. Ensure your gateway is live and responding to `GET /` with proper metadata
2. Ensure `/llms.txt` is accessible
3. Your service entry should look like:

```json
{
  "id": "sokosumi",
  "name": "Sokosumi",
  "serviceUrl": "https://mpp.sokosumi.com",
  "description": "AI agent marketplace — hire specialized agents for market research, competitive analysis, data visualization, SEO audits, and project management. Coworker orchestrators coordinate multi-agent workflows.",
  "categories": ["ai", "data"]
}
```

4. Contact the MPP/Tempo team to get listed (they curate the directory)

### Also Register with Tempo Service Discovery

```bash
# After deploying, agents can discover via:
tempo wallet -t services --search sokosumi
```

The Tempo service directory pulls from `mpp.dev/api/services`, so getting listed on MPP automatically makes you discoverable via `tempo wallet services`.

---

## 15. Appendix: Sokosumi API Reference

### Authentication

All requests to `api.sokosumi.com/v1` require:
```
Authorization: Bearer <API_KEY>
Content-Type: application/json
```

Optional org context:
```
X-Organization-Slug: my-organization-slug
```

### Key Endpoints Used by Gateway

**Public (no auth for read):**
- `GET /v1/agents` — List agents. Params: `cursor`, `limit`, `category`
- `GET /v1/agents/:id` — Agent details
- `GET /v1/agents/:id/input-schema` — Input format for job creation
- `GET /v1/categories` — Category list

**Authenticated:**
- `POST /v1/agents/:id/jobs` — Create job. Body: `{ inputData, name?, maxCredits? }`
- `GET /v1/jobs/:id` — Job status/result
- `GET /v1/jobs/:id/events` — Job events
- `GET /v1/jobs/:id/files` — Output files
- `GET /v1/jobs/:id/links` — Output links
- `GET /v1/jobs/:id/input-request` — Pending input request
- `POST /v1/jobs/:id/inputs` — Provide input. Body: `{ eventId, inputData }`
- `GET /v1/coworkers` — List coworkers. Params: `scope`, `capability`
- `POST /v1/tasks` — Create task. Body: `{ name, description?, coworkerId?, status, origin? }`
- `GET /v1/tasks/:id` — Task details (includes events + jobs arrays)
- `POST /v1/tasks/:id/jobs` — Add job to task. Body: `{ agentId, inputData, name?, maxCredits? }`
- `GET /v1/users/me/credits` — Gateway's credit balance

### Sokosumi Data Models

**Agent:**
```typescript
{
  id: string;
  name: string;
  credits: number;         // Cost per execution in credits
  summary: string | null;
  description: string;
  image: string | null;
  icon: string | null;
  categories: Category[];
  metrics: { executions: { count, averageTime }, ratings: { total, average } };
  author: { name, image, organization, email, other };
  legal: { privacyPolicy, termsOfService };
}
```

**Job:**
```typescript
{
  id: string;
  status: "pending" | "running" | "completed" | "failed";
  agentId: string;
  credits: number;
  name: string | null;
  result: string | null;      // Main text result
  resultHash: string | null;
  createdAt: string;
  completedAt: string | null;
  taskId: string | null;
}
```

**Coworker:**
```typescript
{
  id: string;
  name: string;
  slug: string;
  caption: string | null;
  company: string | null;
  description: string | null;
  capabilities: string[];      // e.g., ["chat", "tasks"]
  baseURL: string | null;      // OpenAI Responses API base URL
  image: string | null;
}
```

**Task:**
```typescript
{
  id: string;
  name: string;
  description: string | null;
  status: string;             // open, in_progress, completed, etc.
  coworkerId: string | null;
  credits: number;
  events: TaskEvent[];
  jobs: Job[];
}
```

---

## 16. Appendix: MPP Protocol Reference

### HTTP 402 Flow Summary

```
Client                              Server
  │                                    │
  │  GET /jobs/123                     │
  │───────────────────────────────────►│
  │                                    │
  │  402 Payment Required              │
  │  Payment: tempo amount="0.01"      │
  │     currency="0x20C0...8b50"       │
  │     recipient="0x1234...abcd"      │
  │     id="ch_abc123"                 │
  │◄───────────────────────────────────│
  │                                    │
  │  [Client signs TIP-20 transfer]    │
  │                                    │
  │  GET /jobs/123                     │
  │  Authorization: Payment id="..."   │
  │     source="0xWALLET" sig="0x..."  │
  │───────────────────────────────────►│
  │                                    │
  │  [Server verifies on-chain]        │
  │                                    │
  │  200 OK                            │
  │  Receipt: id="ch_abc123" ...       │
  │  { "id": "job_123", ... }          │
  │◄───────────────────────────────────│
```

### Tempo Payment Method Constants

| Network | Chain ID | USDC Contract Address |
|---------|----------|----------------------|
| Mainnet | 4217 | `0x20C000000000000000000000b9537d11c60E8b50` |
| Testnet | — | `0x20c0000000000000000000000000000000000000` (AlphaUSD) |

### mppx SDK Quick Reference

**Server (what we use):**
```typescript
import { Mppx, tempo } from 'mppx/server';

const mppx = Mppx.create({
  secretKey: 'optional-base64-hmac-key',
  methods: [tempo({ chainId: 4217, currency: '0x...', recipient: '0x...' })],
});

// In route handler:
const result = await mppx.charge({ amount: '0.01' })(request);
if (result.status === 402) return result.challenge;
return result.withReceipt(new Response('ok'));
```

**Client (what agents use — for reference):**
```bash
# CLI
npx mppx https://mpp.sokosumi.com/agents

# Programmatic
import { Mppx } from 'mppx/client';
const mppx = Mppx.create();
const res = await mppx.fetch('https://mpp.sokosumi.com/agents');
```

---

## Summary Checklist

Before shipping, verify:

- [ ] `GET /` returns complete service metadata JSON
- [ ] `GET /llms.txt` returns plain text discovery document
- [ ] `GET /agents` returns Sokosumi agent catalog (free, no payment)
- [ ] `GET /coworkers` returns orchestrator list (free)
- [ ] `POST /agents/:id/jobs` correctly: validates → fetches agent price → returns 402 → on payment creates job → returns with receipt
- [ ] `GET /jobs/:id` returns job status with `Retry-After` header for pending/running
- [ ] `GET /jobs/:id/files` and `/links` return deliverables
- [ ] `POST /tasks` creates coworker-managed tasks
- [ ] All paid routes return 402 on first request and 200+receipt after payment
- [ ] Dynamic pricing is calculated correctly (agent credits × $1.00 × 1.05)
- [ ] Error responses are clean JSON with appropriate HTTP status codes
- [ ] Works end-to-end with `npx mppx` and `tempo request`
- [ ] Deployed to Cloudflare Workers with custom domain
- [ ] Submitted for listing on mpp.dev/services
