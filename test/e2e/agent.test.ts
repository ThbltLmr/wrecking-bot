import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { BrowserController } from '../../src/browser.js';
import type { AgentResult } from '../../src/report.js';
import { buildReport, writeReport } from '../../src/report.js';
import { createTools } from '../../src/tools.js';
import type { RunConfig, StepRecord } from '../../src/types.js';
import { startTestServer } from '../fixtures/test-server.js';

let serverUrl: string;
let closeServer: () => Promise<void>;

beforeAll(async () => {
  const server = await startTestServer();
  serverUrl = server.url;
  closeServer = server.close;
});

afterAll(async () => {
  await closeServer();
});

async function simulateAgentRun(
  browser: BrowserController,
  script: { toolName: string; args: Record<string, unknown> }[],
): Promise<AgentResult> {
  const tools = createTools(browser);
  const stepRecords: StepRecord[] = [];
  let stepCounter = 0;

  await browser.snapshot();

  for (const action of script) {
    stepCounter++;
    browser.detector.setStep(stepCounter);

    const toolDef = tools[action.toolName];
    if (!toolDef?.execute) throw new Error(`Unknown tool: ${action.toolName}`);
    await toolDef.execute(action.args, {
      toolCallId: '',
      messages: [],
      abortSignal: undefined,
    });

    const screenshotFilename = `step-${String(stepCounter).padStart(3, '0')}.png`;
    const screenshotPath = await browser.screenshot(screenshotFilename);

    stepRecords.push({
      stepNumber: stepCounter,
      timestamp: new Date().toISOString(),
      toolName: action.toolName,
      toolInput: action.args,
      screenshotPath,
      serverErrors: browser.detector.errorsForStep(stepCounter),
    });
  }

  return {
    steps: stepRecords,
    serverErrors: browser.detector.all,
    usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    agentSummary: browser.detector.found
      ? 'Successfully triggered a 5xx error.'
      : 'No 5xx errors found.',
    result: browser.detector.found ? 'found_5xx' : 'no_5xx',
  };
}

describe('Agent E2E (scripted)', () => {
  let tempDir: string;
  let browser: BrowserController;
  let config: RunConfig;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'wrecking-bot-e2e-'));
    const screenshotsDir = path.join(tempDir, 'screenshots');
    await import('node:fs/promises').then((fs) =>
      fs.mkdir(screenshotsDir, { recursive: true }),
    );
    config = {
      url: serverUrl,
      model: 'gemini-2.5-flash',
      maxSteps: 10,
      headless: true,
      runDir: tempDir,
      screenshotsDir,
    };
    browser = new BrowserController(config);
    await browser.launch();
    await browser.navigateTo(serverUrl);
  });

  afterEach(async () => {
    await browser.cleanup().catch(() => {});
  });

  it('clicking error page triggers 5xx_found report', async () => {
    const snap = await browser.snapshot();
    const errorRef = Object.entries(snap.refs).find(
      ([, data]) => data.name === 'Error Page',
    );
    expect(errorRef).toBeTruthy();

    const agentResult = await simulateAgentRun(browser, [
      { toolName: 'click', args: { ref: errorRef![0] } },
    ]);

    const report = buildReport({
      config,
      agentResult,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    });
    const reportPath = await writeReport(report, tempDir);

    expect(report.result).toBe('5xx_found');
    expect(report.serverErrors.length).toBeGreaterThan(0);
    expect(report.serverErrors[0].status).toBe(500);
    expect(report.totalSteps).toBe(1);
    expect(report.agentSummary).toContain('5xx');

    const content = JSON.parse(await readFile(reportPath, 'utf-8'));
    expect(content.result).toBe('5xx_found');
  });

  it('visiting only safe pages produces no_5xx_found report', async () => {
    const snap = await browser.snapshot();
    const formRef = Object.entries(snap.refs).find(
      ([, data]) => data.name === 'Form',
    );
    expect(formRef).toBeTruthy();

    const agentResult = await simulateAgentRun(browser, [
      { toolName: 'click', args: { ref: formRef![0] } },
    ]);

    const report = buildReport({
      config,
      agentResult,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    });
    expect(report.result).toBe('no_5xx_found');
    expect(report.serverErrors).toHaveLength(0);
  });

  it('screenshots directory contains one PNG per step', async () => {
    const snap = await browser.snapshot();
    const formRef = Object.entries(snap.refs).find(
      ([, data]) => data.name === 'Form',
    );

    await simulateAgentRun(browser, [
      { toolName: 'click', args: { ref: formRef![0] } },
      { toolName: 'reload', args: {} },
    ]);

    const screenshots = await readdir(config.screenshotsDir);
    const pngs = screenshots.filter((file) => file.endsWith('.png'));
    expect(pngs).toHaveLength(2);
    expect(pngs).toContain('step-001.png');
    expect(pngs).toContain('step-002.png');
  });

  it('trace.zip is created after cleanup', async () => {
    const snap = await browser.snapshot();
    const formRef = Object.entries(snap.refs).find(
      ([, data]) => data.name === 'Form',
    );

    await simulateAgentRun(browser, [
      { toolName: 'click', args: { ref: formRef![0] } },
    ]);

    await browser.cleanup();
    const tracePath = path.join(tempDir, 'trace.zip');
    const traceStats = await stat(tracePath);
    expect(traceStats.size).toBeGreaterThan(0);
  });

  it('report contains correct step records', async () => {
    const snap = await browser.snapshot();
    const formRef = Object.entries(snap.refs).find(
      ([, data]) => data.name === 'Form',
    );

    const agentResult = await simulateAgentRun(browser, [
      { toolName: 'click', args: { ref: formRef![0] } },
    ]);

    const report = buildReport({
      config,
      agentResult,
      startedAt: '2026-01-01T00:00:00Z',
      finishedAt: '2026-01-01T00:01:00Z',
    });
    expect(report.steps).toHaveLength(1);
    expect(report.steps[0].toolName).toBe('click');
    expect(report.steps[0].toolInput).toEqual({ ref: formRef![0] });
    expect(report.steps[0].screenshotPath).toContain('step-001.png');
    expect(report.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
    });
  });
});
