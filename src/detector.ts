import type { ServerError } from './types.js';

interface DetectorResponse {
  status(): number;
  url(): string;
  statusText(): string;
  headers(): Record<string, string>;
  request(): { method(): string };
}

interface ResponseEmitter {
  on(event: 'response', handler: (response: DetectorResponse) => void): void;
}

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
    return this.errors.filter((error) => error.stepNumber === stepNumber);
  }

  setStep(stepNumber: number): void {
    this.currentStep = stepNumber;
  }

  attach(emitter: ResponseEmitter): void {
    emitter.on('response', (response: DetectorResponse) =>
      this.handleResponse(response),
    );
  }

  private handleResponse(response: DetectorResponse): void {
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
