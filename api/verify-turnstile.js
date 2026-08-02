/**
 * api/verify-turnstile.js — Portlio
 * -----------------------------------------------------------------------
 * AUDIT FIX — Critical Bug #3: "The contact form has no spam protection."
 * See the header comment in assets/js/turnstile-config.js for the full
 * writeup of why this exists.
 *
 * The Contact form's honeypot, submit-timing, and localStorage throttling
 * (see initContactForm() in output.html) are all read entirely in the
 * browser, so they only ever apply to someone actually using the form. A
 * script that skips output.html and calls EmailJS's send API directly
 * (using the public serviceId/templateId/publicKey in
 * assets/js/emailjs-config.js) never runs any of that JavaScript, and a
 * Turnstile widget checked only client-side has the same problem — a
 * script could just fabricate a token value and the page-side check
 * would have no way to know it's fake. This endpoint is what actually
 * closes that gap: it takes the token the browser got from solving the
 * real Turnstile challenge and asks Cloudflare's own server whether it's
 * genuine, which is not something a script can fake.
 *
 * NOT ACTIVE BY DEFAULT. Deploying this file changes nothing on its own:
 *   1. Get a Turnstile Secret Key (Cloudflare dashboard > Turnstile > your
 *      widget) and set it as a TURNSTILE_SECRET_KEY env var on this
 *      Vercel project. Keep this secret server-side only — never put it
 *      in turnstile-config.js or any other browser-loaded file.
 *   2. Set PORTLIO_TURNSTILE_VERIFY_ENDPOINT = '/api/verify-turnstile' in
 *      assets/js/turnstile-config.js (alongside a real site key).
 * Until both are done, and even if this file is deployed, the Contact
 * form never calls it (see initContactForm() — the endpoint is only used
 * when turnstileCfg.verifyEndpoint is set), so nothing about the form's
 * existing behavior changes.
 *
 * POST /api/verify-turnstile   body: { "token": "<turnstile response>" }
 * Returns { ok: true } or { ok: false, error: "..." }.
 */

var VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed.' }));
    return;
  }

  var secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    // Fails closed, not open: an unconfigured-but-deployed endpoint must
    // never rubber-stamp submissions as verified.
    res.statusCode = 503;
    res.end(JSON.stringify({ ok: false, error: 'Turnstile verification is not configured (missing TURNSTILE_SECRET_KEY).' }));
    return;
  }

  var body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  var token = body && body.token;
  if (!token || typeof token !== 'string') {
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Missing verification token.' }));
    return;
  }

  try {
    var params = new URLSearchParams();
    params.set('secret', secret);
    params.set('response', token);
    var ip = req.headers['x-forwarded-for'];
    if (ip) params.set('remoteip', String(ip).split(',')[0].trim());

    var verifyRes = await fetch(VERIFY_URL, { method: 'POST', body: params });
    var verifyBody = await verifyRes.json();

    if (!verifyBody.success) {
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: false, error: 'Verification failed.' }));
      return;
    }

    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true }));
  } catch (err) {
    console.error('[Portlio] verify-turnstile failed:', err);
    res.statusCode = 500;
    res.end(JSON.stringify({ ok: false, error: 'Internal error verifying submission.' }));
  }
};
