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
  TEMPO_TESTNET?: string;       // "true" for testnet, "false" for mainnet
}

export interface SokosumiAgent {
  id: string;
  name: string;
  credits: number;
  summary: string | null;
  description: string;
  image?: string | null;
  icon?: string | null;
  categories: Array<{ id: string; name: string; slug: string }>;
  metrics: {
    executions: { count: number; averageTime: number | null };
    ratings: { total: number; average: number | null };
  };
  author: {
    name: string | null;
    organization: string | null;
    image?: string | null;
    email?: string | null;
  };
  legal?: {
    privacyPolicy?: string | null;
    termsOfService?: string | null;
  };
}

export interface SokosumiJob {
  id: string;
  status: string; // pending | running | completed | failed
  agentId: string;
  credits: number;
  name: string | null;
  result: string | null;
  resultHash?: string | null;
  createdAt: string;
  completedAt: string | null;
  taskId?: string | null;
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
  image?: string | null;
}

export interface SokosumiTask {
  id: string;
  name: string;
  description: string | null;
  status: string;
  coworkerId: string | null;
  credits: number;
  events: any[];
  jobs: SokosumiJob[];
}
