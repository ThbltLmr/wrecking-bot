import { google } from '@ai-sdk/google';
import { generateText, stepCountIs } from 'ai';
import type { BrowserController } from './browser.js';
import { buildSystemPrompt } from './prompt.js';
import { createTools } from './tools.js';
import type { AgentResult, RunConfig, StepRecord } from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function runAgent(
  browser: BrowserController,
  config: RunConfig,
): Promise<AgentResult> {
  const tools = createTools(browser);
  const stepRecords: StepRecord[] = [];
  let stepCounter = 0;

  const initialSnapshot = await browser.snapshot();

  const navigationErrors = browser.detector.errorsForStep(0);
  if (navigationErrors.length > 0) {
    stepRecords.push({
      stepNumber: 0,
      timestamp: new Date().toISOString(),
      toolName: 'navigate',
      toolInput: { url: config.url },
      screenshotPath: null,
      serverErrors: navigationErrors,
    });
  }

  try {
    const result = await generateText({
      model: google(config.model),
      system: buildSystemPrompt(config.auth),
      prompt: `You are already on ${config.url}. Explore the application and try to trigger a 5xx server error.\n\nCurrent page snapshot:\n${initialSnapshot.tree}`,
      tools,
      stopWhen: stepCountIs(config.maxSteps),
      onStepFinish: async (step) => {
        stepCounter++;
        browser.detector.setStep(stepCounter);

        const screenshotFilename = `step-${String(stepCounter).padStart(3, '0')}.png`;
        const screenshotPath = await browser.screenshot(screenshotFilename);

        const toolCall = step.toolCalls?.[0] ?? null;

        const record: StepRecord = {
          stepNumber: stepCounter,
          timestamp: new Date().toISOString(),
          toolName: toolCall?.toolName ?? null,
          toolInput:
            toolCall?.input !== undefined && isRecord(toolCall.input)
              ? toolCall.input
              : null,
          screenshotPath,
          serverErrors: browser.detector.errorsForStep(stepCounter),
        };

        stepRecords.push(record);

        console.log(
          `Step ${stepCounter}: ${record.toolName ?? 'text'}${
            browser.detector.found ? ' [5XX DETECTED]' : ''
          }`,
        );
      },
    });

    return {
      steps: stepRecords,
      serverErrors: browser.detector.all,
      usage: {
        inputTokens: result.usage?.inputTokens ?? 0,
        outputTokens: result.usage?.outputTokens ?? 0,
        totalTokens: result.usage?.totalTokens ?? 0,
      },
      agentSummary: result.text,
      result: browser.detector.found ? 'found_5xx' : 'no_5xx',
    };
  } catch (agentError) {
    return {
      steps: stepRecords,
      serverErrors: browser.detector.all,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      agentSummary:
        agentError instanceof Error ? agentError.message : String(agentError),
      result: 'error',
    };
  }
}
