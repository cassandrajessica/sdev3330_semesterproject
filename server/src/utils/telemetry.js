// Simple in-memory metrics for HeyCiti's backend.
// These counters reset whenever the server restarts.
export const metrics = {
  ticketmasterCalls: 0,     // every request actually sent to Ticketmaster
  ticketmasterFailures: 0,  // requests that timed out, errored, or got a non-OK response

  // Email/password login (HW11)
  loginAttempts: 0,         // every POST /api/auth/login
  loginSuccesses: 0,        // correct email and password
  loginFailures: 0,         // user-side problems: missing fields, unknown email, wrong password
  loginErrors: 0,           // server-side problems, like the database being down
  lastLoginDurationMs: null, // timer: how long the most recent login took

  // Google sign-in (HW11)
  googleLoginAttempts: 0,         // every POST /api/auth/google
  googleLoginSuccesses: 0,        // credential verified and user found or created
  googleLoginFailures: 0,         // missing or invalid Google credential
  googleLoginErrors: 0,           // server-side problems, like the database being down
  lastGoogleLoginDurationMs: null, // timer: how long the most recent Google sign-in took
};

// Resets all counters. Only used by tests.
export function resetMetrics() {
  metrics.ticketmasterCalls = 0;
  metrics.ticketmasterFailures = 0;
  metrics.loginAttempts = 0;
  metrics.loginSuccesses = 0;
  metrics.loginFailures = 0;
  metrics.loginErrors = 0;
  metrics.lastLoginDurationMs = null;
  metrics.googleLoginAttempts = 0;
  metrics.googleLoginSuccesses = 0;
  metrics.googleLoginFailures = 0;
  metrics.googleLoginErrors = 0;
  metrics.lastGoogleLoginDurationMs = null;
}
