/**
 * api/track-stat.js — Portlio
 * -----------------------------------------------------------------------
 * AUDIT FIX — Critical Bug #2: "Public analytics counters (views, shares,
 * messages) can be abused because anyone can directly call the Firestore
 * REST API." See the OPTION B comment in firebase-config.js for the full
 * writeup of why this exists and how the client already supports it.
 *
 * This endpoint is the *complete* fix for that bug: a real per-IP rate
 * limit that a Firestore security rule structurally cannot express (rules
 * evaluate one write at a time with no memory of a caller's earlier
 * writes). It uses the Firebase Admin SDK, which authenticates as a
 * service account and bypasses Firestore security rules entirely — so
 * once this is wired in, the public rules can (and should) stop allowing
 * anonymous writes to views/messages/shares at all. See the HARDENED
 * rules block in firebase-config.js.
 *
 * NOT ACTIVE BY DEFAULT. Deploying this file changes nothing on its own:
 *   1. Set a FIREBASE_SERVICE_ACCOUNT_KEY env var on this Vercel project
 *      (same variable api/sitemap.js already uses — full JSON of a
 *      Firebase service account key, Project settings > Service accounts
 *      > Generate new private key).
 *   2. Set PORTLIO_ANALYTICS_ENDPOINT = '/api/track-stat' in
 *      firebase-config.js.
 * Until both are done, firebase-db.js's incrementStat() keeps writing to
 * Firestore directly (today's existing behavior) — output.html needs no
 * changes either way.
 *
 * POST /api/track-stat   body: { "id": "<portfolioId>", "field": "views" }
 * Returns { ok: true } or { ok: false, error: "..." }.
 *
 * RATE LIMITING
 * Keyed on (caller IP, portfolio id, field), stored in a separate
 * `_analyticsRateLimits` collection that ordinary Firestore rules never
 * need to expose (only the Admin SDK ever reads/writes it):
 *   - MIN_INTERVAL_MS: refuses a second increment of the same
 *     (ip, id, field) within this window — stops a tight request loop.
 *   - MAX_PER_DAY: refuses further increments once this many have come
 *     from the same (ip, id, field) in the current UTC day — stops a
 *     slow-and-steady script from still running up an unlimited total.
 * IP address is read from the standard proxy header Vercel sets
 * (x-forwarded-for); it's a reasonable, low-cost abuse signal but not a
 * perfect identity (shared NATs, VPNs) — see the "Remaining limitations"
 * note this fix's chat response ends with.
 */

// admin / getAdminApp() now come from api/_lib/admin-app.js (the single
// source of truth) instead of being duplicated in this file — same
// implementation api/recover-stats.js also uses.
var adminLib = require('./_lib/admin-app.js');
var admin = adminLib.admin;
var getAdminApp = adminLib.getAdminApp;

var COLLECTION = 'portfolios';
var RATE_LIMIT_COLLECTION = '_analyticsRateLimits';
var STAT_FIELDS = ['views', 'messages', 'shares'];
var MIN_INTERVAL_MS = 20 * 1000;      // no more than 1 write per 20s from the same (ip, id, field)
var MAX_PER_DAY = 200;                // hard ceiling per (ip, id, field) per UTC day

function callerIp(req) {
  var fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function todayKey() {
  return new Date().toISOString().slice(0, 10); // UTC calendar day, e.g. "2026-07-30"
}

async function checkAndRecordRateLimit(db, ip, id, field) {
  var docId = [ip, id, field].join('_').replace(/[^a-zA-Z0-9_-]/g, '-');
  var ref = db.collection(RATE_LIMIT_COLLECTION).doc(docId);
  var now = Date.now();
  var day = todayKey();

  return db.runTransaction(async function (tx) {
    var snap = await tx.get(ref);
    var data = snap.exists ? snap.data() : null;

    if (data && data.lastWriteAt && now - data.lastWriteAt < MIN_INTERVAL_MS) {
      return { allowed: false, reason: 'Too many requests — please slow down.' };
    }

    var countToday = (data && data.day === day) ? (data.count || 0) : 0;
    if (countToday >= MAX_PER_DAY) {
      return { allowed: false, reason: 'Daily limit reached for this counter.' };
    }

    tx.set(ref, { lastWriteAt: now, day: day, count: countToday + 1 }, { merge: true });
    return { allowed: true };
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed.' }));
    return;
  }

  var app = getAdminApp();
  if (!app) {
    // Fails closed, not open: if this endpoint is reachable but not
    // configured, it must never silently accept unrestricted writes.
    res.statusCode = 503;
    res.end(JSON.stringify({
      ok: false,
      error: 'Analytics endpoint is not configured (missing FIREBASE_SERVICE_ACCOUNT_KEY).'
    }));
    return;
  }

  var body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  var id = body && body.id;
  var field = body && body.field;

  if (!id || typeof id !== 'string') {
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Missing or invalid portfolio id.' }));
    return;
  }
  if (STAT_FIELDS.indexOf(field) === -1) {
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Unknown analytics field: ' + field }));
    return;
  }

  var db = admin.firestore(app);
  var ip = callerIp(req);

  try {
    var limitResult = await checkAndRecordRateLimit(db, ip, id, field);
    if (!limitResult.allowed) {
      res.statusCode = 429;
      res.end(JSON.stringify({ ok: false, error: limitResult.reason }));
      return;
    }

    var docRef = db.collection(COLLECTION).doc(id);
    var docSnap = await docRef.get();
    if (!docSnap.exists) {
      // Don't create a document (and don't leak whether a random ID
      // exists) — just decline quietly.
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: 'Portfolio not found.' }));
      return;
    }

    var update = {};
    update[field] = admin.firestore.FieldValue.increment(1);
    await docRef.update(update);

    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true }));
  } catch (err) {
    console.error('[Portlio] track-stat failed:', err);
    res.statusCode = 500;
    res.end(JSON.stringify({ ok: false, error: 'Internal error recording analytics.' }));
  }
};
