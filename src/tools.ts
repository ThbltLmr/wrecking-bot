import { type ToolSet, tool } from 'ai';
import { z } from 'zod';
import type { EnhancedSnapshot } from './snapshot.js';
import type { ServerError } from './types.js';

export interface ToolsLocator {
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  selectOption(value: string): Promise<string[]>;
  setChecked(checked: boolean): Promise<void>;
  hover(): Promise<void>;
  evaluate(
    pageFunction: (element: Element, arg: number) => void,
    arg: number,
  ): Promise<void>;
}

export interface ToolsBrowser {
  page: {
    keyboard: {
      type(text: string): Promise<void>;
      press(key: string): Promise<void>;
    };
    mouse: {
      wheel(deltaX: number, deltaY: number): Promise<void>;
    };
    goto(url: string, options?: { waitUntil?: string }): Promise<unknown>;
    goBack(): Promise<unknown>;
    goForward(): Promise<unknown>;
    reload(): Promise<unknown>;
    waitForLoadState(state?: string): Promise<void>;
  } | null;
  detector: { found: boolean; all: ServerError[] };
  getLocator(ref: string): ToolsLocator;
  snapshot(): Promise<EnhancedSnapshot>;
}

function getPage(browser: ToolsBrowser): NonNullable<ToolsBrowser['page']> {
  if (!browser.page) throw new Error('Browser page not available.');
  return browser.page;
}

async function afterAction(browser: ToolsBrowser): Promise<string> {
  await getPage(browser)
    .waitForLoadState('networkidle')
    .catch(() => {});
  const snap = await browser.snapshot();
  const errorSuffix = browser.detector.found
    ? `\n\n[5XX ERROR DETECTED] ${JSON.stringify(browser.detector.all.at(-1))}`
    : '';
  return snap.tree + errorSuffix;
}

export function createTools(browser: ToolsBrowser): ToolSet {
  const click = tool({
    description:
      'Click an element by its ref (e.g. "e5"). Use refs from the accessibility snapshot.',
    inputSchema: z.object({
      ref: z.string().describe('The element ref from the snapshot, e.g. "e5"'),
    }),
    execute: async ({ ref }) => {
      const locator = browser.getLocator(ref);
      await locator.click();
      return afterAction(browser);
    },
  });

  const type = tool({
    description:
      'Type text into the currently focused element, key by key. For filling form fields, prefer "fill".',
    inputSchema: z.object({
      text: z.string().describe('The text to type'),
    }),
    execute: async ({ text }) => {
      await getPage(browser).keyboard.type(text);
      return afterAction(browser);
    },
  });

  const fill = tool({
    description:
      'Clear a form field and fill it with text. Requires a ref to the input element.',
    inputSchema: z.object({
      ref: z.string().describe('The input element ref'),
      value: z.string().describe('The value to fill'),
    }),
    execute: async ({ ref, value }) => {
      const locator = browser.getLocator(ref);
      await locator.fill(value);
      return afterAction(browser);
    },
  });

  const select = tool({
    description: 'Select an option from a <select> element by its value.',
    inputSchema: z.object({
      ref: z.string().describe('The select element ref'),
      value: z.string().describe('The option value to select'),
    }),
    execute: async ({ ref, value }) => {
      const locator = browser.getLocator(ref);
      await locator.selectOption(value);
      return afterAction(browser);
    },
  });

  const check = tool({
    description: 'Toggle a checkbox or radio button.',
    inputSchema: z.object({
      ref: z.string().describe('The checkbox/radio ref'),
      checked: z
        .boolean()
        .describe('Whether to check (true) or uncheck (false)'),
    }),
    execute: async ({ ref, checked }) => {
      const locator = browser.getLocator(ref);
      await locator.setChecked(checked);
      return afterAction(browser);
    },
  });

  const hover = tool({
    description: 'Hover over an element.',
    inputSchema: z.object({
      ref: z.string().describe('The element ref to hover over'),
    }),
    execute: async ({ ref }) => {
      const locator = browser.getLocator(ref);
      await locator.hover();
      return afterAction(browser);
    },
  });

  const scroll = tool({
    description:
      'Scroll the page or a specific element. Use direction "up" or "down".',
    inputSchema: z.object({
      direction: z.enum(['up', 'down']).describe('Scroll direction'),
      amount: z.number().optional().describe('Pixels to scroll (default: 500)'),
      ref: z
        .string()
        .optional()
        .describe('Element ref to scroll within (omit for page scroll)'),
    }),
    execute: async ({ direction, amount = 500, ref }) => {
      const delta = direction === 'down' ? amount : -amount;
      if (ref) {
        const locator = browser.getLocator(ref);
        await locator.evaluate(
          (element, scrollDelta) => element.scrollBy(0, scrollDelta),
          delta,
        );
      } else {
        await getPage(browser).mouse.wheel(0, delta);
      }
      return afterAction(browser);
    },
  });

  const press = tool({
    description:
      'Press a keyboard key (e.g. "Enter", "Tab", "Escape", "ArrowDown").',
    inputSchema: z.object({
      key: z.string().describe('The key to press (Playwright key name)'),
    }),
    execute: async ({ key }) => {
      await getPage(browser).keyboard.press(key);
      return afterAction(browser);
    },
  });

  const navigate = tool({
    description: 'Navigate to a different URL.',
    inputSchema: z.object({
      url: z.string().describe('The URL to navigate to'),
    }),
    execute: async ({ url }) => {
      await getPage(browser).goto(url, { waitUntil: 'domcontentloaded' });
      return afterAction(browser);
    },
  });

  const back = tool({
    description: 'Go back in browser history.',
    inputSchema: z.object({}),
    execute: async () => {
      await getPage(browser).goBack();
      return afterAction(browser);
    },
  });

  const forward = tool({
    description: 'Go forward in browser history.',
    inputSchema: z.object({}),
    execute: async () => {
      await getPage(browser).goForward();
      return afterAction(browser);
    },
  });

  const reload = tool({
    description: 'Reload the current page.',
    inputSchema: z.object({}),
    execute: async () => {
      await getPage(browser).reload();
      return afterAction(browser);
    },
  });

  return {
    click: click,
    type: type,
    fill: fill,
    select: select,
    check: check,
    hover: hover,
    scroll: scroll,
    press: press,
    navigate: navigate,
    back: back,
    forward: forward,
    reload: reload,
  };
}
