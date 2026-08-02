/* ==========================================================================
   PORTLIO — GOOGLE ANALYTICS 4 (GA4) INTEGRATION
   --------------------------------------------------------------------------
   Loads GA4 asynchronously (no render-blocking), tracks page views
   automatically on every page that includes this file, and tracks clicks
   on key conversion buttons tagged with a `data-ga-event` attribute.

   HOW TO USE ON A NEW BUTTON
   --------------------------------------------------------------------------
   Add these attributes to any element you want tracked — no JS changes
   needed:
     data-ga-event="some_event_name"   (required — the GA4 event name)
     data-ga-label="Where it lives"    (optional — defaults to link text)
     data-ga-category="engagement"     (optional — defaults to "engagement")

   Example:
     <a href="templates.html" data-ga-event="build_portfolio_click"
        data-ga-label="Hero">Build My Portfolio</a>
   ========================================================================== */

(function () {
  'use strict';

  // ------------------------------------------------------------------------
  // 1. GA4 MEASUREMENT ID
  //    Read from assets/js/analytics-config.js (loaded just before this
  //    file) — that's the only file you ever need to touch to turn GA4 on.
  // ------------------------------------------------------------------------
  var config = window.PORTLIO_ANALYTICS_CONFIG || {};
  var GA_MEASUREMENT_ID = config.measurementId || '';

  // Don't load anything (and don't touch the network) until a real ID is
  // configured. Keeps local/dev environments clean and avoids console errors.
  var isConfigured = !!config.isConfigured && !!GA_MEASUREMENT_ID;

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = window.gtag || gtag;

  // ------------------------------------------------------------------------
  // 2. LOAD gtag.js ASYNCHRONOUSLY
  //    A dynamically-injected <script async> never blocks page rendering.
  // ------------------------------------------------------------------------
  function loadGtagScript() {
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_MEASUREMENT_ID;
    document.head.appendChild(script);
  }

  // ------------------------------------------------------------------------
  // 3. INITIALIZE + AUTOMATIC PAGE VIEW TRACKING
  //    gtag('config', ...) sends a page_view event by default — every page
  //    that loads this script is tracked automatically, no extra code.
  // ------------------------------------------------------------------------
  function initGA() {
    loadGtagScript();
    gtag('js', new Date());
    gtag('config', GA_MEASUREMENT_ID);
  }

  // ------------------------------------------------------------------------
  // 4. BUTTON CLICK TRACKING (event delegation — one listener, lightweight)
  //    Fires for any current or future element with a data-ga-event
  //    attribute: Build Portfolio, View Live Demo, Subscribe, etc.
  // ------------------------------------------------------------------------
  function initClickTracking() {
    document.addEventListener('click', function (e) {
      var el = e.target.closest('[data-ga-event]');
      if (!el) return;

      gtag('event', el.getAttribute('data-ga-event'), {
        event_category: el.getAttribute('data-ga-category') || 'engagement',
        event_label: el.getAttribute('data-ga-label') || el.textContent.trim(),
      });
    });
  }

  if (isConfigured) {
    initGA();
  }
  // Click tracking is wired up regardless of a configured ID so that adding
  // the real Measurement ID later "just works" with zero other changes.
  initClickTracking();
})();
