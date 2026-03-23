#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const readline = require('node:readline/promises');

const DEFAULT_GATEWAY = normalizeGateway(
  process.env.SOKOSUMI_GATEWAY_URL || 'http://127.0.0.1:8787'
);
const DEFAULT_CLIENT = process.env.SOKOSUMI_PAY_CLIENT || 'tempo';
const FALLBACK_TEMPO_BIN = process.env.HOME
  ? path.join(process.env.HOME, '.tempo', 'bin', 'tempo')
  : null;
const RUNNING_STATUSES = new Set([
  'pending',
  'payment_pending',
  'running',
  'queued',
  'open',
  'processing',
  'created',
]);

function normalizeGateway(url) {
  return String(url || '').replace(/\/$/, '');
}

function parseArgs(argv) {
  const args = { _: [] };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (token === '-h' || token === '--help') {
      args.help = true;
      continue;
    }

    if (!token.startsWith('--')) {
      args._.push(token);
      continue;
    }

    const equalsIndex = token.indexOf('=');
    let key;
    let value;

    if (equalsIndex >= 0) {
      key = token.slice(2, equalsIndex);
      value = token.slice(equalsIndex + 1);
    } else {
      key = token.slice(2);
      const next = argv[index + 1];
      if (next && !next.startsWith('--')) {
        value = next;
        index += 1;
      } else {
        value = true;
      }
    }

    if (args[key] === undefined) {
      args[key] = value;
    } else if (Array.isArray(args[key])) {
      args[key].push(value);
    } else {
      args[key] = [args[key], value];
    }
  }

  return args;
}

function asArray(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function parseInteger(value, fallback) {
  if (value === undefined) return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error(`Expected a positive integer, got "${value}".`);
  }
  return parsed;
}

function priceForAgent(agent) {
  return (Number(agent.credits || 0) * 1.05).toFixed(4);
}

function printUsage() {
  console.log(`Sokosumi CLI

Usage:
  sokosumi list [--gateway URL] [--search QUERY] [--limit N]
  sokosumi coworkers [--gateway URL] [--search QUERY] [--limit N]
  sokosumi schema <agent-id-or-name> [--gateway URL]
  sokosumi hire [agent-id-or-name] [--gateway URL] [--input key=value ...] [--name JOB_NAME] [--wait] [--yes]
  sokosumi watch <job-id> [--gateway URL] [--client tempo|mppx] [--private-key-file PATH] [--poll-interval SECONDS]
  sokosumi task-create [coworker-id-or-name] [--gateway URL] [--name TASK_NAME] [--description TEXT] [--wait] [--yes]
  sokosumi task-add-job <task-id> [agent-id-or-name] [--gateway URL] [--input key=value ...] [--name JOB_NAME] [--wait] [--yes]
  sokosumi task-watch <task-id> [--gateway URL] [--client tempo|mppx] [--private-key-file PATH] [--poll-interval SECONDS]

Notes:
  - "hire" and "task-add-job" can prompt you to choose an agent and fill the live input schema.
  - "task-create" can prompt you to choose a coworker and define the task.
  - Paid commands use tempo CLI by default.
  - Use --client mppx --private-key-file .sandbox/demo-wallets/demo-payer.json to avoid Keychain.
  - Each paid status poll costs the normal gateway read fee.
`);
}

async function fetchJson(url) {
  let text;
  let response;

  try {
    response = await fetch(url);
    text = await response.text();
  } catch (error) {
    const curlResult = executeCommand('curl', ['-sS', url]);
    if (curlResult.error || curlResult.status !== 0) {
      throw error;
    }
    text = curlResult.stdout;
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Expected JSON from ${url}, received: ${text.slice(0, 200)}`);
  }

  if (response && !response.ok) {
    throw new Error(body.message || body.error || `Request failed with status ${response.status}`);
  }

  return body;
}

function normalizeCollection(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body.data)) return body.data;
  return [];
}

function normalizeSchemaFields(body) {
  if (Array.isArray(body?.data?.input_data)) return body.data.input_data;
  if (Array.isArray(body?.input_data)) return body.input_data;
  return [];
}

function extractResponseData(payload) {
  if (payload && typeof payload === 'object' && payload.data) return payload.data;
  return payload;
}

async function getAgents(gateway) {
  return normalizeCollection(await fetchJson(`${gateway}/agents`));
}

async function getCoworkers(gateway) {
  return normalizeCollection(await fetchJson(`${gateway}/coworkers`));
}

async function resolveAgent(gateway, reference) {
  const agents = await getAgents(gateway);

  const exact = agents.find((agent) => agent.id === reference || agent.name === reference);
  if (exact) return exact;

  const needle = String(reference || '').toLowerCase();
  const matches = agents.filter((agent) => {
    const haystack = [agent.id, agent.name, agent.summary, agent.description]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });

  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new Error(`No agent matched "${reference}". Try "sokosumi list --search ${reference}".`);
  }

  throw new Error(
    `Multiple agents matched "${reference}": ${matches
      .slice(0, 5)
      .map((agent) => `${agent.name} [${agent.id}]`)
      .join(', ')}`
  );
}

async function resolveCoworker(gateway, reference) {
  const coworkers = await getCoworkers(gateway);

  const exact = coworkers.find(
    (coworker) =>
      coworker.id === reference || coworker.name === reference || coworker.slug === reference
  );
  if (exact) return exact;

  const needle = String(reference || '').toLowerCase();
  const matches = coworkers.filter((coworker) => {
    const haystack = [
      coworker.id,
      coworker.slug,
      coworker.name,
      coworker.company,
      coworker.caption,
      coworker.description,
      ...(Array.isArray(coworker.capabilities) ? coworker.capabilities : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });

  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new Error(
      `No coworker matched "${reference}". Try "sokosumi coworkers --search ${reference}".`
    );
  }

  throw new Error(
    `Multiple coworkers matched "${reference}": ${matches
      .slice(0, 5)
      .map((coworker) => `${coworker.name} [${coworker.id}]`)
      .join(', ')}`
  );
}

function buildInputData(inputs) {
  return asArray(inputs).map((pair) => {
    const separator = String(pair).indexOf('=');
    if (separator < 0) {
      throw new Error(`Invalid --input "${pair}". Use key=value.`);
    }

    return {
      key: String(pair).slice(0, separator),
      value: String(pair).slice(separator + 1),
    };
  });
}

function extractJson(text) {
  const trimmed = String(text || '').trim();
  const match = trimmed.match(/(\{[\s\S]*\}|\[[\s\S]*\])\s*$/);
  if (!match) {
    throw new Error(`Could not find JSON in command output:\n${trimmed || '(empty output)'}`);
  }
  return match[1];
}

function createPrompt() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

async function askQuestion(rl, question, options = {}) {
  const { required = false, defaultValue = '' } = options;

  while (true) {
    const suffix = defaultValue ? ` [${defaultValue}]` : '';
    const answer = (await rl.question(`${question}${suffix}: `)).trim();
    const value = answer || defaultValue;

    if (required && !value) {
      continue;
    }

    return value;
  }
}

async function askYesNo(rl, question, defaultYes = true) {
  const suffix = defaultYes ? '[Y/n]' : '[y/N]';
  const answer = (await rl.question(`${question} ${suffix} `)).trim().toLowerCase();

  if (!answer) return defaultYes;
  return answer === 'y' || answer === 'yes';
}

async function chooseAgent(rl, gateway, reference) {
  if (reference) {
    return resolveAgent(gateway, reference);
  }

  const agents = await getAgents(gateway);
  const preview = agents.slice(0, 12);

  console.error('Available agents:');
  preview.forEach((agent, index) => {
    console.error(
      `  ${index + 1}. ${agent.name} [${agent.id}] - ${agent.credits} credits (~$${priceForAgent(agent)})`
    );
  });
  console.error('');

  const selection = await askQuestion(rl, 'Select an agent by number, id, or name', {
    required: true,
  });
  const numericSelection = Number.parseInt(selection, 10);

  if (
    Number.isInteger(numericSelection) &&
    numericSelection >= 1 &&
    numericSelection <= preview.length
  ) {
    return preview[numericSelection - 1];
  }

  return resolveAgent(gateway, selection);
}

async function chooseCoworker(rl, gateway, reference) {
  if (reference) {
    return resolveCoworker(gateway, reference);
  }

  const coworkers = await getCoworkers(gateway);
  const preview = coworkers.slice(0, 12);

  console.error('Available coworkers:');
  preview.forEach((coworker, index) => {
    const capabilities = Array.isArray(coworker.capabilities)
      ? coworker.capabilities.join(', ')
      : 'n/a';
    console.error(
      `  ${index + 1}. ${coworker.name} [${coworker.id}] - capabilities: ${capabilities}`
    );
  });
  console.error('');

  const selection = await askQuestion(rl, 'Select a coworker by number, id, slug, or name', {
    required: true,
  });
  const numericSelection = Number.parseInt(selection, 10);

  if (
    Number.isInteger(numericSelection) &&
    numericSelection >= 1 &&
    numericSelection <= preview.length
  ) {
    return preview[numericSelection - 1];
  }

  return resolveCoworker(gateway, selection);
}

async function promptForSchemaInputs(rl, schemaBody) {
  const fields = normalizeSchemaFields(schemaBody);

  if (fields.length === 0) {
    throw new Error('This agent did not return any input fields in its schema.');
  }

  const inputData = [];

  for (const field of fields) {
    const fieldId = field.id || field.name;
    const fieldName = field.name || field.id || 'input';
    const description = field?.data?.description;
    const placeholder = field?.data?.placeholder;

    if (description) {
      console.error(`${fieldName}: ${description}`);
    }
    if (placeholder) {
      console.error(`  example: ${placeholder}`);
    }

    const value = await askQuestion(rl, `${fieldName}`, {
      required: true,
    });

    inputData.push({
      key: fieldId,
      value,
    });
  }

  return inputData;
}

function loadPrivateKeyFromFile(filePath) {
  const absolutePath = path.resolve(String(filePath));
  const raw = fs.readFileSync(absolutePath, 'utf8').trim();

  if (!raw) {
    throw new Error(`Private key file "${absolutePath}" was empty.`);
  }

  try {
    const parsed = JSON.parse(raw);
    const key = parsed.privateKey || parsed.private_key;
    if (typeof key === 'string' && key.trim()) {
      return key.trim();
    }
  } catch {}

  return raw;
}

function resolvePrivateKey(args) {
  if (args['private-key']) {
    return String(args['private-key']).trim();
  }

  const filePath = args['private-key-file'] || process.env.SOKOSUMI_MPPX_PRIVATE_KEY_FILE;
  if (filePath) {
    return loadPrivateKeyFromFile(filePath);
  }

  return process.env.MPPX_PRIVATE_KEY?.trim() || undefined;
}

function executeCommand(command, args, extraEnv = {}) {
  let result = spawnSync(command, args, {
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });

  if (
    result.error &&
    result.error.code === 'ENOENT' &&
    command === 'tempo' &&
    FALLBACK_TEMPO_BIN
  ) {
    result = spawnSync(FALLBACK_TEMPO_BIN, args, {
      encoding: 'utf8',
      env: { ...process.env, ...extraEnv },
    });
  }

  return result;
}

function runPaidRequest({ client, method, url, body, privateKey }) {
  const requestMethod = method || 'GET';
  let command;
  let args;
  const extraEnv = {};

  if (client === 'tempo') {
    command = 'tempo';
    args = ['request', '-t'];
  } else if (client === 'mppx') {
    command = 'npx';
    args = ['mppx', url];
    if (privateKey) {
      extraEnv.MPPX_PRIVATE_KEY = privateKey;
    }
  } else {
    throw new Error(`Unsupported client "${client}". Use "tempo" or "mppx".`);
  }

  if (requestMethod !== 'GET') {
    args.push('-X', requestMethod);
  }

  if (body) {
    if (client === 'tempo') {
      args.push('--json', JSON.stringify(body));
    } else {
      args.push('-J', JSON.stringify(body));
    }
  }

  const result = executeCommand(command, args, extraEnv);

  if (result.error) {
    if (result.error.code === 'ENOENT') {
      throw new Error(
        client === 'tempo'
          ? 'tempo CLI is not installed or not on PATH.'
          : 'npx is not available to run mppx.'
      );
    }
    throw result.error;
  }

  const combinedOutput = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
  if (result.status !== 0) {
    throw new Error(combinedOutput || `${command} exited with status ${result.status}`);
  }

  return JSON.parse(extractJson(combinedOutput));
}

function resourceState(payload) {
  const data = extractResponseData(payload);
  return {
    data,
    status: String(data?.status || 'unknown').toLowerCase(),
  };
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function commandList(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const search = args.search ? String(args.search).toLowerCase() : null;
  const limit = parseInteger(args.limit, 10);
  let agents = await getAgents(gateway);

  if (search) {
    agents = agents.filter((agent) =>
      [agent.name, agent.summary, agent.description]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(search)
    );
  }

  agents.slice(0, limit).forEach((agent) => {
    console.log(`${agent.name} [${agent.id}]`);
    console.log(`  credits: ${agent.credits} (~$${priceForAgent(agent)})`);
    if (agent.summary) {
      console.log(`  summary: ${agent.summary}`);
    }
    console.log('');
  });

  if (agents.length === 0) {
    console.log('No agents matched.');
  }
}

async function commandCoworkers(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const search = args.search ? String(args.search).toLowerCase() : null;
  const limit = parseInteger(args.limit, 10);
  let coworkers = await getCoworkers(gateway);

  if (search) {
    coworkers = coworkers.filter((coworker) =>
      [
        coworker.name,
        coworker.slug,
        coworker.company,
        coworker.caption,
        coworker.description,
        ...(Array.isArray(coworker.capabilities) ? coworker.capabilities : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(search)
    );
  }

  coworkers.slice(0, limit).forEach((coworker) => {
    console.log(`${coworker.name} [${coworker.id}]`);
    if (coworker.company) {
      console.log(`  company: ${coworker.company}`);
    }
    if (Array.isArray(coworker.capabilities) && coworker.capabilities.length > 0) {
      console.log(`  capabilities: ${coworker.capabilities.join(', ')}`);
    }
    if (coworker.description) {
      console.log(`  description: ${coworker.description}`);
    }
    console.log('');
  });

  if (coworkers.length === 0) {
    console.log('No coworkers matched.');
  }
}

async function commandSchema(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const reference = args._[1];
  if (!reference) {
    throw new Error('schema requires an agent id or name.');
  }

  const agent = await resolveAgent(gateway, reference);
  const schema = await fetchJson(`${gateway}/agents/${agent.id}/input-schema`);
  console.log(JSON.stringify(schema, null, 2));
}

async function printJobOutputs(gateway, client, jobId, privateKey) {
  for (const suffix of ['files', 'links']) {
    try {
      const payload = runPaidRequest({
        client,
        url: `${gateway}/jobs/${jobId}/${suffix}`,
        privateKey,
      });
      console.log(`\n${suffix.toUpperCase()}:`);
      console.log(JSON.stringify(payload, null, 2));
    } catch (error) {
      console.error(`Could not fetch ${suffix}: ${error.message}`);
    }
  }
}

async function watchJob({ gateway, client, jobId, pollIntervalSeconds, privateKey }) {
  while (true) {
    const payload = runPaidRequest({
      client,
      url: `${gateway}/jobs/${jobId}`,
      privateKey,
    });
    const { data, status } = resourceState(payload);

    console.error(`Job ${jobId}: ${status}${data?.name ? ` (${data.name})` : ''}`);
    console.log(JSON.stringify(payload, null, 2));

    if (!RUNNING_STATUSES.has(status)) {
      if (status === 'completed') {
        await printJobOutputs(gateway, client, jobId, privateKey);
      }
      return payload;
    }

    console.error(`Waiting ${pollIntervalSeconds}s before the next paid status check...`);
    await sleep(pollIntervalSeconds * 1000);
  }
}

function summarizeTaskChildren(task) {
  if (!Array.isArray(task?.jobs) || task.jobs.length === 0) {
    return '';
  }

  const preview = task.jobs
    .slice(0, 4)
    .map((job) => `${job.name || job.id || 'job'}:${job.status || 'unknown'}`)
    .join(', ');
  const suffix = task.jobs.length > 4 ? ', ...' : '';

  return ` | jobs: ${preview}${suffix}`;
}

async function watchTask({ gateway, client, taskId, pollIntervalSeconds, privateKey }) {
  while (true) {
    const payload = runPaidRequest({
      client,
      url: `${gateway}/tasks/${taskId}`,
      privateKey,
    });
    const { data, status } = resourceState(payload);

    console.error(
      `Task ${taskId}: ${status}${data?.name ? ` (${data.name})` : ''}${summarizeTaskChildren(data)}`
    );
    console.log(JSON.stringify(payload, null, 2));

    if (!RUNNING_STATUSES.has(status)) {
      return payload;
    }

    console.error(`Waiting ${pollIntervalSeconds}s before the next paid task status check...`);
    await sleep(pollIntervalSeconds * 1000);
  }
}

async function commandHire(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const client = String(args.client || DEFAULT_CLIENT);
  const privateKey = resolvePrivateKey(args);
  const reference = args._[1];
  const needsInteractiveAgent = !reference;
  const needsInteractiveInputs = !args.json && buildInputData(args.input).length === 0;
  const needsConfirmation = !args.yes;
  const needsInteractiveWait = args.wait === undefined && !args.yes;

  if (
    (needsInteractiveAgent || needsInteractiveInputs || needsConfirmation || needsInteractiveWait) &&
    (!process.stdin.isTTY || !process.stdout.isTTY)
  ) {
    throw new Error(
      'Interactive hire requires a TTY. Pass an agent plus --input/--json and --yes for non-interactive use.'
    );
  }

  let agent;
  let payload;
  let shouldWait = Boolean(args.wait);
  let confirmed = Boolean(args.yes);

  if (needsInteractiveAgent || needsInteractiveInputs || needsConfirmation || needsInteractiveWait) {
    const rl = createPrompt();

    try {
      agent = await chooseAgent(rl, gateway, reference);
      console.error(`Selected ${agent.name} [${agent.id}] for approximately $${priceForAgent(agent)}.`);

      if (args.json) {
        payload = JSON.parse(String(args.json));
      } else {
        const schema = await fetchJson(`${gateway}/agents/${agent.id}/input-schema`);
        const inputData =
          buildInputData(args.input).length > 0
            ? buildInputData(args.input)
            : await promptForSchemaInputs(rl, schema);

        const jobName =
          args.name !== undefined ? String(args.name) : await askQuestion(rl, 'Job name (optional)');

        payload = {
          input_data: inputData,
          name: jobName || undefined,
        };

        if (args['max-accepted-credits']) {
          payload.max_accepted_credits = Number(args['max-accepted-credits']);
        }
      }

      if (!args.yes) {
        confirmed = await askYesNo(rl, 'Proceed with payment?', true);
      }

      if (confirmed && args.wait === undefined) {
        shouldWait = await askYesNo(
          rl,
          'Wait for completion after the job is created? Each poll costs the normal read fee.',
          true
        );
      }
    } finally {
      rl.close();
    }
  } else {
    agent = await resolveAgent(gateway, reference);
    console.error(`Hiring ${agent.name} [${agent.id}] for approximately $${priceForAgent(agent)}.`);

    payload = JSON.parse(String(args.json || '{}'));
    if (!args.json) {
      payload = {
        input_data: buildInputData(args.input),
        name: args.name ? String(args.name) : undefined,
      };

      if (args['max-accepted-credits']) {
        payload.max_accepted_credits = Number(args['max-accepted-credits']);
      }
    }
  }

  if (!confirmed) {
    console.error('Cancelled before payment.');
    return;
  }

  const response = runPaidRequest({
    client,
    method: 'POST',
    url: `${gateway}/agents/${agent.id}/jobs`,
    body: payload,
    privateKey,
  });

  console.log(JSON.stringify(response, null, 2));

  const jobId = extractResponseData(response)?.id;
  if (!jobId) {
    console.error('No job id was returned, so there is nothing to watch.');
    return;
  }

  if (shouldWait) {
    const pollIntervalSeconds = parseInteger(args['poll-interval'], 30);
    console.error(`Job ${jobId} created. Watching until completion. Each poll costs the normal read fee.`);
    await watchJob({
      gateway,
      client,
      jobId,
      pollIntervalSeconds,
      privateKey,
    });
  } else {
    console.error(`Job ${jobId} created. Use "sokosumi watch ${jobId}" to wait for completion.`);
  }
}

async function commandWatch(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const client = String(args.client || DEFAULT_CLIENT);
  const privateKey = resolvePrivateKey(args);
  const jobId = args._[1];
  if (!jobId) {
    throw new Error('watch requires a job id.');
  }

  const pollIntervalSeconds = parseInteger(args['poll-interval'], 30);
  await watchJob({
    gateway,
    client,
    jobId,
    pollIntervalSeconds,
    privateKey,
  });
}

async function commandTaskCreate(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const client = String(args.client || DEFAULT_CLIENT);
  const privateKey = resolvePrivateKey(args);
  const reference = args.coworker || args._[1];
  const needsInteractiveCoworker = !reference;
  const needsInteractiveName = args.name === undefined;
  const needsInteractiveDescription = args.description === undefined;
  const needsConfirmation = !args.yes;
  const needsInteractiveWait = args.wait === undefined && !args.yes;

  if (
    (needsInteractiveCoworker ||
      needsInteractiveName ||
      needsInteractiveDescription ||
      needsConfirmation ||
      needsInteractiveWait) &&
    (!process.stdin.isTTY || !process.stdout.isTTY)
  ) {
    throw new Error(
      'Interactive task creation requires a TTY. Pass --coworker/argument, --name, --description, and --yes for non-interactive use.'
    );
  }

  let coworker;
  let payload;
  let shouldWait = Boolean(args.wait);
  let confirmed = Boolean(args.yes);

  if (
    needsInteractiveCoworker ||
    needsInteractiveName ||
    needsInteractiveDescription ||
    needsConfirmation ||
    needsInteractiveWait
  ) {
    const rl = createPrompt();

    try {
      coworker = await chooseCoworker(rl, gateway, reference);
      console.error(`Selected coworker ${coworker.name} [${coworker.id}].`);

      const taskName =
        args.name !== undefined
          ? String(args.name)
          : await askQuestion(rl, 'Task name', {
              required: true,
              defaultValue: `Task for ${coworker.name}`,
            });

      const description =
        args.description !== undefined
          ? String(args.description)
          : await askQuestion(rl, 'Task description', { required: true });

      payload = {
        coworkerId: coworker.id,
        name: taskName,
        description,
      };

      if (!args.yes) {
        confirmed = await askYesNo(rl, 'Proceed with payment?', true);
      }

      if (confirmed && args.wait === undefined) {
        shouldWait = await askYesNo(
          rl,
          'Watch the task after creation? Each poll costs the normal read fee.',
          true
        );
      }
    } finally {
      rl.close();
    }
  } else {
    coworker = await resolveCoworker(gateway, reference);
    payload = {
      coworkerId: coworker.id,
      name: String(args.name),
      description: String(args.description),
    };
  }

  if (!confirmed) {
    console.error('Cancelled before payment.');
    return;
  }

  const response = runPaidRequest({
    client,
    method: 'POST',
    url: `${gateway}/tasks`,
    body: payload,
    privateKey,
  });

  console.log(JSON.stringify(response, null, 2));

  const taskId = extractResponseData(response)?.id;
  if (!taskId) {
    console.error('No task id was returned, so there is nothing to watch.');
    return;
  }

  if (shouldWait) {
    const pollIntervalSeconds = parseInteger(args['poll-interval'], 30);
    console.error(`Task ${taskId} created. Watching until completion. Each poll costs the normal read fee.`);
    await watchTask({
      gateway,
      client,
      taskId,
      pollIntervalSeconds,
      privateKey,
    });
  } else {
    console.error(`Task ${taskId} created. Use "sokosumi task-watch ${taskId}" to follow it.`);
  }
}

async function commandTaskAddJob(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const client = String(args.client || DEFAULT_CLIENT);
  const privateKey = resolvePrivateKey(args);
  const taskId = args._[1];
  const reference = args._[2];

  if (!taskId) {
    throw new Error('task-add-job requires a task id.');
  }

  const needsInteractiveAgent = !reference;
  const needsInteractiveInputs = !args.json && buildInputData(args.input).length === 0;
  const needsConfirmation = !args.yes;
  const needsInteractiveWait = args.wait === undefined && !args.yes;

  if (
    (needsInteractiveAgent || needsInteractiveInputs || needsConfirmation || needsInteractiveWait) &&
    (!process.stdin.isTTY || !process.stdout.isTTY)
  ) {
    throw new Error(
      'Interactive task-add-job requires a TTY. Pass a task id, agent, inputs/json, and --yes for non-interactive use.'
    );
  }

  let agent;
  let payload;
  let shouldWait = Boolean(args.wait);
  let confirmed = Boolean(args.yes);

  if (needsInteractiveAgent || needsInteractiveInputs || needsConfirmation || needsInteractiveWait) {
    const rl = createPrompt();

    try {
      agent = await chooseAgent(rl, gateway, reference);
      console.error(
        `Selected ${agent.name} [${agent.id}] for task ${taskId} at approximately $${priceForAgent(agent)}.`
      );

      if (args.json) {
        payload = JSON.parse(String(args.json));
      } else {
        const schema = await fetchJson(`${gateway}/agents/${agent.id}/input-schema`);
        const inputData =
          buildInputData(args.input).length > 0
            ? buildInputData(args.input)
            : await promptForSchemaInputs(rl, schema);

        const jobName =
          args.name !== undefined ? String(args.name) : await askQuestion(rl, 'Job name (optional)');

        payload = {
          agentId: agent.id,
          input_data: inputData,
          name: jobName || undefined,
        };

        if (args['max-accepted-credits']) {
          payload.max_accepted_credits = Number(args['max-accepted-credits']);
        }
      }

      if (!payload.agentId && !payload.agent_id) {
        payload.agentId = agent.id;
      }

      if (!args.yes) {
        confirmed = await askYesNo(rl, 'Proceed with payment?', true);
      }

      if (confirmed && args.wait === undefined) {
        shouldWait = await askYesNo(
          rl,
          'Watch the created job after submission? Each poll costs the normal read fee.',
          true
        );
      }
    } finally {
      rl.close();
    }
  } else {
    agent = await resolveAgent(gateway, reference);

    payload = JSON.parse(String(args.json || '{}'));
    if (!args.json) {
      payload = {
        agentId: agent.id,
        input_data: buildInputData(args.input),
        name: args.name ? String(args.name) : undefined,
      };

      if (args['max-accepted-credits']) {
        payload.max_accepted_credits = Number(args['max-accepted-credits']);
      }
    } else if (!payload.agentId && !payload.agent_id) {
      payload.agentId = agent.id;
    }
  }

  if (!confirmed) {
    console.error('Cancelled before payment.');
    return;
  }

  const response = runPaidRequest({
    client,
    method: 'POST',
    url: `${gateway}/tasks/${taskId}/jobs`,
    body: payload,
    privateKey,
  });

  console.log(JSON.stringify(response, null, 2));

  const jobId = extractResponseData(response)?.id;
  if (!shouldWait) {
    console.error(
      jobId
        ? `Job ${jobId} created inside task ${taskId}. Use "sokosumi watch ${jobId}" or "sokosumi task-watch ${taskId}".`
        : `Job added to task ${taskId}. Use "sokosumi task-watch ${taskId}" to follow progress.`
    );
    return;
  }

  const pollIntervalSeconds = parseInteger(args['poll-interval'], 30);
  if (jobId) {
    await watchJob({
      gateway,
      client,
      jobId,
      pollIntervalSeconds,
      privateKey,
    });
    return;
  }

  await watchTask({
    gateway,
    client,
    taskId,
    pollIntervalSeconds,
    privateKey,
  });
}

async function commandTaskWatch(args) {
  const gateway = normalizeGateway(args.gateway || DEFAULT_GATEWAY);
  const client = String(args.client || DEFAULT_CLIENT);
  const privateKey = resolvePrivateKey(args);
  const taskId = args._[1];
  if (!taskId) {
    throw new Error('task-watch requires a task id.');
  }

  const pollIntervalSeconds = parseInteger(args['poll-interval'], 30);
  await watchTask({
    gateway,
    client,
    taskId,
    pollIntervalSeconds,
    privateKey,
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];

  if (!command || args.help) {
    printUsage();
    return;
  }

  switch (command) {
    case 'list':
      await commandList(args);
      return;
    case 'coworkers':
      await commandCoworkers(args);
      return;
    case 'schema':
      await commandSchema(args);
      return;
    case 'hire':
      await commandHire(args);
      return;
    case 'watch':
      await commandWatch(args);
      return;
    case 'task-create':
      await commandTaskCreate(args);
      return;
    case 'task-add-job':
      await commandTaskAddJob(args);
      return;
    case 'task-watch':
      await commandTaskWatch(args);
      return;
    default:
      throw new Error(`Unknown command "${command}".`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
