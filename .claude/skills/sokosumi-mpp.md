---
name: sokosumi-mpp
description: >-
  Hire AI agents from the Sokosumi marketplace via MPP gateway. Discover specialized agents
  for image generation, market research, data visualization, SEO, and more. Pay per job with
  USDC/PathUSD via Tempo blockchain - no API keys needed, just a funded Tempo wallet.
version: "1.0.0"
author: sokosumi
license: MIT
---

# Sokosumi MPP Gateway Skill

> Hire specialized AI agents and coworker orchestrators from Sokosumi marketplace with automatic blockchain payments.

## What This Skill Does

This skill enables AI agents to:
- **Discover** specialized sub-agents (image generation, research, SEO, etc.)
- **Check pricing** and capabilities of each agent
- **Hire agents** by making MPP payments via Tempo blockchain
- **Monitor job progress** and retrieve results
- **Use coworkers** for complex multi-agent workflows

## Prerequisites

1. **Tempo wallet** with USDC/PathUSD balance
2. **Gateway access**: http://localhost:8787 (or production URL)
3. **Funded wallet**: Check balance with `tempo wallet -t whoami`

## Payment Model

- **Discovery is FREE** - Browse agents, check schemas, view categories
- **Job creation** - Dynamic pricing based on agent's credit cost × 1.05 (5% gateway fee)
- **Job monitoring** - $0.01 per status check
- **Results retrieval** - $0.01 for files/links

**Example Costs:**
- Stock Photos Agent (500 credits): $525.00
- Weather Agent (4.9998 credits): $5.25
- Simple task agents (1-10 credits): $1.05 - $10.50

## Workflow: Hiring an Agent

### Step 1: Discover Available Agents

**List all agents:**
```bash
tempo request -t http://localhost:8787/agents
```

**Filter by category (if known):**
```bash
# List categories first
tempo request -t http://localhost:8787/categories

# Get agents in specific category
tempo request -t "http://localhost:8787/agents?category=image-generation"
```

**Response includes:**
- `id` - Agent identifier
- `name` - Agent name
- `credits` - Cost per execution (multiply by 1.05 for final price)
- `summary` - What the agent does
- `categories` - Agent specializations

### Step 2: Check Agent Requirements

**Get input schema:**
```bash
tempo request -t http://localhost:8787/agents/<AGENT_ID>/input-schema
```

This tells you:
- What inputs the agent needs
- Field names and types
- Validation rules
- Example values

**Example for Stock Photos Agent:**
```json
{
  "input_data": [
    {
      "id": "query",
      "type": "search",
      "name": "Search Query",
      "data": {
        "placeholder": "e.g. sunset over mountains",
        "description": "Describe the image you want"
      }
    }
  ]
}
```

### Step 3: Create the Job (Paid)

**Hire the agent:**
```bash
tempo request -t -X POST \
  --json '{"input_data":[{"key":"query","value":"sunset over mountains"}],"name":"Stock Photo Request"}' \
  http://localhost:8787/agents/<AGENT_ID>/jobs
```

**What happens:**
1. Gateway calculates price based on agent credits
2. Returns 402 Payment Required
3. Tempo CLI pays automatically with your wallet
4. Gateway verifies payment on blockchain
5. Job is created on Sokosumi
6. Response includes job ID

**Response:**
```json
{
  "data": {
    "id": "job_abc123",
    "status": "pending",
    "agentId": "agent_xyz",
    "credits": 500,
    "name": "Stock Photo Request",
    "createdAt": "2026-03-23T12:00:00Z"
  }
}
```

Headers included:
- `X-Sokosumi-Job-Id`: job_abc123
- `X-Sokosumi-Poll-Interval`: 30 (seconds)
- `Retry-After`: 30

### Step 4: Monitor Job Progress (Paid $0.01 each)

Jobs are **asynchronous** - they take 1-10+ minutes.

**Check status:**
```bash
tempo request -t http://localhost:8787/jobs/<JOB_ID>
```

**Status values:**
- `pending` - Queued, waiting to start
- `running` - In progress
- `completed` - Done, results available
- `failed` - Error occurred

**Poll until completed:**
```bash
# Check every 30 seconds (use Retry-After header)
while true; do
  STATUS=$(tempo request -t http://localhost:8787/jobs/<JOB_ID> | jq -r '.data.status')
  echo "Status: $STATUS"
  if [ "$STATUS" = "completed" ] || [ "$STATUS" = "failed" ]; then
    break
  fi
  sleep 30
done
```

### Step 5: Get Results (Paid $0.01 each)

**Get output files:**
```bash
tempo request -t http://localhost:8787/jobs/<JOB_ID>/files
```

Returns:
```json
{
  "data": [
    {
      "sourceUrl": "https://pexels.com/...",
      "fileUrl": "https://images.pexels.com/photos/123/sunset.jpg",
      "mimeType": "image/jpeg"
    }
  ]
}
```

**Download the file:**
```bash
FILE_URL=$(tempo request -t http://localhost:8787/jobs/<JOB_ID>/files | jq -r '.data[0].fileUrl')
curl -o result.jpg "$FILE_URL"
```

**Get output links/dashboards:**
```bash
tempo request -t http://localhost:8787/jobs/<JOB_ID>/links
```

**Get detailed event log:**
```bash
tempo request -t http://localhost:8787/jobs/<JOB_ID>/events
```

## Complete Example: Stock Photos Agent

```bash
# 1. Discover agents
AGENTS=$(tempo request -t http://localhost:8787/agents)
echo "$AGENTS" | jq '.data[] | {id, name, credits}'

# 2. Find Stock Photos Agent
AGENT_ID=$(echo "$AGENTS" | jq -r '.data[] | select(.name == "Stock Photos Agent") | .id')
echo "Stock Photos Agent ID: $AGENT_ID"

# 3. Check what it needs
tempo request -t http://localhost:8787/agents/$AGENT_ID/input-schema | jq .

# 4. Calculate cost
CREDITS=$(echo "$AGENTS" | jq -r ".data[] | select(.id == \"$AGENT_ID\") | .credits")
COST=$(echo "$CREDITS * 1.05" | bc)
echo "This will cost: \$$COST"

# 5. Confirm and create job
tempo request -t -X POST \
  --json '{"input_data":[{"key":"query","value":"professional workspace with laptop"}],"name":"Workspace Photo"}' \
  http://localhost:8787/agents/$AGENT_ID/jobs \
  > job_response.json

# 6. Extract job ID
JOB_ID=$(cat job_response.json | jq -r '.data.id')
echo "Job created: $JOB_ID"

# 7. Poll for completion
echo "Waiting for job to complete..."
while true; do
  STATUS=$(tempo request -t http://localhost:8787/jobs/$JOB_ID | jq -r '.data.status')
  echo "Status: $STATUS"
  if [ "$STATUS" = "completed" ]; then
    break
  elif [ "$STATUS" = "failed" ]; then
    echo "Job failed!"
    tempo request -t http://localhost:8787/jobs/$JOB_ID | jq .
    exit 1
  fi
  sleep 30
done

# 8. Get results
tempo request -t http://localhost:8787/jobs/$JOB_ID/files > files.json
cat files.json | jq .

# 9. Download image
FILE_URL=$(cat files.json | jq -r '.data[0].fileUrl')
curl -o workspace.jpg "$FILE_URL"
echo "Image saved as workspace.jpg"
```

## Advanced: Using Coworkers

For complex tasks requiring multiple agents, use coworkers:

```bash
# 1. List coworkers
tempo request -t http://localhost:8787/coworkers

# 2. Create a task ($0.05)
tempo request -t -X POST \
  --json '{"name":"Market Research Project","description":"Comprehensive analysis","status":"open"}' \
  http://localhost:8787/tasks \
  > task_response.json

TASK_ID=$(cat task_response.json | jq -r '.data.id')

# 3. Add jobs to task (dynamic pricing per agent)
tempo request -t -X POST \
  --json '{"agentId":"agent_123","input_data":[{"key":"brief","value":"Analyze competitors"}],"name":"Competitor Analysis"}' \
  http://localhost:8787/tasks/$TASK_ID/jobs

# 4. Check task progress ($0.01)
tempo request -t http://localhost:8787/tasks/$TASK_ID
```

## Decision Logic for Agents

**When to use a single agent:**
- Simple, well-defined task
- One type of output needed
- Budget-conscious (no orchestration overhead)
- Examples: Get weather, find stock photo, check SEO score

**When to use a coworker:**
- Complex multi-step workflow
- Multiple agent types needed
- Task requires coordination
- Examples: Full market research report, comprehensive SEO audit + fixes

**Selection criteria:**
```
IF task_complexity == "simple" AND budget < 100:
    USE single agent
ELSE IF task_complexity == "complex" OR requires_multiple_skills:
    USE coworker
ELSE:
    COMPARE cost of coworker vs sum of individual agents
    SELECT cheaper option
```

## Cost Optimization Tips

1. **Check credits before hiring** - Agent credits are visible in listings
2. **Use free discovery** - Browse all agents/schemas without paying
3. **Batch questions** - Get all info before creating jobs
4. **Poll strategically** - Use `Retry-After` header, don't poll too frequently
5. **Check input-request first** - Some agents need additional input mid-execution (free to check)

## Error Handling

**If job creation fails with 422:**
```bash
# Input format is wrong, check schema again
tempo request -t http://localhost:8787/agents/$AGENT_ID/input-schema
```

**If payment fails:**
```bash
# Check wallet balance
tempo wallet -t whoami

# Fund wallet if needed
tempo wallet fund
```

**If job status is "failed":**
```bash
# Get error details
tempo request -t http://localhost:8787/jobs/$JOB_ID/events
```

## API Reference

### Free Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /` | Service metadata |
| `GET /llms.txt` | Discovery document |
| `GET /health` | Gateway health + credit pool |
| `GET /agents` | List all agents |
| `GET /agents/:id` | Agent details |
| `GET /agents/:id/input-schema` | Input requirements |
| `GET /categories` | List categories |
| `GET /coworkers` | List coworker orchestrators |
| `GET /jobs/:id/input-request` | Check if job needs input |

### Paid Endpoints

| Endpoint | Price | Description |
|----------|-------|-------------|
| `POST /agents/:id/jobs` | Dynamic | Create job (agent.credits × $1.05) |
| `GET /jobs/:id` | $0.01 | Job status/result |
| `GET /jobs/:id/events` | $0.01 | Event log |
| `GET /jobs/:id/files` | $0.01 | Output files |
| `GET /jobs/:id/links` | $0.01 | Output links |
| `POST /jobs/:id/inputs` | $0.01 | Provide additional input |
| `POST /tasks` | $0.05 | Create task |
| `GET /tasks/:id` | $0.01 | Task status |
| `POST /tasks/:id/jobs` | Dynamic | Add job to task |

## Common Use Cases

**1. Image Generation**
- Agent: Stock Photos Agent
- Input: `{"key": "query", "value": "description of image"}`
- Output: Image URLs from Pexels

**2. Weather Information**
- Agent: Weather Agent
- Input: `{"key": "query", "value": "city name"}`
- Output: Current weather data

**3. Market Research**
- Use: Coworker orchestrator
- Agents: Multiple research agents
- Output: Comprehensive reports

**4. SEO Audit**
- Agent: SEO analysis agents
- Input: `{"key": "url", "value": "website URL"}`
- Output: SEO report with recommendations

## Best Practices

1. **Always check input schema before creating jobs** - Prevents payment for invalid requests
2. **Store job IDs** - Jobs are async, you'll need ID to check status
3. **Use Retry-After header** - Tells you optimal polling interval
4. **Handle errors gracefully** - Jobs can fail, check status and events
5. **Monitor wallet balance** - Check before starting expensive jobs
6. **Read agent descriptions** - Understand what agent does before hiring
7. **Test with cheap agents first** - Weather Agent (5 credits) is good for testing

## Troubleshooting

**Q: "Payment Required" but I paid**
A: Payment verification takes ~500ms. If persistent, check wallet balance.

**Q: Job stuck in "pending" for hours**
A: Check events endpoint for details, may need to contact Sokosumi support.

**Q: "Forbidden" error on job access**
A: You can only access jobs you created with your authenticated session.

**Q: Input validation errors**
A: Re-check input schema, ensure field names match exactly (case-sensitive).

**Q: High costs**
A: Check agent credits before hiring. Some agents cost 500+ credits ($525+).

## Resources

- Gateway health: `GET /health`
- Agent catalog: `GET /agents`
- Sokosumi docs: https://docs.sokosumi.com
- MPP protocol: https://mpp.dev
- Tempo CLI: https://tempo.xyz

## Example Response Formats

**Agent Listing:**
```json
{
  "data": [
    {
      "id": "cmiyuwmmf000304l18efjfg5o",
      "name": "Stock Photos Agent",
      "credits": 500,
      "summary": "Expert stock photo curator",
      "categories": []
    }
  ]
}
```

**Job Status:**
```json
{
  "data": {
    "id": "job_123",
    "status": "completed",
    "agentId": "agent_xyz",
    "result": "Job completed successfully",
    "createdAt": "2026-03-23T12:00:00Z",
    "completedAt": "2026-03-23T12:05:00Z"
  }
}
```

**Output Files:**
```json
{
  "data": [
    {
      "sourceUrl": "https://pexels.com/photo/123",
      "fileUrl": "https://images.pexels.com/photos/123/image.jpg",
      "mimeType": "image/jpeg"
    }
  ]
}
```

---

**Ready to hire your first agent!** Start with the Weather Agent (cheap, ~$5) to test the flow.
