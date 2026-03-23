import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { Mppx, tempo } from 'mppx/server';
import type { Env } from './types';
import { SokosumiClient } from './sokosumi';
import { calculateJobPrice, calculateTaskPrice } from './pricing';
import { LLMS_TXT, SKILL_MD } from './discovery';

const app = new Hono<{ Bindings: Env }>();

// Global CORS middleware
app.use('*', cors({
  origin: '*',
  allowHeaders: ['Content-Type', 'Authorization', 'Payment'],
  exposeHeaders: ['Payment', 'Receipt', 'Retry-After', 'X-Sokosumi-Job-Id', 'X-Sokosumi-Poll-Interval'],
  allowMethods: ['GET', 'POST', 'OPTIONS'],
}));

// Request logging middleware
app.use('*', async (c, next) => {
  const start = Date.now();
  await next();
  const duration = Date.now() - start;
  console.log(`${c.req.method} ${c.req.path} - ${c.res.status} - ${duration}ms`);
});

// Lazy-initialized MPP instance (secrets not available at module scope)
let cachedMppx: any = null;

function getMppx(env: Env) {
  if (!cachedMppx) {
    const isTestnet = env.TEMPO_TESTNET === 'true';

    const config: any = {
      methods: [
        tempo({
          testnet: isTestnet,
          // For testnet: use pathUSD (0x20c0...0000)
          // For mainnet: use USDC (0x20C0...8b50)
          currency: isTestnet
            ? '0x20c0000000000000000000000000000000000000' as `0x${string}`
            : '0x20C000000000000000000000b9537d11c60E8b50' as `0x${string}`,
          recipient: env.TEMPO_RECIPIENT_ADDRESS as `0x${string}`,
          // Only set chainId for mainnet
          ...(isTestnet ? {} : { chainId: 4217 }),
        }),
      ],
    };

    // Only include secretKey if it's actually provided
    if (env.MPP_SECRET_KEY) {
      config.secretKey = env.MPP_SECRET_KEY;
    }

    cachedMppx = Mppx.create(config);
  }
  return cachedMppx;
}

// Lazy-initialized Sokosumi client
let cachedSokosumi: SokosumiClient | null = null;

function getSokosumiClient(env: Env): SokosumiClient {
  if (!cachedSokosumi) {
    cachedSokosumi = new SokosumiClient({
      apiKey: env.SOKOSUMI_API_KEY,
      baseUrl: env.SOKOSUMI_API_URL || 'https://api.sokosumi.com/v1',
    });
  }
  return cachedSokosumi;
}

function normalizeSchemaPayload(schemaResponse: any) {
  return schemaResponse?.data || schemaResponse;
}

function coerceInputValue(rawValue: any, field: any) {
  if (rawValue === null || rawValue === undefined) return rawValue;
  if (typeof rawValue !== 'string') return rawValue;

  const fieldType = String(field?.type || '').toLowerCase();
  const trimmed = rawValue.trim();

  if (fieldType === 'checkbox') {
    if (/^(true|yes|y|1)$/i.test(trimmed)) return true;
    if (/^(false|no|n|0)$/i.test(trimmed)) return false;
  }

  if (fieldType === 'number') {
    const parsed = Number(trimmed);
    if (!Number.isNaN(parsed)) return parsed;
  }

  if (fieldType === 'checkbox-group' || fieldType === 'multi-select' || fieldType === 'multiselect') {
    return trimmed
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  return rawValue;
}

function buildUpstreamInputData(inputData: any[], inputSchema: any) {
  const fields = Array.isArray(inputSchema?.input_data) ? inputSchema.input_data : [];
  const fieldMap = new Map(
    fields.map((field: any) => [String(field.id || field.name || ''), field])
  );

  return Object.fromEntries(
    inputData.map((entry: any) => {
      const key = String(entry?.key || entry?.id || '');
      const field = fieldMap.get(key);
      return [key, coerceInputValue(entry?.value, field)];
    })
  );
}

// ========== FREE DISCOVERY ROUTES ==========

app.get('/', (c) => {
  const isTestnet = c.env.TEMPO_TESTNET === 'true';

  return c.json({
    name: 'Sokosumi AI Agent Marketplace',
    description: 'Hire specialized AI agents and coworker orchestrators for market research, competitive analysis, data visualization, SEO audits, and project management. Pay per job via MPP.',
    version: '1.0.0',
    protocol: 'MPP',
    payment: {
      methods: ['tempo'],
      currencies: [isTestnet ? 'pathUSD' : 'USDC'],
      network: isTestnet ? 'Tempo Testnet (Moderato)' : 'Tempo Mainnet',
      chainId: isTestnet ? 42431 : 4217,
    },
    endpoints: {
      free: [
        'GET /agents',
        'GET /agents/:id',
        'GET /agents/:id/input-schema',
        'GET /categories',
        'GET /coworkers',
        'GET /jobs/:id/input-request',
        'GET /llms.txt',
        'GET /SKILL.md',
        'GET /health',
      ],
      paid: [
        'POST /agents/:id/jobs (dynamic price per agent)',
        'GET /jobs/:id ($0.01)',
        'GET /jobs/:id/events ($0.01)',
        'GET /jobs/:id/files ($0.01)',
        'GET /jobs/:id/links ($0.01)',
        'POST /jobs/:id/inputs ($0.01)',
        'POST /tasks ($0.05)',
        'GET /tasks/:id ($0.01)',
        'POST /tasks/:id/jobs (dynamic price)',
      ],
    },
    docs: 'https://docs.sokosumi.com',
    llms_txt: `${c.req.url.replace(/\/$/, '')}/llms.txt`,
  });
});

app.get('/llms.txt', (c) => {
  return c.text(LLMS_TXT);
});

app.get('/SKILL.md', (c) => {
  return c.text(SKILL_MD);
});

app.get('/health', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  let credits = null;

  try {
    const res = await sokosumi.request('/users/me/credits');
    if (res.ok) {
      const data = (await res.json()) as any;
      credits = data.data?.credits ?? data.credits ?? null;
    }
  } catch {
    // Non-critical — health check still passes
  }

  const totalCredits =
    typeof credits === 'number'
      ? credits
      : typeof credits?.total === 'number'
        ? credits.total
        : typeof credits?.subscription?.credits?.remaining === 'number'
          ? credits.subscription.credits.remaining
          : null;

  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    creditPool: credits,
    warning: totalCredits !== null && totalCredits < 100 ? 'Credit pool low — top up soon' : undefined,
  });
});

// ========== FREE PROXY ROUTES ==========

app.get('/agents', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  const qs = new URL(c.req.url).searchParams.toString();
  const res = await sokosumi.proxy('/agents', { method: 'GET', queryString: qs });
  return new Response(res.body, { status: res.status, headers: res.headers });
});

app.get('/agents/:id', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/agents/${c.req.param('id')}`, { method: 'GET' });
  return new Response(res.body, { status: res.status, headers: res.headers });
});

app.get('/agents/:id/input-schema', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/agents/${c.req.param('id')}/input-schema`, { method: 'GET' });
  return new Response(res.body, { status: res.status, headers: res.headers });
});

app.get('/categories', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy('/categories', { method: 'GET' });
  return new Response(res.body, { status: res.status, headers: res.headers });
});

app.get('/coworkers', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  const qs = new URL(c.req.url).searchParams.toString();
  const res = await sokosumi.proxy('/coworkers', { method: 'GET', queryString: qs });
  return new Response(res.body, { status: res.status, headers: res.headers });
});

// ========== PAID ROUTES: JOB CREATION (DYNAMIC PRICING) ==========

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

  // Normalize input format (accept both snake_case and camelCase)
  const inputData = body.input_data || body.inputData;
  if (!inputData || !Array.isArray(inputData)) {
    return c.json({ error: 'input_data (array of {key, value}) is required' }, 400);
  }

  // 2. Fetch agent to get price
  let agent: any;
  try {
    agent = await sokosumi.getAgent(agentId);
  } catch (error) {
    return c.json({ error: 'Agent not found', details: (error as Error).message }, 404);
  }

  let inputSchema: any;
  try {
    const schemaRes = await sokosumi.proxy(`/agents/${agentId}/input-schema`, { method: 'GET' });
    const schemaData = await schemaRes.json();
    inputSchema = normalizeSchemaPayload(schemaData);
  } catch (error) {
    return c.json({ error: 'Could not fetch agent input schema', details: (error as Error).message }, 502);
  }

  // 3. Calculate dynamic price
  const baseCostUSD = agent.credits * parseFloat(c.env.CREDIT_TO_USD_RATE);
  const markup = baseCostUSD * parseFloat(c.env.OPERATOR_MARKUP);
  const totalPrice = calculateJobPrice(
    agent.credits,
    parseFloat(c.env.CREDIT_TO_USD_RATE),
    parseFloat(c.env.OPERATOR_MARKUP)
  );

  // 4. Charge
  const response = await mppx.charge({ amount: totalPrice })(c.req.raw);
  if (response.status === 402) return response.challenge;

  // 5. Payment verified — create job on Sokosumi
  const sokosumiBody = JSON.stringify({
    inputSchema,
    inputData: buildUpstreamInputData(inputData, inputSchema),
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

// ========== PAID ROUTES: JOB LIFECYCLE ==========

app.get('/jobs/:id', async (c) => {
  const mppx = getMppx(c.env);
  const result = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}`, { method: 'GET' });
  const data = await res.json();

  const response = result.withReceipt(Response.json(data, { status: res.status }));

  // Add poll hint if job is still running
  const jobData = (data as any)?.data || data;
  if (jobData?.status === 'pending' || jobData?.status === 'running') {
    response.headers.set('Retry-After', '15');
  }

  return response;
});

app.get('/jobs/:id/events', async (c) => {
  const mppx = getMppx(c.env);
  const result = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}/events`, { method: 'GET' });
  const data = await res.json();

  return result.withReceipt(Response.json(data, { status: res.status }));
});

app.get('/jobs/:id/files', async (c) => {
  const mppx = getMppx(c.env);
  const result = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}/files`, { method: 'GET' });
  const data = await res.json();

  return result.withReceipt(Response.json(data, { status: res.status }));
});

app.get('/jobs/:id/links', async (c) => {
  const mppx = getMppx(c.env);
  const result = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}/links`, { method: 'GET' });
  const data = await res.json();

  return result.withReceipt(Response.json(data, { status: res.status }));
});

// FREE: Check if job needs additional input
app.get('/jobs/:id/input-request', async (c) => {
  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}/input-request`, { method: 'GET' });
  return new Response(res.body, { status: res.status, headers: res.headers });
});

app.post('/jobs/:id/inputs', async (c) => {
  const mppx = getMppx(c.env);
  const result = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const res = await sokosumi.proxy(`/jobs/${c.req.param('id')}/inputs`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const data = await res.json();

  return result.withReceipt(Response.json(data, { status: res.status }));
});

// ========== PAID ROUTES: TASKS & COWORKERS ==========

app.post('/tasks', async (c) => {
  const mppx = getMppx(c.env);
  const taskPrice = calculateTaskPrice(parseFloat(c.env.OPERATOR_MARKUP));
  const result = await mppx.charge({ amount: taskPrice })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const res = await sokosumi.proxy('/tasks', {
    method: 'POST',
    body: JSON.stringify({
      name: body.name,
      description: body.description,
      coworkerId: body.coworkerId || body.coworker_id,
      status: body.status || body.taskStatus || 'READY',
      origin: body.origin || 'SOKOSUMI',
    }),
  });
  const data = await res.json();

  return result.withReceipt(Response.json(data, { status: res.status }));
});

app.get('/tasks/:id', async (c) => {
  const mppx = getMppx(c.env);
  const result = await mppx.charge({ amount: c.env.MIN_READ_CHARGE_USD })(c.req.raw);
  if (result.status === 402) return result.challenge;

  const sokosumi = getSokosumiClient(c.env);
  const res = await sokosumi.proxy(`/tasks/${c.req.param('id')}`, { method: 'GET' });
  const data = await res.json();

  return result.withReceipt(Response.json(data, { status: res.status }));
});

app.post('/tasks/:id/jobs', async (c) => {
  const mppx = getMppx(c.env);
  const sokosumi = getSokosumiClient(c.env);
  const taskId = c.req.param('id');

  // 1. Validate body BEFORE charging
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const agentId = body.agentId || body.agent_id;
  const inputData = body.input_data || body.inputData;

  if (!agentId) {
    return c.json({ error: 'agentId is required' }, 400);
  }
  if (!inputData || !Array.isArray(inputData)) {
    return c.json({ error: 'input_data (array of {key, value}) is required' }, 400);
  }

  // 2. Fetch agent to get price
  let agent: any;
  try {
    agent = await sokosumi.getAgent(agentId);
  } catch (error) {
    return c.json({ error: 'Agent not found', details: (error as Error).message }, 404);
  }

  let inputSchema: any;
  try {
    const schemaRes = await sokosumi.proxy(`/agents/${agentId}/input-schema`, { method: 'GET' });
    const schemaData = await schemaRes.json();
    inputSchema = normalizeSchemaPayload(schemaData);
  } catch (error) {
    return c.json({ error: 'Could not fetch agent input schema', details: (error as Error).message }, 502);
  }

  // 3. Calculate dynamic price
  const totalPrice = calculateJobPrice(
    agent.credits,
    parseFloat(c.env.CREDIT_TO_USD_RATE),
    parseFloat(c.env.OPERATOR_MARKUP)
  );

  // 4. Charge
  const response = await mppx.charge({ amount: totalPrice })(c.req.raw);
  if (response.status === 402) return response.challenge;

  // 5. Payment verified — add job to task
  const sokosumiBody = JSON.stringify({
    agentId: agentId,
    inputSchema,
    inputData: buildUpstreamInputData(inputData, inputSchema),
    name: body.name || undefined,
    maxCredits: body.max_accepted_credits || body.maxCredits || agent.credits,
  });

  const res = await sokosumi.proxy(`/tasks/${taskId}/jobs`, {
    method: 'POST',
    body: sokosumiBody,
  });

  const data = await res.json();

  return response.withReceipt(Response.json(data, { status: res.status }));
});

// ========== ERROR HANDLER ==========

app.onError((err, c) => {
  console.error('Error:', err);
  return c.json(
    {
      error: 'Internal server error',
      message: err.message,
      timestamp: new Date().toISOString(),
    },
    500
  );
});

// ========== 404 HANDLER ==========

app.notFound((c) => {
  return c.json(
    {
      error: 'Not found',
      message: `Route ${c.req.method} ${c.req.path} not found`,
      availableEndpoints: {
        free: [
          '/agents',
          '/agents/:id',
          '/categories',
          '/coworkers',
          '/jobs/:id/input-request',
          '/llms.txt',
          '/SKILL.md',
          '/health',
        ],
        paid: [
          'POST /agents/:id/jobs',
          'GET /jobs/:id',
          'POST /tasks',
          'GET /tasks/:id',
        ],
      },
    },
    404
  );
});

export default app;
