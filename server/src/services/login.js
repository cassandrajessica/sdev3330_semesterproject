import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { metrics } from '../utils/telemetry.js';

// Writes one JSON log line for a login outcome. Passwords, tokens and email
// addresses are never logged; a user is identified by their id only.
function logLogin(level, event, fields) {
  const line = JSON.stringify({ level, event, ...fields });
  if (level === 'error') console.error(line);
  else console.log(line);
}

// Records the outcome, updates the counters and timer, and returns the HTTP response.
function finish(start, outcome, status, body, fields = {}) {
  const durationMs = Date.now() - start;
  metrics.lastLoginDurationMs = durationMs;

  if (outcome === 'succeeded') {
    metrics.loginSuccesses++;
    logLogin('info', 'login_succeeded', { ...fields, duration_ms: durationMs });
  } else if (outcome === 'error') {
    metrics.loginErrors++;
    logLogin('error', 'login_error', {
      ...fields,
      duration_ms: durationMs,
      total_attempts: metrics.loginAttempts,
      total_errors: metrics.loginErrors,
    });
  } else {
    metrics.loginFailures++;
    logLogin('warn', 'login_failed', {
      ...fields,
      duration_ms: durationMs,
      total_attempts: metrics.loginAttempts,
      total_failures: metrics.loginFailures,
    });
  }

  return { status, body };
}

/**
 * Checks an email and password and returns the response for POST /api/auth/login.
 * The database is passed in so tests can use a fake one.
 *
 * @returns {Promise<{ status: number, body: Object }>}
 */
export async function loginWithPassword(db, { email, password } = {}) {
  const start = Date.now();          // timer for this login
  metrics.loginAttempts++;           // counter: every login attempt

  if (!email || !password) {
    return finish(start, 'failed', 400, { error: 'Email and password are required' }, { reason: 'missing_fields' });
  }

  try {
    const result = await db.query(
      'SELECT id, email, password_hash FROM users WHERE email = $1',
      [email.trim().toLowerCase()]
    );

    if (result.rows.length === 0) {
      return finish(start, 'failed', 401, { error: 'Invalid email or password' }, { reason: 'unknown_email' });
    }

    const user = result.rows[0];

    if (!user.password_hash) {
      return finish(start, 'failed', 401, { error: 'This account uses Google sign-in' }, { reason: 'google_account', user_id: user.id });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return finish(start, 'failed', 401, { error: 'Invalid email or password' }, { reason: 'wrong_password', user_id: user.id });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    return finish(start, 'succeeded', 200, {
      message: 'Login successful',
      token,
      user: { id: user.id, email: user.email },
    }, { user_id: user.id });
  } catch (err) {
    return finish(start, 'error', 500, { error: 'Something went wrong during login' }, { error: err.message });
  }
}
