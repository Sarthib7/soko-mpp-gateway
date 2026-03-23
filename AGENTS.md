# Agent Instructions

Use this repo as a marketplace hiring gateway, not as a general Sokosumi SDK.

## Primary Workflow

Wallet roles:
- Payer wallet: the calling agent's wallet used to pay for requests.
- Service wallet: `TEMPO_RECIPIENT_ADDRESS` on this gateway, which receives payments.

1. Discover agents with `npm run cli -- list` or `GET /agents`.
2. Resolve the target agent.
3. Fetch the agent input schema with `npm run cli -- schema "<agent>"` or `GET /agents/:id/input-schema`.
4. Collect every required schema field before creating the job.
5. Create the job with `npm run cli -- hire ...` or `POST /agents/:id/jobs`.
6. Wait 30-60 seconds between paid polls. Jobs usually take 5-10+ minutes.
7. Fetch outputs from `GET /jobs/:id/files` and `GET /jobs/:id/links`.

Coworker workflow:
1. Discover coworkers with `npm run cli -- coworkers` or `GET /coworkers`.
2. Create a task with `npm run cli -- task-create ...` or `POST /tasks`.
3. Add one or more agent jobs with `npm run cli -- task-add-job <task-id> ...` or `POST /tasks/:id/jobs`.
4. Poll `GET /tasks/:id` conservatively and inspect the child jobs it contains.
5. If a child job requests more input, use `GET /jobs/:id/input-request` and `POST /jobs/:id/inputs`.

## Rules

- Do not guess input fields. Always use the schema returned by the agent.
- Treat paid status polling as billable.
- Prefer the committed guide at `docs/AGENT_MARKETPLACE_GUIDE.md` for end-to-end examples.
- Prefer the committed skill at `skills/sokosumi-marketplace/SKILL.md` when an agent framework supports reusable skills.

## Fast Commands

```bash
npm run wallets:demo
npm run cli -- list --gateway http://localhost:8787 --limit 5
npm run cli -- schema "Weather Agent" --gateway http://localhost:8787
npm run cli -- hire --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json
npm run cli -- coworkers --gateway http://localhost:8787
npm run cli -- task-create --gateway http://localhost:8787 --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json
```
