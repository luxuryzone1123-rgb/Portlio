/**
 * api/recover-stats.js — Portlio
 * -----------------------------------------------------------------------
 * AUDIT FIX — Medium #7: "There is no safe recovery mechanism for
 * analytics counters if they become incorrect."
 *
 * views/messages/shares on a portfolio document are plain counters (see
 * firebase-db.js's incrementStat() / api/track-stat.js) with no separate
 * event log behind them, so there is no way to "recompute" the one true
 * value. What was missing was a *safe way to correct* one of them if it
 * ever ends up wrong — negative, non-numeric, or otherwise implausible
 * after a bug, an abuse spike, or a bad manual Firestore edit — without
 * an operator hand-editing Firestore directly with no validation and no
 * record of what changed.
 *
 * This endpoint is that mechanism. It is intentionally NOT wired into
 * any page: there is no admin screen, no button, and nothing in the app
 * ever calls it automatically. It exists so a maintainer (or, later, a
 * proper internal admin tool) has a validated, audited, ready-to-use
 * place to fix a bad counter.
 *
 * NOT ACTIVE BY DEFAULT. Calling this endpoint does nothing until BOTH:
 *   1. FIREBASE_SERVICE_ACCOUNT_KEY is set (the same variable
 *      api/track-stat.js and api/sitemap.js already use).
 *   2. ADMIN_RECOVERY_KEY is set, on the server only, to a long random
 *      secret of your choosing. Requests must echo it back in the
 *      "x-admin-key" header or they're rejected. This key is never sent
 *      to the browser and no client-side file references it.
 * Until both are set, this endpoint fails closed (503) and no existing
 * portfolio's counters are affected either way — current users see no
 * change in behavior.
 *
 * POST /api/recover-stats
 *   headers: { "x-admin-key": "<ADMIN_RECOVERY_KEY>" }
 *   body: { "id": "<portfolioId>", "views": 120, "messages": 4, "shares": 9 }
 *   (views/messages/shares are each optional — only the fields present in
 *   the body are changed; each must be a non-negative whole number)
 * Returns { ok: true, updated: { <field>: <newValue>, ... } } or
 * { ok: false, error: "..." }.
 *
 * AUDIT TRAIL
 * Every corrected field is recorded — old value, new value, portfolio id,
 * timestamp — in a separate `_analyticsRecoveryLog` collection, the same
 * "underscore collection, Admin SDK only" pattern api/track-stat.js
 * already uses for its rate-limit bookkeeping. A logging failure never
 * blocks the correction itself; it's a best-effort record for future
 * admin tooling to show a history of manual corrections, not a gate.
 */

var adminLib = require('./_lib/admin-app.js');
var admin = adminLib.admin;
var getAdminApp = adminLib.getAdminApp;

var COLLECTION = 'portfolios';
var RECOVERY_LOG_COLLECTION = '_analyticsRecoveryLog';
var STAT_FIELDS = ['views', 'messages', 'shares'];

function isNonNegativeInteger(value) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed.' }));
    return;
  }

  var adminKey = process.env.ADMIN_RECOVERY_KEY;
  if (!adminKey) {
    // Fails closed, not open: unreachable until an operator deliberately
    // configures a secret for it — see the header comment above.
    res.statusCode = 503;
    res.end(JSON.stringify({
      ok: false,
      error: 'Analytics recovery endpoint is not configured (missing ADMIN_RECOVERY_KEY).'
    }));
    return;
  }

  var providedKey = req.headers['x-admin-key'];
  if (!providedKey || providedKey !== adminKey) {
    res.statusCode = 401;
    res.end(JSON.stringify({ ok: false, error: 'Missing or invalid admin key.' }));
    return;
  }

  var app = getAdminApp();
  if (!app) {
    res.statusCode = 503;
    res.end(JSON.stringify({
      ok: false,
      error: 'Analytics recovery endpoint is not configured (missing FIREBASE_SERVICE_ACCOUNT_KEY).'
    }));
    return;
  }

  var body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  body = body || {};

  var id = body.id;
  if (!id || typeof id !== 'string') {
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Missing or invalid portfolio id.' }));
    return;
  }

  var updates = {};
  var invalidField = null;
  STAT_FIELDS.forEach(function (field) {
    if (!(field in body)) return;
    var value = body[field];
    if (!isNonNegativeInteger(value)) {
      invalidField = invalidField || field;
      return;
    }
    updates[field] = value;
  });

  if (invalidField) {
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Field "' + invalidField + '" must be a non-negative whole number.' }));
    return;
  }
  if (!Object.keys(updates).length) {
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Provide at least one of: views, messages, shares.' }));
    return;
  }

  var db = admin.firestore(app);

  try {
    var docRef = db.collection(COLLECTION).doc(id);
    var docSnap = await docRef.get();
    if (!docSnap.exists) {
      // Don't create a document, and don't leak whether a random ID
      // exists — just decline quietly, matching api/track-stat.js.
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: 'Portfolio not found.' }));
      return;
    }

    var before = docSnap.data() || {};
    await docRef.update(updates);

    try {
      var batch = db.batch();
      Object.keys(updates).forEach(function (field) {
        var logRef = db.collection(RECOVERY_LOG_COLLECTION).doc();
        batch.set(logRef, {
          portfolioId: id,
          field: field,
          oldValue: typeof before[field] === 'number' ? before[field] : null,
          newValue: updates[field],
          changedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      });
      await batch.commit();
    } catch (logErr) {
      // The correction itself already succeeded above; a logging hiccup
      // must never undo it or be reported back as a failure.
      console.error('[Portlio] recover-stats: failed to write audit log (correction still applied):', logErr);
    }

    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true, updated: updates }));
  } catch (err) {
    console.error('[Portlio] recover-stats failed:', err);
    res.statusCode = 500;
    res.end(JSON.stringify({ ok: false, error: 'Internal error recovering analytics counters.' }));
  }
};
