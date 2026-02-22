import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTools,
  type ToolsBrowser,
  type ToolsLocator,
} from '../../src/tools.js';
import type { ServerError } from '../../src/types.js';

function createMockBrowser(): {
  browser: ToolsBrowser;
  calls: { method: string; args: unknown[] }[];
  mockLocator: ToolsLocator;
  page: ToolsBrowser['page'];
  detector: { found: boolean; all: ServerError[] };
  snapshotResult: {
    tree: string;
    refs: Record<string, { selector: string; role: string; name: string }>;
  };
} {
  const calls: { method: string; args: unknown[] }[] = [];

  const mockLocator: ToolsLocator = {
    click: vi.fn(async () => {
      calls.push({ method: 'click', args: [] });
    }),
    fill: vi.fn(async (value: string) => {
      calls.push({ method: 'fill', args: [value] });
    }),
    selectOption: vi.fn(async (value: string) => {
      calls.push({ method: 'selectOption', args: [value] });
      return [value];
    }),
    setChecked: vi.fn(async (checked: boolean) => {
      calls.push({ method: 'setChecked', args: [checked] });
    }),
    hover: vi.fn(async () => {
      calls.push({ method: 'hover', args: [] });
    }),
    evaluate: vi.fn(
      async (_fn: (element: Element, arg: number) => void, delta: number) => {
        calls.push({ method: 'evaluate', args: [delta] });
      },
    ),
  };

  const page: ToolsBrowser['page'] = {
    keyboard: {
      type: vi.fn(async (text: string) => {
        calls.push({ method: 'keyboard.type', args: [text] });
      }),
      press: vi.fn(async (key: string) => {
        calls.push({ method: 'keyboard.press', args: [key] });
      }),
    },
    mouse: {
      wheel: vi.fn(async (deltaX: number, deltaY: number) => {
        calls.push({ method: 'mouse.wheel', args: [deltaX, deltaY] });
      }),
    },
    goto: vi.fn(async (url: string) => {
      calls.push({ method: 'goto', args: [url] });
    }),
    goBack: vi.fn(async () => {
      calls.push({ method: 'goBack', args: [] });
    }),
    goForward: vi.fn(async () => {
      calls.push({ method: 'goForward', args: [] });
    }),
    reload: vi.fn(async () => {
      calls.push({ method: 'reload', args: [] });
    }),
    waitForLoadState: vi.fn(async () => {}),
  };

  const detector: { found: boolean; all: ServerError[] } = {
    found: false,
    all: [],
  };

  const snapshotResult = {
    tree: '- button "Submit" [ref=e1]\n- textbox "Email" [ref=e2]',
    refs: {
      e1: { selector: '', role: 'button', name: 'Submit' },
      e2: { selector: '', role: 'textbox', name: 'Email' },
    },
  };

  const browser: ToolsBrowser = {
    page,
    detector,
    getLocator: vi.fn((_ref: string) => mockLocator),
    snapshot: vi.fn(async () => snapshotResult),
  };

  return { browser, calls, mockLocator, page, detector, snapshotResult };
}

describe('createTools', () => {
  let mock: ReturnType<typeof createMockBrowser>;
  let tools: ReturnType<typeof createTools>;

  beforeEach(() => {
    mock = createMockBrowser();
    tools = createTools(mock.browser);
  });

  it('click resolves ref and calls locator.click()', async () => {
    const result = await tools.click.execute!(
      { ref: 'e1' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.browser.getLocator).toHaveBeenCalledWith('e1');
    expect(mock.mockLocator.click).toHaveBeenCalled();
    expect(result).toContain('Submit');
  });

  it('type calls page.keyboard.type()', async () => {
    const result = await tools.type.execute!(
      { text: 'hello' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.keyboard.type).toHaveBeenCalledWith('hello');
    expect(result).toContain('Submit');
  });

  it('fill resolves ref and calls locator.fill()', async () => {
    await tools.fill.execute!(
      { ref: 'e2', value: 'test@test.com' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.browser.getLocator).toHaveBeenCalledWith('e2');
    expect(mock.mockLocator.fill).toHaveBeenCalledWith('test@test.com');
  });

  it('select resolves ref and calls locator.selectOption()', async () => {
    await tools.select.execute!(
      { ref: 'e1', value: 'option1' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.mockLocator.selectOption).toHaveBeenCalledWith('option1');
  });

  it('check resolves ref and calls locator.setChecked()', async () => {
    await tools.check.execute!(
      { ref: 'e1', checked: true },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.mockLocator.setChecked).toHaveBeenCalledWith(true);

    await tools.check.execute!(
      { ref: 'e1', checked: false },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.mockLocator.setChecked).toHaveBeenCalledWith(false);
  });

  it('hover resolves ref and calls locator.hover()', async () => {
    await tools.hover.execute!(
      { ref: 'e1' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.mockLocator.hover).toHaveBeenCalled();
  });

  it('scroll down calls page.mouse.wheel with positive delta', async () => {
    await tools.scroll.execute!(
      { direction: 'down' as const },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.mouse.wheel).toHaveBeenCalledWith(0, 500);
  });

  it('scroll up calls page.mouse.wheel with negative delta', async () => {
    await tools.scroll.execute!(
      { direction: 'up' as const, amount: 300 },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.mouse.wheel).toHaveBeenCalledWith(0, -300);
  });

  it('scroll with ref calls locator.evaluate for element scroll', async () => {
    await tools.scroll.execute!(
      { direction: 'down' as const, ref: 'e1' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.browser.getLocator).toHaveBeenCalledWith('e1');
    expect(mock.mockLocator.evaluate).toHaveBeenCalled();
  });

  it('press calls page.keyboard.press()', async () => {
    await tools.press.execute!(
      { key: 'Enter' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.keyboard.press).toHaveBeenCalledWith('Enter');
  });

  it('navigate calls page.goto()', async () => {
    await tools.navigate.execute!(
      { url: 'http://example.com' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.goto).toHaveBeenCalledWith('http://example.com', {
      waitUntil: 'domcontentloaded',
    });
  });

  it('back calls page.goBack()', async () => {
    await tools.back.execute!(
      {},
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.goBack).toHaveBeenCalled();
  });

  it('forward calls page.goForward()', async () => {
    await tools.forward.execute!(
      {},
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.goForward).toHaveBeenCalled();
  });

  it('reload calls page.reload()', async () => {
    await tools.reload.execute!(
      {},
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(mock.page.reload).toHaveBeenCalled();
  });

  it('all tools return snapshot tree via afterAction', async () => {
    const result = await tools.click.execute!(
      { ref: 'e1' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(result).toBe(mock.snapshotResult.tree);
    expect(mock.browser.snapshot).toHaveBeenCalled();
  });

  it('tool result includes 5xx flag when detector.found is true', async () => {
    mock.detector.found = true;
    mock.detector.all = [
      {
        url: 'http://localhost/api',
        status: 500,
        method: 'GET',
        statusText: 'ISE',
        timestamp: '',
        stepNumber: 1,
        headers: {},
      },
    ];

    const result = await tools.click.execute!(
      { ref: 'e1' },
      {
        toolCallId: '',
        messages: [],
        abortSignal: new AbortController().signal,
      },
    );
    expect(result).toContain('[5XX ERROR DETECTED]');
    expect(result).toContain('500');
  });
});
