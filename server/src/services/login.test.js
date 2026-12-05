import { describe, test, expect, jest, beforeAll, beforeEach, afterEach } from '@jest/globals';
import bcrypt from 'bcrypt';
import { loginWithPassword } from './login.js';
import { metrics, resetMetrics } from '../utils/telemetry.js';

// A fake database that answers the users lookup with the given rows, or throws.
function fakeDb(rows = [], error = null) {
  return {
    query: async () => {
      if (error) throw error;
      return { rows };
    },
  };
}

// The JSON log lines written during a test, parsed back into objects.
function loggedLines(...spies) {
  return spies.flatMap((spy) => spy.mock.calls.map((call) => JSON.parse(call[0])));
}

let passwordHash;
let logSpy;
let errorSpy;

beforeAll(async () => {
  process.env.JWT_SECRET = 'test-secret';
  passwordHash = await bcrypt.hash('Correct!Pass1', 4); // low cost keeps the test fast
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

const user = () => ({ id: 7, email: 'cj@example.com', password_hash: passwordHash });

describe('loginWithPassword telemetry', () => {
  test('a successful login counts a success and logs the user id', async () => {
    const result = await loginWithPassword(fakeDb([user()]), { email: 'cj@example.com', password: 'Correct!Pass1' });

    expect(result.status).toBe(200);
    expect(result.body.token).toBeTruthy();
    expect(metrics).toMatchObject({ loginAttempts: 1, loginSuccesses: 1, loginFailures: 0, loginErrors: 0 });
    expect(metrics.lastLoginDurationMs).toBeGreaterThanOrEqual(0);

    const [line] = loggedLines(logSpy);
    expect(line).toMatchObject({ level: 'info', event: 'login_succeeded', user_id: 7 });
    expect(line.duration_ms).toBeGreaterThanOrEqual(0);
  });

  test('missing fields count as a failure', async () => {
    const result = await loginWithPassword(fakeDb(), { email: 'cj@example.com' });

    expect(result.status).toBe(400);
    expect(metrics).toMatchObject({ loginAttempts: 1, loginFailures: 1 });
    expect(loggedLines(logSpy)[0]).toMatchObject({ level: 'warn', event: 'login_failed', reason: 'missing_fields' });
  });

  test('an unknown email counts as a failure', async () => {
    const result = await loginWithPassword(fakeDb([]), { email: 'nobody@example.com', password: 'Whatever!1' });

    expect(result.status).toBe(401);
    expect(metrics.loginFailures).toBe(1);
    expect(loggedLines(logSpy)[0]).toMatchObject({ event: 'login_failed', reason: 'unknown_email' });
  });

  test('a wrong password counts as a failure', async () => {
    const result = await loginWithPassword(fakeDb([user()]), { email: 'cj@example.com', password: 'Wrong!Pass1' });

    expect(result.status).toBe(401);
    expect(metrics.loginFailures).toBe(1);
    expect(loggedLines(logSpy)[0]).toMatchObject({ event: 'login_failed', reason: 'wrong_password', user_id: 7 });
  });

  test('a Google-only account counts as a failure', async () => {
    const result = await loginWithPassword(fakeDb([{ id: 9, email: 'g@example.com', password_hash: null }]), {
      email: 'g@example.com',
      password: 'Whatever!1',
    });

    expect(result.status).toBe(401);
    expect(loggedLines(logSpy)[0]).toMatchObject({ event: 'login_failed', reason: 'google_account' });
  });

  test('a database error counts as an error, not a failure, and logs the message', async () => {
    const db = fakeDb([], new Error('connection refused'));
    const result = await loginWithPassword(db, { email: 'cj@example.com', password: 'Correct!Pass1' });

    expect(result.status).toBe(500);
    expect(metrics).toMatchObject({ loginAttempts: 1, loginFailures: 0, loginErrors: 1 });
    expect(loggedLines(errorSpy)[0]).toMatchObject({ level: 'error', event: 'login_error', error: 'connection refused', total_errors: 1 });
  });

  test('logs never include the password, token or email address', async () => {
    await loginWithPassword(fakeDb([user()]), { email: 'cj@example.com', password: 'Correct!Pass1' });
    await loginWithPassword(fakeDb([user()]), { email: 'cj@example.com', password: 'Wrong!Pass1' });

    const output = [...logSpy.mock.calls, ...errorSpy.mock.calls].map((c) => c[0]).join('\n');
    expect(output).not.toContain('Correct!Pass1');
    expect(output).not.toContain('Wrong!Pass1');
    expect(output).not.toContain('cj@example.com');
    expect(output).not.toMatch(/token/i);
  });

  test('counters add up across several attempts', async () => {
    await loginWithPassword(fakeDb([user()]), { email: 'cj@example.com', password: 'Correct!Pass1' });
    await loginWithPassword(fakeDb([user()]), { email: 'cj@example.com', password: 'Wrong!Pass1' });
    await loginWithPassword(fakeDb([], new Error('timeout')), { email: 'cj@example.com', password: 'Correct!Pass1' });

    expect(metrics).toMatchObject({ loginAttempts: 3, loginSuccesses: 1, loginFailures: 1, loginErrors: 1 });
  });
});
