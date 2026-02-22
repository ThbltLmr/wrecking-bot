import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildReport, writeReport } from '../../src/report.js';
import type { AgentResult, RunConfig } from '../../src/types.js';

const baseConfig: RunConfig = {
  url: 'https://example.com',
  model: 'gemini-2.5-flash',
  maxSteps: 50,
  headless: true,
  runDir: '/tmp/test-run',
  screenshotsDir: '/tmp/test-run/screenshots',
};

function makeAgentResult(overrides?: Partial<AgentResult>): AgentResult {
  return {
    steps: [
      {
        stepNumber: 1,
        timestamp: '2026-02-22T10:00:01Z',
        toolName: 'click',
        toolInput: { ref: 'e3' },
        screenshotPath: '/tmp/test-run/screenshots/step-001.png',
        serverErrors: [],
      },
    ],
    serverErrors: [],
    usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    agentSummary: 'No errors found.',
    result: 'no_5xx',
    ...overrides,
  };
}

describe('buildReport', () => {
  it('produces correct structure with no_5xx_found', () => {
    const report = buildReport({
      config: baseConfig,
      agentResult: makeAgentResult(),
      startedAt: '2026-02-22T10:00:00Z',
      finishedAt: '2026-02-22T10:01:00Z',
    });

    expect(report.version).toBe('1.0');
    expect(report.url).toBe('https://example.com');
    expect(report.model).toBe('gemini-2.5-flash');
    expect(report.result).toBe('no_5xx_found');
    expect(report.totalSteps).toBe(1);
    expect(report.startedAt).toBe('2026-02-22T10:00:00Z');
    expect(report.finishedAt).toBe('2026-02-22T10:01:00Z');
    expect(report.serverErrors).toEqual([]);
    expect(report.steps).toHaveLength(1);
    expect(report.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
    });
    expect(report.agentSummary).toBe('No errors found.');
  });

  it('produces correct structure with 5xx_found', () => {
    const serverError = {
      url: 'http://example.com/api',
      method: 'GET',
      status: 500,
      statusText: 'Internal Server Error',
      timestamp: '2026-02-22T10:00:30Z',
      stepNumber: 1,
      headers: {},
    };

    const report = buildReport({
      config: baseConfig,
      agentResult: makeAgentResult({
        result: 'found_5xx',
        serverErrors: [serverError],
        agentSummary: 'Triggered a 500 on /api.',
      }),
      startedAt: '2026-02-22T10:00:00Z',
      finishedAt: '2026-02-22T10:01:00Z',
    });

    expect(report.result).toBe('5xx_found');
    expect(report.serverErrors).toHaveLength(1);
    expect(report.serverErrors[0].status).toBe(500);
    expect(report.agentSummary).toBe('Triggered a 500 on /api.');
  });

  it('scrubs auth credentials from agentSummary', () => {
    const configWithAuth: RunConfig = {
      ...baseConfig,
      auth: {
        email: 'user@test.com',
        password: 's3cret!',
        username: 'testuser',
      },
    };

    const report = buildReport({
      config: configWithAuth,
      agentResult: makeAgentResult({
        agentSummary:
          'I logged in as user@test.com with password s3cret! (username testuser).',
      }),
      startedAt: '2026-02-22T10:00:00Z',
      finishedAt: '2026-02-22T10:01:00Z',
    });

    expect(report.agentSummary).not.toContain('user@test.com');
    expect(report.agentSummary).not.toContain('s3cret!');
    expect(report.agentSummary).not.toContain('testuser');
    expect(report.agentSummary).toContain('[REDACTED]');
  });

  it('maps error result correctly', () => {
    const report = buildReport({
      config: baseConfig,
      agentResult: makeAgentResult({ result: 'error' }),
      startedAt: '2026-02-22T10:00:00Z',
      finishedAt: '2026-02-22T10:01:00Z',
    });

    expect(report.result).toBe('error');
  });
});

describe('writeReport', () => {
  it('writes valid JSON to report.json', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'wrecking-bot-test-'));
    const report = buildReport({
      config: baseConfig,
      agentResult: makeAgentResult(),
      startedAt: '2026-02-22T10:00:00Z',
      finishedAt: '2026-02-22T10:01:00Z',
    });

    const reportPath = await writeReport({ report, runDir: dir });
    expect(reportPath).toBe(path.join(dir, 'report.json'));

    const content = await readFile(reportPath, 'utf-8');
    const parsed = JSON.parse(content);
    expect(parsed.version).toBe('1.0');
    expect(parsed.url).toBe('https://example.com');
  });
});
