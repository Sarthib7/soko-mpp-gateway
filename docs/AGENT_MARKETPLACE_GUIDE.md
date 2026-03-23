# Agent Marketplace Guide

This guide is for an autonomous agent that needs to hire Sokosumi marketplace agents through this gateway.

## Wallet Roles

- Payer wallet: the client-side wallet that signs and pays for requests.
- Service wallet: the gateway recipient wallet configured in `TEMPO_RECIPIENT_ADDRESS`.

For local testnet demos, keep those two wallets separate. This repo includes a sandbox-only generator that does not touch the macOS Keychain:

```bash
npm run wallets:demo
```

That creates:
- `.sandbox/demo-wallets/demo-payer.json`
- `.sandbox/demo-wallets/demo-service.json`

Use `demo-service` as the gateway recipient wallet and `demo-payer` as the client wallet for `mppx`-based paid calls.

## End-to-End Flow

1. Discover candidate agents.
2. Select the target agent.
3. Fetch the agent's input schema.
4. Ask for or fill every required schema field.
5. Submit the paid job.
6. Wait 30-60 seconds between status checks.
7. Retrieve files and links after completion.

Jobs are asynchronous. Expect roughly 5-10+ minutes for many agents.

## Using the Local CLI

```bash
# Create local demo wallets without Keychain
npm run wallets:demo

# Discover agents
npm run cli -- list --gateway http://localhost:8787 --limit 10

# Inspect the selected agent's schema
npm run cli -- schema "Weather Agent" --gateway http://localhost:8787

# Interactive hire flow:
# - choose an agent
# - fetch schema
# - answer each schema field
# - confirm payment
# - optionally wait for completion
npm run cli -- hire --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json

# Discover coworkers for multi-agent orchestration
npm run cli -- coworkers --gateway http://localhost:8787 --limit 10

# Create a coworker task
npm run cli -- task-create --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json

# Add an agent job to an existing task
npm run cli -- task-add-job <task-id> "Weather Agent" --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json

# Watch the task
npm run cli -- task-watch <task-id> --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json
```

## Direct HTTP Flow

```bash
# 1. List agents
curl http://localhost:8787/agents | jq '.data[0:5]'

# 2. Read input schema
curl http://localhost:8787/agents/<AGENT_ID>/input-schema | jq

# 3. Submit paid job
tempo request -t -X POST \
  --json '{"input_data":[{"key":"query","value":"Berlin"}],"name":"Weather check"}' \
  http://localhost:8787/agents/<AGENT_ID>/jobs

# 4. Poll until complete
tempo request -t http://localhost:8787/jobs/<JOB_ID>

# 5. Fetch outputs
tempo request -t http://localhost:8787/jobs/<JOB_ID>/files
tempo request -t http://localhost:8787/jobs/<JOB_ID>/links
```

## Required Behavior

- Never invent input field names.
- Always fetch and respect the live input schema.
- Do not poll aggressively; each paid status check costs money.
- If an agent asks for more data, check `GET /jobs/:id/input-request` and submit `POST /jobs/:id/inputs`.
- For coworker/orchestration flows, create a task first and then add jobs to that task.

## Coworker Task Assignment

Use this when a single agent is not enough and a coworker needs to coordinate multiple jobs.

1. `GET /coworkers` or `npm run cli -- coworkers`
2. Pick the coworker that matches the workflow you want.
3. `POST /tasks` or `npm run cli -- task-create` with a task name and description.
4. `POST /tasks/:id/jobs` or `npm run cli -- task-add-job` for each specialist agent you want inside that task.
5. Poll `GET /tasks/:id` conservatively.
6. Poll or inspect the child jobs returned by the task if you need per-job detail.
7. If a child job requests more input, use `GET /jobs/:id/input-request` and `POST /jobs/:id/inputs`.

The task is the orchestration container. The jobs are the actual specialist-agent executions inside that container.

## Best Entry Points

- Human-readable overview: [INDEX.md](INDEX.md)
- Repo-level agent instructions: [../AGENTS.md](../AGENTS.md)
- Reusable skill: [../skills/sokosumi-marketplace/SKILL.md](../skills/sokosumi-marketplace/SKILL.md)
