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
    if (!res.ok) {
      const errorText = await res.text().catch(() => 'Unknown error');
      throw new Error(`Sokosumi API error: ${res.status} - ${errorText}`);
    }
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
