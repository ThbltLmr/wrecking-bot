import path from 'node:path';
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Locator,
  type Page,
} from 'playwright-core';
import { FiveXXDetector } from './detector.js';
import {
  type EnhancedSnapshot,
  getEnhancedSnapshot,
  parseRef,
  type RefMap,
} from './snapshot.js';
import type { RunConfig } from './types.js';

type PlaywrightRole = Parameters<Page['getByRole']>[0];

const PLAYWRIGHT_ROLES: ReadonlySet<string> = new Set<PlaywrightRole>([
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'blockquote',
  'button',
  'caption',
  'cell',
  'checkbox',
  'code',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'deletion',
  'dialog',
  'directory',
  'document',
  'emphasis',
  'feed',
  'figure',
  'form',
  'generic',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'insertion',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'marquee',
  'math',
  'meter',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'navigation',
  'none',
  'note',
  'option',
  'paragraph',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'strong',
  'subscript',
  'superscript',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'time',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
]);

function isPlaywrightRole(role: string): role is PlaywrightRole {
  return PLAYWRIGHT_ROLES.has(role);
}

export class BrowserController {
  browser: Browser | null = null;
  context: BrowserContext | null = null;
  page: Page | null = null;
  detector: FiveXXDetector;
  private refMap: RefMap = {};
  private config: RunConfig;

  constructor(config: RunConfig) {
    this.config = config;
    this.detector = new FiveXXDetector();
  }

  private getPage(): Page {
    if (!this.page)
      throw new Error('Browser not launched. Call launch() first.');
    return this.page;
  }

  async launch(): Promise<void> {
    this.browser = await chromium.launch({ headless: this.config.headless });
    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    await this.context.tracing.start({ screenshots: true, snapshots: true });
    this.page = await this.context.newPage();
    this.detector.attach(this.page);
  }

  async navigateTo(url: string): Promise<EnhancedSnapshot> {
    await this.getPage().goto(url, { waitUntil: 'domcontentloaded' });
    return this.snapshot();
  }

  async snapshot(): Promise<EnhancedSnapshot> {
    const snap = await getEnhancedSnapshot(this.getPage(), {
      interactive: true,
      compact: true,
    });
    this.refMap = snap.refs;
    return snap;
  }

  getLocator(refArg: string): Locator {
    const ref = parseRef(refArg);
    if (!ref) throw new Error(`Invalid ref format: "${refArg}"`);

    const data = this.refMap[ref];
    if (!data) {
      const available = Object.keys(this.refMap).join(', ');
      throw new Error(`Ref "${ref}" not found. Available: ${available}`);
    }

    const page = this.getPage();

    if (data.role === 'clickable' || data.role === 'focusable') {
      return page.locator(data.selector);
    }

    if (!isPlaywrightRole(data.role)) {
      throw new Error(`Unexpected non-ARIA role: ${data.role}`);
    }

    let locator: Locator;
    if (data.name) {
      locator = page.getByRole(data.role, {
        name: data.name,
        exact: true,
      });
    } else {
      locator = page.getByRole(data.role);
    }

    if (data.nth !== undefined) {
      locator = locator.nth(data.nth);
    }

    return locator;
  }

  async screenshot(filename: string): Promise<string> {
    const filePath = path.join(this.config.screenshotsDir, filename);
    await this.getPage().screenshot({ path: filePath });
    return filePath;
  }

  async cleanup(): Promise<void> {
    if (this.context) {
      const tracePath = path.join(this.config.runDir, 'trace.zip');
      await this.context.tracing.stop({ path: tracePath });
    }
    if (this.browser) {
      await this.browser.close();
    }
  }
}
