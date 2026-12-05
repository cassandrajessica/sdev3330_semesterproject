import { describe, test, expect, jest, beforeAll, beforeEach, afterEach } from '@jest/globals';
import { loginWithGoogle } from './login.js';
import { metrics, resetMetrics } from '../utils/telemetry.js';

// A fake database. `existing` is the user the email lookup finds (or none),
// and `error` makes every query throw, like a database that is down.
function fakeDb({ existing = null, error = null } = {}) {
  return {
    query: async (sql) => {
      if (error) throw error;
      if (sql.startsWith('SELECT')) return { rows: existing ? [existing] : [] };
      return { rows: [{ id: existing ? existing.id : 42, email: 'cj@example.com' }] };
    },
  };
}

const payload = { email: 'CJ@example.com', sub: 'google-123', picture: 'https://example.com/me.png' };
const goodVerify = async () => payload;
const badVerify = async () => {
  throw new Error('Token used too late');
};

function loggedLines(...spies) {
  return spies.flatMap((spy) => spy.mock.calls.map((call) => JSON.parse(call[0])));
}

let logSpy;
let errorSpy;

beforeAll(() => {
  process.env.JWT_SECRET = 'test-secret';
});

beforeEach(() => {
  resetMetrics();
  logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  logSpy.mockRestore();
  errorSpy.mockRestore();
});

describe('loginWithGoogle telemetry', () => {
  test('a returning user counts a success and logs new_user false', async () => {
    const result = await loginWithGoogle(fakeDb({ existing: { id: 7, email: 'cj@example.com' } }), 'cred', goodVerify);

    expect(result.status).toBe(200);
    expect(result.body.token).toBeTruthy();
    expect(metrics).toMatchObject({ googleLoginAttempts: 1, googleLoginSuccesses: 1, googleLoginFailures: 0, googleLoginErrors: 0 });
    expect(metrics.lastGoogleLoginDurationMs).toBeGreaterThanOrEqual(0);
    expect(loggedLines(logSpy)[0]).toMatchObject({ level: 'info', event: 'google_login_succeeded', user_id: 7, new_user: false });
  });

  test('a first-time user counts a success and logs new_user true', async () => {
    const result = await loginWithGoogle(fakeDb(), 'cred', goodVerify);

    expect(result.status).toBe(200);
    expect(loggedLines(logSpy)[0]).toMatchObject({ event: 'google_login_succeeded', user_id: 42, new_user: true });
  });

  test('a missing credential counts as a failure', async () => {
    const result = await loginWithGoogle(fakeDb(), undefined, goodVerify);

    expect(result.status).toBe(400);
    expect(metrics).toMatchObject({ googleLoginAttempts: 1, googleLoginFailures: 1 });
    expect(loggedLines(logSpy)[0]).toMatchObject({ level: 'warn', event: 'google_login_failed', reason: 'missing_credential' });
  });

  test('a credential Google rejects counts as a failure', async () => {
    const result = await loginWithGoogle(fakeDb(), 'expired', badVerify);

    expect(result.status).toBe(401);
    expect(metrics).toMatchObject({ googleLoginFailures: 1, googleLoginErrors: 0 });
    expect(loggedLines(logSpy)[0]).toMatchObject({ event: 'google_login_failed', reason: 'invalid_credential', error: 'Token used too late' });
  });

  test('a database error counts as an error, not a failure', async () => {
    const result = await loginWithGoogle(fakeDb({ error: new Error('connection refused') }), 'cred', goodVerify);

    expect(result.status).toBe(401); // same response the client got before
    expect(metrics).toMatchObject({ googleLoginFailures: 0, googleLoginErrors: 1 });
    expect(loggedLines(errorSpy)[0]).toMatchObject({ level: 'error', event: 'google_login_error', error: 'connection refused' });
  });

  test('logs never include the credential, token or email address', async () => {
    const result = await loginWithGoogle(fakeDb(), 'secret-credential', goodVerify);

    const output = [...logSpy.mock.calls, ...errorSpy.mock.calls].map((c) => c[0]).join('\n');
    expect(output).not.toContain('secret-credential');
    expect(output).not.toContain(result.body.token);
    expect(output.toLowerCase()).not.toContain('cj@example.com');
  });

  test('Google counters stay separate from password login counters', async () => {
    await loginWithGoogle(fakeDb(), 'cred', goodVerify);

    expect(metrics).toMatchObject({ googleLoginAttempts: 1, loginAttempts: 0, loginSuccesses: 0 });
  });
});
