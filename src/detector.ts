import type { Page, Response } from 'playwright-core';
import type { ServerError } from './types.js';

export class FiveXXDetector {
  private errors: ServerError[] = [];
  private currentStep = 0;
  private _found = false;

  get found(): boolean {
    return this._found;
  }

  get all(): ServerError[] {
    return this.errors;
  }

  errorsForStep(stepNumber: number): ServerError[] {
    return this.errors.filter((e) => e.stepNumber === stepNumber);
  }

  setStep(stepNumber: number): void {
    this.currentStep = stepNumber;
  }

  attach(page: Page): void {
    page.on('response', (response: Response) => this.handleResponse(response));
  }

  private handleResponse(response: Response): void {
    const status = response.status();
    if (status < 500) return;

    this._found = true;
    this.errors.push({
      url: response.url(),
      method: response.request().method(),
      status,
      statusText: response.statusText(),
      timestamp: new Date().toISOString(),
      stepNumber: this.currentStep,
      headers: response.headers(),
    });
  }
}
