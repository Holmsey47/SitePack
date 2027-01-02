/** Startup and list loads must not hang when the phone says it is online. */
export const STARTUP_FETCH_MS = 4000;

export class RequestTimeoutError extends Error {
  constructor() {
    super('Request timed out');
    this.name = 'RequestTimeoutError';
  }
}

export function withTimeout<T>(work: Promise<T>, ms = STARTUP_FETCH_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new RequestTimeoutError()), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function isNetworkOrTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error ? String(error.name) : '';
  const message = 'message' in error ? String(error.message).toLowerCase() : '';
  return (
    name === 'RequestTimeoutError' ||
    name === 'AuthRetryableFetchError' ||
    name === 'TypeError' ||
    message.includes('timed out') ||
    message.includes('failed to fetch') ||
    message.includes('network request failed')
  );
}
