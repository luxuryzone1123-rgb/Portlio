/* ==========================================================================
   PORTLIO — CONTACT FORM SPAM PROTECTION (Cloudflare Turnstile) CONFIG
   --------------------------------------------------------------------------
   AUDIT FIX — Critical Bug #3: "The contact form has no spam protection."

   This file is entirely OPT-IN. Left as-is (SITE_KEY empty, the default),
   it does nothing: no script is fetched, no widget renders, and the
   Contact form on output.html looks and behaves exactly as it did before
   this fix — honeypot + timing + throttling (wired up in output.html's
   initContactForm()) already provide meaningful protection with zero
   visual footprint. Turnstile is the next layer up for sites that keep
   getting spam past those.

   WHY TURNSTILE, AND WHY IT'S SEPARATE FROM THOSE THREE
   Honeypot, submit-timing, and localStorage throttling are all read
   entirely client-side, in this page's own JavaScript — a spam script
   that skips output.html and calls EmailJS's send API directly (using
   the serviceId/templateId/publicKey in emailjs-config.js, which are
   necessarily public, the same way Firestore's apiKey is; see the
   Critical Bug #2 fix in firebase-config.js for the identical situation)
   never runs any of that code, so none of it applies. Turnstile is the
   one layer here that a direct-API script can't route around on its own:
   it requires solving a real, server-verified challenge, and — once
   PORTLIO_TURNSTILE_VERIFY_ENDPOINT (below) is also set — that challenge
   is checked by a server (api/verify-turnstile.js), not by JavaScript an
   attacker can just skip.

   SETUP STEPS (all optional)
     1. https://dash.cloudflare.com > Turnstile > Add widget. Any mode
        (Managed / Non-interactive / Invisible) works; "Invisible" adds
        no visible UI at all for most visitors, closest to "no UX
        change" if that matters to you.
     2. Paste the Site Key into PORTLIO_TURNSTILE_SITE_KEY below. The
        widget now renders inside the Contact form (a small, standard
        Turnstile badge) — this is the one visible change, and only
        appears once you complete this step.
     3. For real protection (not just a client-side speed bump), also
        deploy api/verify-turnstile.js with a TURNSTILE_SECRET_KEY env
        var (from the same Cloudflare dashboard page), and set
        PORTLIO_TURNSTILE_VERIFY_ENDPOINT to '/api/verify-turnstile'.
        Without this, a script could still submit a fake/expired token
        and get past the client-only check.
   ========================================================================== */
(function () {
  'use strict';

  var SITE_KEY = '0x4AAAAAAECIdAK4ZWP_Uz4B';   // <-- paste your Turnstile Site Key here to enable
  var VERIFY_ENDPOINT = '/api/verify-turnstile';             // <-- '/api/verify-turnstile' once that function is deployed

  var isConfigured = !!SITE_KEY;

  // ------------------------------------------------------------------
  // ROOT-CAUSE FIX — race condition between this script and output.html.
  // Cloudflare's api.js is fetched dynamically below (script.async = true),
  // so there is no guarantee it has finished loading — or even started —
  // by the time output.html's initContactForm() runs (which happens as
  // soon as the portfolio's Firestore data resolves, independently of
  // this script's network request). The previous version only checked
  // `if (window.turnstile) { render }` once, synchronously, with no
  // fallback: if api.js hadn't loaded yet at that exact moment, the
  // widget silently never rendered, getResponse() had nothing to return,
  // and the form permanently showed "Please complete the verification
  // above, then try again." — even though the visitor never saw a
  // widget to interact with in the first place.
  //
  // whenReady(cb) below fixes this: it calls cb() immediately if the API
  // is already loaded, or queues it to run the instant api.js's own
  // onload fires, however long that takes. output.html now always uses
  // this instead of checking window.turnstile directly, so the widget
  // renders reliably regardless of load timing.
  //
  // `render=explicit` also disables Turnstile's built-in automatic page
  // scan (which looks for `.cf-turnstile` elements on load) — the
  // `#cf-turnstile` div doesn't exist yet at that point anyway (it's
  // injected later, once portfolio data resolves), but explicit mode
  // guarantees the only render() call that will ever happen is the one
  // output.html makes itself, ruling out double-initialization entirely.
  var readyCallbacks = [];
  var apiReady = false;
  var apiLoadFailed = false;

  function whenReady(cb) {
    if (apiReady) { cb(); return; }
    readyCallbacks.push(cb);
  }

  window.PORTLIO_TURNSTILE_CONFIG = {
    siteKey: SITE_KEY,
    verifyEndpoint: VERIFY_ENDPOINT || '',
    isConfigured: isConfigured,
    whenReady: whenReady,
    // True once api.js has failed to load at all (network block, ad
    // blocker, offline) — lets output.html show an honest message
    // instead of leaving the "verify" button unusable with no
    // explanation.
    didLoadFail: function () { return apiLoadFailed; }
  };

  // Only ever fetches Cloudflare's script if a real site key is set —
  // matches the pattern analytics.js uses for gtag.js and firebase-db.js
  // uses for App Check, so a default/unconfigured deployment never makes
  // this extra network request at all.
  if (isConfigured) {
    window.portlioTurnstileOnLoad = function () {
      apiReady = true;
      var queued = readyCallbacks.slice();
      readyCallbacks.length = 0;
      queued.forEach(function (cb) { cb(); });
    };

    var script = document.createElement('script');
    // onload=portlioTurnstileOnLoad: Cloudflare calls this the moment the
    // API is actually usable, which is what apiReady above depends on —
    // more reliable than assuming the browser's script.onload fires at
    // the right time relative to Turnstile's own internal setup.
    // render=explicit: see comment above.
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=portlioTurnstileOnLoad&render=explicit';
    script.async = true;
    script.defer = true;
    script.onerror = function () {
      apiLoadFailed = true;
    };
    document.head.appendChild(script);
  }
})();
