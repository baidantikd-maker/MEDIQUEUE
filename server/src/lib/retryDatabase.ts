const transientDatabaseErrorCodes = new Set(['P1001', 'P1017']);
const maxAttempts = 3;

function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const candidate = error as { code?: unknown; errorCode?: unknown; cause?: unknown };
  if (typeof candidate.code === 'string') return candidate.code;
  if (typeof candidate.errorCode === 'string') return candidate.errorCode;

  if (typeof candidate.cause === 'object' && candidate.cause !== null) {
    const cause = candidate.cause as { code?: unknown; errorCode?: unknown };
    if (typeof cause.code === 'string') return cause.code;
    if (typeof cause.errorCode === 'string') return cause.errorCode;
  }
  return undefined;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function withDatabaseRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const code = getErrorCode(error);
      if (!code || !transientDatabaseErrorCodes.has(code) || attempt === maxAttempts) {
        throw error;
      }

      console.warn(`[MediQueue] Database error ${code}; retrying (${attempt}/${maxAttempts - 1})`);
      await wait(250 * attempt);
    }
  }

  throw new Error('Database operation retry loop ended unexpectedly');
}
