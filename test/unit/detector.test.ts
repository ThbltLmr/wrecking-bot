import { beforeEach, describe, expect, it } from 'vitest';
import { FiveXXDetector } from '../../src/detector.js';

function mockResponse(overrides: {
  status: number;
  url?: string;
  method?: string;
  statusText?: string;
  headers?: Record<string, string>;
}): {
  status: () => number;
  url: () => string;
  statusText: () => string;
  headers: () => Record<string, string>;
  request: () => { method: () => string };
} {
  return {
    status: () => overrides.status,
    url: () => overrides.url ?? 'http://localhost/test',
    statusText: () => overrides.statusText ?? '',
    headers: () => overrides.headers ?? {},
    request: () => ({
      method: () => overrides.method ?? 'GET',
    }),
  };
}

type Listener = (...args: unknown[]) => void;

function mockPage(): {
  on: (event: string, fn: Listener) => void;
  emit: (event: string, ...args: unknown[]) => void;
} {
  const listeners: Record<string, Listener[]> = {};
  return {
    on(event: string, fn: Listener) {
      const list = listeners[event] ?? [];
      listeners[event] = list;
      list.push(fn);
    },
    emit(event: string, ...args: unknown[]) {
      for (const fn of listeners[event] ?? []) fn(...args);
    },
  };
}

describe('FiveXXDetector', () => {
  let detector: FiveXXDetector;
  let page: ReturnType<typeof mockPage>;

  beforeEach(() => {
    detector = new FiveXXDetector();
    page = mockPage();
    detector.attach(page);
  });

  it('starts with found=false and empty errors', () => {
    expect(detector.found).toBe(false);
    expect(detector.all).toEqual([]);
  });

  it('ignores 2xx responses', () => {
    page.emit('response', mockResponse({ status: 200 }));
    page.emit('response', mockResponse({ status: 201 }));
    expect(detector.found).toBe(false);
    expect(detector.all).toHaveLength(0);
  });

  it('ignores 3xx responses', () => {
    page.emit('response', mockResponse({ status: 301 }));
    page.emit('response', mockResponse({ status: 304 }));
    expect(detector.found).toBe(false);
  });

  it('ignores 4xx responses', () => {
    page.emit('response', mockResponse({ status: 400 }));
    page.emit('response', mockResponse({ status: 404 }));
    page.emit('response', mockResponse({ status: 429 }));
    expect(detector.found).toBe(false);
  });

  it('detects 500 Internal Server Error', () => {
    page.emit(
      'response',
      mockResponse({ status: 500, statusText: 'Internal Server Error' }),
    );
    expect(detector.found).toBe(true);
    expect(detector.all).toHaveLength(1);
    expect(detector.all[0].status).toBe(500);
    expect(detector.all[0].statusText).toBe('Internal Server Error');
  });

  it('detects 502 and 503', () => {
    page.emit('response', mockResponse({ status: 502 }));
    page.emit('response', mockResponse({ status: 503 }));
    expect(detector.all).toHaveLength(2);
    expect(detector.all[0].status).toBe(502);
    expect(detector.all[1].status).toBe(503);
  });

  it('tracks step numbers correctly', () => {
    detector.setStep(1);
    page.emit('response', mockResponse({ status: 500 }));
    detector.setStep(3);
    page.emit('response', mockResponse({ status: 502 }));

    expect(detector.all[0].stepNumber).toBe(1);
    expect(detector.all[1].stepNumber).toBe(3);
  });

  it('filters errors by step with errorsForStep', () => {
    detector.setStep(1);
    page.emit('response', mockResponse({ status: 500 }));
    page.emit('response', mockResponse({ status: 502 }));
    detector.setStep(2);
    page.emit('response', mockResponse({ status: 503 }));

    expect(detector.errorsForStep(1)).toHaveLength(2);
    expect(detector.errorsForStep(2)).toHaveLength(1);
    expect(detector.errorsForStep(3)).toHaveLength(0);
  });

  it('stores url, method, status, and headers', () => {
    page.emit(
      'response',
      mockResponse({
        status: 500,
        url: 'http://example.com/api/crash',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      }),
    );

    const err = detector.all[0];
    expect(err.url).toBe('http://example.com/api/crash');
    expect(err.method).toBe('POST');
    expect(err.status).toBe(500);
    expect(err.headers).toEqual({ 'content-type': 'application/json' });
    expect(err.timestamp).toBeTruthy();
  });
});
