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

// The metric names and log event prefix for each way of logging in.
const PASSWORD = {
  event: 'login',
  successes: 'loginSuccesses',
  failures: 'loginFailures',
  errors: 'loginErrors',
  attempts: 'loginAttempts',
  duration: 'lastLoginDurationMs',
};

const GOOGLE = {
  event: 'google_login',
  successes: 'googleLoginSuccesses',
  failures: 'googleLoginFailures',
  errors: 'googleLoginErrors',
  attempts: 'googleLoginAttempts',
  duration: 'lastGoogleLoginDurationMs',
};

// Records the outcome, updates the counters and timer, and returns the HTTP response.
function finish(kind, start, outcome, status, body, fields = {}) {
  const durationMs = Date.now() - start;
  metrics[kind.duration] = durationMs;

  if (outcome === 'succeeded') {
    metrics[kind.successes]++;
    logLogin('info', `${kind.event}_succeeded`, { ...fields, duration_ms: durationMs });
  } else if (outcome === 'error') {
    metrics[kind.errors]++;
    logLogin('error', `${kind.event}_error`, {
      ...fields,
      duration_ms: durationMs,
      total_attempts: metrics[kind.attempts],
      total_errors: metrics[kind.errors],
    });
  } else {
    metrics[kind.failures]++;
    logLogin('warn', `${kind.event}_failed`, {
      ...fields,
      duration_ms: durationMs,
      total_attempts: metrics[kind.attempts],
      total_failures: metrics[kind.failures],
    });
  }

  return { status, body };
}

function signToken(user) {
  return jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });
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
    return finish(PASSWORD, start, 'failed', 400, { error: 'Email and password are required' }, { reason: 'missing_fields' });
  }

  try {
    const result = await db.query(
      'SELECT id, email, password_hash FROM users WHERE email = $1',
      [email.trim().toLowerCase()]
    );

    if (result.rows.length === 0) {
      return finish(PASSWORD, start, 'failed', 401, { error: 'Invalid email or password' }, { reason: 'unknown_email' });
    }

    const user = result.rows[0];

    if (!user.password_hash) {
      return finish(PASSWORD, start, 'failed', 401, { error: 'This account uses Google sign-in' }, { reason: 'google_account', user_id: user.id });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return finish(PASSWORD, start, 'failed', 401, { error: 'Invalid email or password' }, { reason: 'wrong_password', user_id: user.id });
    }

    return finish(PASSWORD, start, 'succeeded', 200, {
      message: 'Login successful',
      token: signToken(user),
      user: { id: user.id, email: user.email },
    }, { user_id: user.id });
  } catch (err) {
    return finish(PASSWORD, start, 'error', 500, { error: 'Something went wrong during login' }, { error: err.message });
  }
}

/**
 * Verifies a Google credential, finds or creates the user, and returns the
 * response for POST /api/auth/google.
 *
 * @param {Object} db - Database (a fake one in tests)
 * @param {string} credential - The ID token from Google's sign-in button
 * @param {(credential: string) => Promise<Object>} verify - Returns Google's payload or throws
 * @returns {Promise<{ status: number, body: Object }>}
 */
export async function loginWithGoogle(db, credential, verify) {
  const start = Date.now();          // timer for this Google sign-in
  metrics.googleLoginAttempts++;     // counter: every Google sign-in attempt

  if (!credential) {
    return finish(GOOGLE, start, 'failed', 400, { error: 'Google credential is required' }, { reason: 'missing_credential' });
  }

  // A credential Google rejects (expired, tampered, wrong client) is a failure.
  let payload;
  try {
    payload = await verify(credential);
  } catch (err) {
    return finish(GOOGLE, start, 'failed', 401, { error: 'Invalid Google credential' }, { reason: 'invalid_credential', error: err.message });
  }

  // A database problem after Google said yes is a server error.
  // The response stays the same as before so the client behaves the same way.
  try {
    const { email, sub: googleId, picture: avatarUrl } = payload;

    const existing = await db.query('SELECT id, email FROM users WHERE email = $1', [email.toLowerCase()]);

    let user;
    const newUser = existing.rows.length === 0;

    if (!newUser) {
      const updated = await db.query(
        `UPDATE users
         SET google_id = $1, avatar_url = $2, auth_provider = 'google'
         WHERE email = $3
         RETURNING id, email`,
        [googleId, avatarUrl, email.toLowerCase()]
      );
      user = updated.rows[0];
    } else {
      const created = await db.query(
        `INSERT INTO users (email, google_id, avatar_url, auth_provider)
         VALUES ($1, $2, $3, 'google')
         RETURNING id, email`,
        [email.toLowerCase(), googleId, avatarUrl]
      );
      user = created.rows[0];
    }

    return finish(GOOGLE, start, 'succeeded', 200, {
      message: 'Google sign-in successful',
      token: signToken(user),
      user: { id: user.id, email: user.email, avatarUrl },
    }, { user_id: user.id, new_user: newUser });
  } catch (err) {
    return finish(GOOGLE, start, 'error', 401, { error: 'Invalid Google credential' }, { error: err.message });
  }
}
