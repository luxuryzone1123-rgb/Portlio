/**
 * api/_lib/admin-app.js — Portlio
 * -----------------------------------------------------------------------
 * Shared Firebase Admin SDK bootstrap for the serverless functions that
 * need privileged (rules-bypassing) Firestore access — api/track-stat.js
 * and api/recover-stats.js both need the exact same init logic, so this
 * is the one implementation instead of a second copy.
 *
 * Requires FIREBASE_SERVICE_ACCOUNT_KEY (full JSON of a Firebase service
 * account key) to be set as an environment variable. Returns null (never
 * throws) when the SDK isn't installed or the env var isn't configured,
 * so callers can fail closed exactly as before.
 *
 * Lives in an underscore-prefixed folder (api/_lib) on purpose: Vercel's
 * file-based routing skips folders whose name starts with "_", so this
 * file is never turned into a public /api/... endpoint of its own — it's
 * only ever reachable via require() from the real serverless functions.
 */

var admin;
try {
  admin = require('firebase-admin');
} catch (e) {
  admin = null;
}

function getAdminApp() {
  if (!admin) return null;
  if (admin.apps && admin.apps.length) return admin.apps[0];

  var raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) return null;

  var serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
  } catch (e) {
    console.error('[Portlio] FIREBASE_SERVICE_ACCOUNT_KEY is not valid JSON:', e.message);
    return null;
  }

  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

module.exports = {
  admin: admin,
  getAdminApp: getAdminApp
};
