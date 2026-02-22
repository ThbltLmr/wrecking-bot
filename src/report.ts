import fs from 'node:fs/promises';
import path from 'node:path';
import type { Report, RunConfig, ServerError, StepRecord } from './types.js';

export interface AgentResult {
  steps: StepRecord[];
  serverErrors: ServerError[];
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  agentSummary: string;
  result: 'found_5xx' | 'no_5xx' | 'error';
}

export function buildReport({
  config,
  agentResult,
  startedAt,
  finishedAt,
}: {
  config: RunConfig;
  agentResult: AgentResult;
  startedAt: string;
  finishedAt: string;
}): Report {
  return {
    version: '1.0',
    url: config.url,
    model: config.model,
    startedAt,
    finishedAt,
    totalSteps: agentResult.steps.length,
    result:
      agentResult.result === 'found_5xx'
        ? '5xx_found'
        : agentResult.result === 'no_5xx'
          ? 'no_5xx_found'
          : 'error',
    serverErrors: agentResult.serverErrors,
    steps: agentResult.steps,
    usage: agentResult.usage,
    agentSummary: agentResult.agentSummary,
  };
}

export async function writeReport(
  report: Report,
  runDir: string,
): Promise<string> {
  const reportPath = path.join(runDir, 'report.json');
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  return reportPath;
}
