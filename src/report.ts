import fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentResult, AuthConfig, Report, RunConfig } from './types.js';

function scrubCredentials(text: string, auth?: AuthConfig): string {
  if (!auth) return text;
  let scrubbed = text;
  const secrets = [auth.password, auth.email, auth.username].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
  for (const secret of secrets) {
    scrubbed = scrubbed.replaceAll(secret, '[REDACTED]');
  }
  return scrubbed;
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
    agentSummary: scrubCredentials(agentResult.agentSummary, config.auth),
  };
}

export async function writeReport({
  report,
  runDir,
}: {
  report: Report;
  runDir: string;
}): Promise<string> {
  const reportPath = path.join(runDir, 'report.json');
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  return reportPath;
}
