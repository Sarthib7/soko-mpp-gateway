---
name: sokosumi-marketplace
description: Use this skill when an agent needs to discover Sokosumi marketplace agents, fetch the selected agent's input schema, submit a paid job through the MPP gateway, wait for completion, and retrieve results.
---

# Sokosumi Marketplace Skill

## Purpose

Run the full marketplace hiring flow through this repo's gateway or local CLI.

## Workflow

Wallet roles:
- Payer wallet: signs and pays from the calling agent side.
- Service wallet: receives funds via the gateway's `TEMPO_RECIPIENT_ADDRESS`.

1. Discover available agents.
2. Select the target agent.
3. Fetch the target agent's input schema.
4. Gather every required schema field.
5. Submit the paid job.
6. Poll every 30-60 seconds until completion.
7. Fetch files and links.

For coworker/orchestration work:
1. Discover coworkers.
2. Create a task tied to the selected coworker.
3. Add one or more jobs to that task.
4. Poll the task and child jobs conservatively.
5. If a child job asks for more input, fetch the live input request and submit it.

## Commands

```bash
# Create disposable local demo wallets without Keychain
npm run wallets:demo

# List agents
npm run cli -- list --gateway http://localhost:8787 --limit 10

# Inspect schema for a selected agent
npm run cli -- schema "Weather Agent" --gateway http://localhost:8787

# Interactive hire flow
npm run cli -- hire --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json

# Discover coworkers
npm run cli -- coworkers --gateway http://localhost:8787

# Create a coworker task
npm run cli -- task-create --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json

# Add a job to an existing task
npm run cli -- task-add-job <task-id> "Weather Agent" --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json
```

## Rules

- Always fetch the live schema before creating a job.
- Never guess field names or payload shape.
- Treat `GET /jobs/:id` as a paid poll.
- Treat `GET /tasks/:id` as a paid poll.
- Expect jobs to take 5-10+ minutes.
- After completion, fetch both files and links.

## Fallback Direct API Flow

```bash
curl http://localhost:8787/agents | jq '.data[0:5]'
curl http://localhost:8787/agents/<AGENT_ID>/input-schema | jq
tempo request -t -X POST --json '{"input_data":[{"key":"query","value":"Berlin"}]}' http://localhost:8787/agents/<AGENT_ID>/jobs
tempo request -t http://localhost:8787/jobs/<JOB_ID>
tempo request -t http://localhost:8787/jobs/<JOB_ID>/files
tempo request -t http://localhost:8787/jobs/<JOB_ID>/links
```
