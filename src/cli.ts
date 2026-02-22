#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { defineCommand, runMain } from 'citty';
import { runAgent } from './agent.js';
import { BrowserController } from './browser.js';
import { buildReport, writeReport } from './report.js';
import { type AuthConfig, AuthConfigSchema, type RunConfig } from './types.js';

const main = defineCommand({
  meta: {
    name: 'wrecking-bot',
    version: '0.1.0',
    description:
      'Agentic chaos testing for web applications. Navigates a URL trying to trigger 5xx errors.',
  },
  args: {
    url: {
      type: 'positional',
      required: true,
      description: 'Target URL to test',
    },
    model: {
      type: 'string',
      default: 'gemini-2.5-flash',
      description: 'AI model identifier',
    },
    maxSteps: {
      type: 'string',
      default: '50',
      description: 'Maximum agent steps before stopping',
    },
    headless: {
      type: 'boolean',
      default: true,
      description: 'Run browser in headless mode',
    },
    auth: {
      type: 'string',
      description:
        'Auth credentials as JSON (e.g. \'{"email":"a@b.com","password":"secret"}\')',
    },
  },
  async run({ args }) {
    try {
      new URL(args.url);
    } catch {
      console.error(`Invalid URL: ${args.url}`);
      process.exit(1);
    }

    const maxSteps = parseInt(args.maxSteps, 10);
    if (Number.isNaN(maxSteps) || maxSteps < 1) {
      console.error(`Invalid maxSteps: ${args.maxSteps}`);
      process.exit(1);
    }

    let auth: AuthConfig | undefined;
    if (args.auth) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(args.auth);
      } catch {
        console.error(
          'Invalid --auth JSON. Expected format: \'{"email":"...","password":"..."}\'',
        );
        process.exit(1);
      }
      const result = AuthConfigSchema.safeParse(parsed);
      if (!result.success) {
        console.error(
          'Invalid --auth config:',
          result.error.issues.map((issue) => issue.message).join(', '),
        );
        console.error('Allowed keys: email, password, username');
        process.exit(1);
      }
      auth = result.data;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const runDir = path.resolve('.wrecking-bot', 'runs', timestamp);
    const screenshotsDir = path.join(runDir, 'screenshots');
    await fs.mkdir(screenshotsDir, { recursive: true });

    const config: RunConfig = {
      url: args.url,
      model: args.model,
      maxSteps,
      headless: args.headless,
      runDir,
      screenshotsDir,
      ...(auth !== undefined ? { auth } : {}),
    };

    console.log('Wrecking-bot starting...');
    console.log(`  Target: ${config.url}`);
    console.log(`  Model:  ${config.model}`);
    console.log(`  Steps:  ${config.maxSteps} max`);
    console.log(`  Output: ${config.runDir}`);
    if (auth) console.log('  Auth:   provided');
    console.log('');

    const startedAt = new Date().toISOString();
    const browser = new BrowserController(config);

    try {
      await browser.launch();
      await browser.navigateTo(config.url);

      const agentResult = await runAgent(browser, config);

      const finishedAt = new Date().toISOString();
      const report = buildReport({
        config,
        agentResult,
        startedAt,
        finishedAt,
      });
      const reportPath = await writeReport({ report, runDir });

      console.log('');
      console.log('=== Run Complete ===');
      console.log(`Result: ${report.result}`);
      console.log(`Steps:  ${report.totalSteps}`);
      console.log(`5xx errors: ${report.serverErrors.length}`);
      console.log(`Report: ${reportPath}`);
      console.log(`Trace:  ${path.join(runDir, 'trace.zip')}`);

      if (report.result === '5xx_found' || report.result === 'error') {
        console.log('');
        console.log('Agent summary:');
        console.log(report.agentSummary);
      }

      const exitCodes: Record<string, number> = {
        '5xx_found': 1,
        no_5xx_found: 0,
        error: 2,
      };
      process.exit(exitCodes[report.result] ?? 2);
    } catch (err) {
      console.error('Fatal error:', err);
      process.exit(2);
    } finally {
      await browser.cleanup().catch(() => {});
    }
  },
});

runMain(main);
