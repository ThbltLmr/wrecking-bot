# Wrecking-Bot: Full Implementation Plan

## Context

We're building an agentic chaos testing CLI tool. An LLM-driven agent navigates a target URL via browser actions (click, type, scroll...), trying to trigger a 5xx server error. The user gets a report with all actions taken, screenshots, and a Playwright trace for replay.

Architecture decisions (from prior research): TypeScript, Playwright-core direct, Vercel AI SDK for the agent loop, Citty for CLI, Zod for validation, snapshot.ts vendored from vercel-labs/agent-browser. Default model: Gemini Flash 3.0 via `@ai-sdk/google`.

---

## 1. Visual Overview

### Folder Structure

```
wrecking-bot/
  package.json
  tsconfig.json
  vitest.config.ts
  src/
    cli.ts                          # Entry point — citty command, orchestrates a run
    agent.ts                        # Wires generateText + tools + stopWhen
    browser.ts                      # Playwright lifecycle, snapshot, screenshot, ref resolution
    detector.ts                     # page.on('response') listener, collects 5xx events
    tools.ts                        # AI SDK tool() definitions — click, type, scroll, etc.
    report.ts                       # Builds and writes report.json
    prompt.ts                       # System prompt string
    snapshot.ts                     # Vendored from vercel-labs/agent-browser (copy as-is)
    types.ts                        # Shared interfaces
  test/
    fixtures/
      test-server.ts                # Express app with 200/404/500 routes
    unit/
      detector.test.ts
      report.test.ts
      tools.test.ts
    integration/
      browser.test.ts               # Real Playwright + test server
    e2e/
      agent.test.ts                 # Mocked generateText + real browser + test server
```

Runtime output (gitignored):
```
.wrecking-bot/runs/<timestamp>/
  report.json
  trace.zip
  screenshots/
    step-001.png
    step-002.png
```

### Main Program Flow

```
  npx wrecking-bot https://example.com
                    │
                    ▼
  ┌──────────────────────────────┐
  │  cli.ts                      │
  │  Parse args, validate URL,   │
  │  create .wrecking-bot/runs/  │
  └──────────────┬───────────────┘
                 │
                 ▼
  ┌──────────────────────────────┐
  │  browser.ts                  │
  │  Launch Chromium             │
  │  Start tracing               │
  │  Attach 5xx detector         │
  │  Navigate to target URL      │
  │  Take initial snapshot       │
  └──────────────┬───────────────┘
                 │
                 ▼
  ┌──────────────────────────────────────────────┐
  │  agent.ts — generateText() loop              │
  │                                              │
  │  ┌────────────────────────────────────────┐  │
  │  │ LLM receives snapshot, picks action    │  │
  │  └───────────────┬────────────────────────┘  │
  │                  ▼                           │
  │  ┌────────────────────────────────────────┐  │
  │  │ tools.ts executes action (Playwright)  │  │
  │  │  1. Resolve ref → Locator              │  │
  │  │  2. Execute action (click/fill/etc)    │  │
  │  │  3. Wait for network settle            │  │
  │  │  4. Take new snapshot                  │  │
  │  │  5. Return snapshot + 5xx flag         │  │
  │  └───────────────┬────────────────────────┘  │
  │                  ▼                           │
  │  ┌────────────────────────────────────────┐  │
  │  │ onStepFinish: screenshot, log step     │  │
  │  └───────────────┬────────────────────────┘  │
  │                  ▼                           │
  │           5xx found? ──YES──┐                │
  │                │            │                │
  │               NO            │                │
  │                │            │                │
  │           max steps? ─YES──┐│                │
  │                │           ││                │
  │               NO           ││                │
  │                │           ▼▼                │
  │          (loop back)    (stop)               │
  └──────────────────────────────────────────────┘
                 │
                 ▼
  ┌──────────────────────────────┐
  │  report.ts                   │
  │  Build report.json from      │
  │  steps, errors, usage        │
  ├──────────────────────────────┤
  │  browser.ts                  │
  │  Stop trace → trace.zip      │
  │  Close browser               │
  └──────────────────────────────┘
                 │
                 ▼
         Print summary, exit
      (exit code 1 if 5xx found)
```

---

## 2. Module Specs

### `src/types.ts`

Shared interfaces. No logic, no tests needed.

```ts
export const AuthConfigSchema = z.object({
  email: z.string().optional(),
  password: z.string().optional(),
  username: z.string().optional(),
}).strict();  // reject unknown keys

export type AuthConfig = z.infer<typeof AuthConfigSchema>;

export interface RunConfig {
  url: string;
  model: string;           // default "gemini-2.5-flash"
  maxSteps: number;         // default 50
  headless: boolean;        // default true
  runDir: string;           // ".wrecking-bot/runs/<timestamp>"
  screenshotsDir: string;
  auth?: AuthConfig;        // optional auth credentials for the agent
}

export interface ServerError {
  url: string;
  method: string;
  status: number;
  statusText: string;
  timestamp: string;
  stepNumber: number;
  headers: Record<string, string>;
}

export interface StepRecord {
  stepNumber: number;
  timestamp: string;
  toolName: string | null;
  toolInput: Record<string, unknown> | null;
  screenshotPath: string | null;
  serverErrors: ServerError[];
}

export interface Report {
  version: "1.0";
  url: string;
  model: string;
  startedAt: string;
  finishedAt: string;
  totalSteps: number;
  result: "5xx_found" | "no_5xx_found" | "error";
  serverErrors: ServerError[];
  steps: StepRecord[];
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  agentSummary: string;
}
```

### `src/snapshot.ts`

Vendored copy from `vercel-labs/agent-browser/src/snapshot.ts`. Copy as-is — only import is `import type { Page, Locator } from 'playwright-core'`.

Exports we use: `resetRefs()`, `getEnhancedSnapshot(page, options?)`, `parseRef(arg)`, `RefMap`, `EnhancedSnapshot`.

### `src/detector.ts`

Class `FiveXXDetector`. Attaches to a Page via `page.on('response', ...)`.

- `attach(page: Page)` — register the listener
- `setStep(n: number)` — tag subsequent errors with a step number
- `get found(): boolean`
- `get all(): ServerError[]`
- `errorsForStep(n: number): ServerError[]`

### `src/browser.ts`

Class `BrowserController`. Manages Playwright lifecycle.

- `constructor(config: RunConfig)`
- `launch()` — chromium.launch, newContext, start tracing, newPage, attach detector
- `navigateTo(url)` — page.goto, return initial snapshot
- `snapshot()` — resetRefs + getEnhancedSnapshot, stores refMap internally
- `getLocator(ref: string): Locator` — resolves ref via parseRef + current refMap → getByRole locator (mirrors agent-browser's approach)
- `screenshot(filename: string): Promise<string>` — page.screenshot, saves to screenshotsDir
- `cleanup()` — stop tracing → trace.zip, close browser

### `src/tools.ts`

Factory function `createTools(browser: BrowserController)` returns a tools object for the AI SDK.

**12 tools**: `click`, `type`, `fill`, `select`, `check`, `hover`, `scroll`, `press`, `navigate`, `back`, `forward`, `reload`.

Each tool:
1. Resolves ref (if applicable) via `browser.getLocator(ref)`
2. Executes the Playwright action
3. Calls shared `afterAction()` helper: wait for network settle → take snapshot → append 5xx flag if detected → return snapshot string

Shared `afterAction(browser)`:
```ts
async function afterAction(browser: BrowserController): Promise<string> {
  await browser.page!.waitForLoadState('networkidle').catch(() => {});
  const snap = await browser.snapshot();
  const errorSuffix = browser.detector.found
    ? `\n\n[5XX ERROR DETECTED] ${JSON.stringify(browser.detector.all.at(-1))}`
    : '';
  return snap.tree + errorSuffix;
}
```

### `src/prompt.ts`

Exports `buildSystemPrompt(auth?: AuthConfig): string`. Tells the agent:
- Its goal (trigger 5xx)
- What it sees (accessibility tree with @refs, 5xx flag)
- Strategies: explore forms, submit edge-case inputs, try invalid URLs, rapid interactions
- Rules: use refs, describe findings, adapt on failure
- If `auth` is provided, appends a section: "You have credentials to log in: email=..., password=..., username=... Use these to authenticate before testing protected areas."

### `src/agent.ts`

Exports `runAgent(browser, config): Promise<AgentResult>`.

```ts
export interface AgentResult {
  steps: StepRecord[];
  serverErrors: ServerError[];
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  agentSummary: string;
  result: "found_5xx" | "no_5xx" | "error";
}
```

Implementation: calls `generateText()` with:
- `model: google(config.model)` (from `@ai-sdk/google`)
- `system: buildSystemPrompt(config.auth)`
- `prompt`: includes the target URL + initial snapshot
- `tools: createTools(browser)`
- `stopWhen: stepCountIs(config.maxSteps)`
- `onStepFinish`: takes screenshot, builds StepRecord, logs to console

The loop stops naturally when: (a) the LLM sees `[5XX ERROR DETECTED]` in a tool result and responds with text instead of another tool call, or (b) maxSteps is reached.

### `src/report.ts`

- `buildReport(config, agentResult, startedAt, finishedAt): Report` — pure function, assembles the Report object
- `writeReport(report, runDir): Promise<string>` — writes `report.json`, returns path

### `src/cli.ts`

Entry point. Uses citty's `defineCommand` + `runMain`.

Args:
- `url` — positional, required
- `--model` — string, default `"gemini-2.5-flash"`
- `--maxSteps` — number, default `50`
- `--headless` / `--no-headless` — boolean, default `true`
- `--auth` — string (JSON), optional. Example: `--auth '{"email":"test@example.com","password":"secret"}'`

`run()` function:
1. Validate URL
1b. If `--auth` provided: parse JSON, validate with `AuthConfigSchema.parse()`, exit with error on invalid keys/format
2. Create run directory `.wrecking-bot/runs/<timestamp>/screenshots/`
3. Launch browser, navigate, run agent
4. Build and write report
5. Cleanup browser
6. Print summary
7. `process.exit(1)` if 5xx found (CI-friendly), `0` otherwise

---

## 3. Testing Strategy

### Test server (`test/fixtures/test-server.ts`)

Express app shared by integration + e2e tests. Routes:
- `GET /` — home page with nav links
- `GET /form` — form with name, email, message fields
- `POST /submit` — returns 500 if name contains "crash", 503 if message > 500 chars, 200 otherwise
- `GET /api/data` — always returns 500 JSON
- `GET /error-page` — returns 500 HTML

Helper: `startTestServer(): Promise<{ url: string; close: () => Promise<void> }>` — starts on random port.

### Unit tests (vitest, no browser, no network)

**`test/unit/detector.test.ts`** — Mock Playwright Page/Response objects:
- Ignores 2xx/3xx/4xx responses
- Detects 500, 502, 503
- Tracks step numbers correctly
- `errorsForStep()` filters properly
- Stores url, method, status, headers

**`test/unit/report.test.ts`** — Pure function tests:
- buildReport produces correct structure for 5xx_found / no_5xx_found
- writeReport creates valid JSON file (temp dir)

**`test/unit/tools.test.ts`** — Mock BrowserController (stub getLocator, snapshot, page, detector):
- Each tool calls the right Playwright method with correct args
- All tools return snapshot tree string via afterAction
- Tool result includes 5xx flag when detector.found is true
- click throws on unknown ref

### Integration tests (real Playwright + test server)

**`test/integration/browser.test.ts`**:
- launch/navigateTo/snapshot/getLocator/screenshot/cleanup all work
- Detector fires on 5xx from test server
- Detector silent on 2xx/4xx

### E2E tests (mocked generateText + real browser + test server)

**`test/e2e/agent.test.ts`** — `vi.mock('ai')` to mock generateText:
- Script a sequence: click error-page link → LLM text response
- Verify: report.result is "5xx_found", screenshots exist, trace.zip exists, step records correct

---

## 4. Config Files

**package.json** — key points:
- `"type": "module"` (ESM)
- `"bin": { "wrecking-bot": "./dist/cli.js" }`
- `"dev": "tsx src/cli.ts"` for development
- Dependencies: `ai`, `@ai-sdk/google`, `citty`, `playwright-core`, `zod`
- DevDependencies: `typescript`, `tsx`, `vitest`, `express`, `@types/express`, `@types/node`

**tsconfig.json**: target ES2022, module Node16, moduleResolution Node16, strict, outDir dist, rootDir src.

**vitest.config.ts**: globals true, testTimeout 30000, include `test/**/*.test.ts`.

---

## 5. Implementation Order

Each phase is independently testable before moving to the next.

```
Phase 1: Foundation (no browser, no AI)
  ├─ types.ts, prompt.ts (no tests needed)
  ├─ detector.ts + test/unit/detector.test.ts
  └─ report.ts + test/unit/report.test.ts

Phase 2: Browser layer
  ├─ snapshot.ts (vendor copy)
  ├─ browser.ts
  ├─ test/fixtures/test-server.ts
  └─ test/integration/browser.test.ts

Phase 3: Tools
  ├─ tools.ts
  └─ test/unit/tools.test.ts

Phase 4: Agent loop
  ├─ agent.ts
  └─ test/e2e/agent.test.ts

Phase 5: CLI
  └─ cli.ts

Phase 6: Config + polish
  └─ package.json, tsconfig.json, vitest.config.ts
```

Note: Phase 6 (config files) should actually be created first so that `npm install` and `tsc` work throughout. Listed last logically but created first practically.

---

## 6. Verification

After full implementation:

1. **Type check**: `npx tsc --noEmit` — no errors
2. **Unit tests**: `npm run test:unit` — detector, report, tools all pass
3. **Integration tests**: `npm run test:integration` — browser controller works against test server
4. **E2E tests**: `npm run test:e2e` — mocked agent run produces correct report
5. **Manual smoke test**: `GOOGLE_GENERATIVE_AI_API_KEY=... npm run dev -- https://httpstat.us/500 --no-headless --maxSteps 5` — should detect 5xx on first navigation, produce report
6. **Auth smoke test**: `npm run dev -- https://example.com --auth '{"email":"test@test.com","password":"pass123"}'` — verify auth is passed to system prompt
7. **Auth validation test**: `npm run dev -- https://example.com --auth '{"token":"abc"}'` — should exit with Zod validation error (unknown key)
