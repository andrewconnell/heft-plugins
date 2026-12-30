import { unpublished } from './stub';

interface ErrorOptions {
  message?: string;
  innerError?: unknown;
}

/** SPFx throws it, and tests for it with `instanceof`. */
class CustomError extends Error {
  public readonly innerError: unknown;

  public constructor(options: ErrorOptions | string = {}) {
    const { message, innerError } = typeof options === 'string' ? { message: options, innerError: undefined } : options;
    super(message);
    this.name = 'CustomError';
    this.innerError = innerError;
  }
}

const known: Record<string, unknown> = {
  CustomError,
  getErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  // details for telemetry
  getQosEndSchemaFromError: () => undefined,
  markPrivacyData: (text: string) => text,
  // no experiment is on
  getVariantAndLogExposure: () => undefined,
  _getVariantWithoutLogging: () => undefined,
};

const rest = unpublished();

export = new Proxy(rest, {
  get: (target, key, receiver): unknown =>
    typeof key === 'string' && Object.hasOwn(known, key) ? known[key] : Reflect.get(target, key, receiver),
});
