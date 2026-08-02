/* ==========================================================================
   PORTLIO — GOOGLE ANALYTICS 4 (GA4) CONFIGURATION
   --------------------------------------------------------------------------
   AUDIT FIX — Medium Issue #2: "GA4 is using a placeholder Measurement ID."

   This is the ONLY place the GA4 Measurement ID should ever be set. It is
   intentionally separated from assets/js/analytics.js (which contains the
   loading/tracking logic and should not need to change again) — the same
   split already used for the site's other public, client-side keys:
     - assets/js/turnstile-config.js  (Cloudflare Turnstile site key)
     - assets/js/emailjs-config.js    (EmailJS service/template/public key)

   SETUP (optional)
     1. In Google Analytics: Admin > Data Streams > (your stream) to find
        your Measurement ID (format: G-XXXXXXXXXX).
     2. Paste it into MEASUREMENT_ID below.
   That's it — assets/js/analytics.js automatically picks it up and starts
   sending page views on every page that loads this file.

   Left empty (the default), GA4 stays completely inactive: no script is
   fetched, no requests are sent, and no console errors are produced. This
   file must be loaded (via <script defer>) BEFORE analytics.js in every
   page's <head>/<body> so the config below is available in time.
   ========================================================================== */
(function () {
  'use strict';

  var MEASUREMENT_ID = ''; // <-- paste your GA4 Measurement ID here, e.g. 'G-XXXXXXXXXX'

  window.PORTLIO_ANALYTICS_CONFIG = {
    measurementId: MEASUREMENT_ID,
    isConfigured: !!MEASUREMENT_ID
  };
})();
