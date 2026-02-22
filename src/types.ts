import { z } from 'zod';

export interface AuthConfig {
  email?: string | undefined;
  password?: string | undefined;
  username?: string | undefined;
}

export const AuthConfigSchema: z.ZodType<AuthConfig> = z.strictObject({
  email: z.string().optional(),
  password: z.string().optional(),
  username: z.string().optional(),
});

export interface RunConfig {
  url: string;
  model: string;
  maxSteps: number;
  headless: boolean;
  runDir: string;
  screenshotsDir: string;
  auth?: AuthConfig;
}

export interface ServerError {
  url: string;
  method: string;
  status: number;
  statusText: string;
  timestamp: string;
  stepNumber: number;
  headers: Record<string, string>;
}

export interface StepRecord {
  stepNumber: number;
  timestamp: string;
  toolName: string | null;
  toolInput: Record<string, unknown> | null;
  screenshotPath: string | null;
  serverErrors: ServerError[];
}

export interface AgentResult {
  steps: StepRecord[];
  serverErrors: ServerError[];
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  agentSummary: string;
  result: 'found_5xx' | 'no_5xx' | 'error';
}

export interface Report {
  version: '1.0';
  url: string;
  model: string;
  startedAt: string;
  finishedAt: string;
  totalSteps: number;
  result: '5xx_found' | 'no_5xx_found' | 'error';
  serverErrors: ServerError[];
  steps: StepRecord[];
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  agentSummary: string;
}
