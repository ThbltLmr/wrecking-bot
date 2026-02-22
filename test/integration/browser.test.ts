import { mkdtemp, stat } from 'node:fs/promises';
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
import type { RunConfig } from '../../src/types.js';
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

function makeConfig(dir: string): RunConfig {
  return {
    url: serverUrl,
    model: 'gemini-2.5-flash',
    maxSteps: 10,
    headless: true,
    runDir: dir,
    screenshotsDir: path.join(dir, 'screenshots'),
  };
}

describe('BrowserController', () => {
  let tempDir: string;
  let browser: BrowserController;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'wrecking-bot-browser-'));
    const screenshotsDir = path.join(tempDir, 'screenshots');
    await import('node:fs/promises').then((fs) =>
      fs.mkdir(screenshotsDir, { recursive: true }),
    );
    browser = new BrowserController(makeConfig(tempDir));
  });

  afterEach(async () => {
    if (browser.browser) {
      await browser.cleanup().catch(() => {});
    }
  });

  it('launches a browser with a page', async () => {
    await browser.launch();
    expect(browser.browser).not.toBeNull();
    expect(browser.context).not.toBeNull();
    expect(browser.page).not.toBeNull();
  });

  it('navigates to URL and returns a snapshot', async () => {
    await browser.launch();
    const snap = await browser.navigateTo(serverUrl);

    expect(snap.tree).toContain('Form');
    expect(Object.keys(snap.refs).length).toBeGreaterThan(0);
  });

  it('snapshot returns accessibility tree with refs', async () => {
    await browser.launch();
    await browser.navigateTo(serverUrl);
    const snap = await browser.snapshot();

    expect(snap.tree).toBeTruthy();
    expect(snap.refs).toBeTruthy();
    // Should have refs for the nav links
    const refKeys = Object.keys(snap.refs);
    expect(refKeys.length).toBeGreaterThan(0);
  });

  it('getLocator resolves a ref to a working locator', async () => {
    await browser.launch();
    const snap = await browser.navigateTo(serverUrl);

    // Find a link ref
    const linkRef = Object.entries(snap.refs).find(
      ([, data]) => data.role === 'link',
    );
    expect(linkRef).toBeTruthy();

    const locator = browser.getLocator(linkRef![0]);
    expect(locator).toBeTruthy();
    await expect(locator.count()).resolves.toBeGreaterThan(0);
  });

  it('getLocator throws on unknown ref', async () => {
    await browser.launch();
    await browser.navigateTo(serverUrl);

    expect(() => browser.getLocator('e999')).toThrow('not found');
  });

  it('takes a screenshot and saves it', async () => {
    await browser.launch();
    await browser.navigateTo(serverUrl);

    const filePath = await browser.screenshot('test-shot.png');
    const s = await stat(filePath);
    expect(s.size).toBeGreaterThan(0);
  });

  it('cleanup saves trace.zip and closes browser', async () => {
    await browser.launch();
    await browser.navigateTo(serverUrl);
    await browser.cleanup();

    const tracePath = path.join(tempDir, 'trace.zip');
    const s = await stat(tracePath);
    expect(s.size).toBeGreaterThan(0);
    expect(browser.browser!.isConnected()).toBe(false);
  });

  it('detector fires on 5xx response', async () => {
    await browser.launch();
    await browser.navigateTo(`${serverUrl}/error-page`);

    expect(browser.detector.found).toBe(true);
    expect(browser.detector.all.length).toBeGreaterThan(0);
    expect(browser.detector.all[0].status).toBe(500);
  });

  it('detector does not fire on 2xx/4xx', async () => {
    await browser.launch();
    await browser.navigateTo(serverUrl);

    expect(browser.detector.found).toBe(false);
  });
});
