/* ==========================================================================
   PORTLIO — CONTACT FORM (EmailJS) CONFIGURATION
   --------------------------------------------------------------------------
   Powers the "Send Message" form in every published portfolio's Contact
   section (see output.html — buildContact() / initContactForm()). Uses
   EmailJS (https://www.emailjs.com) so a visitor can email a portfolio
   owner directly from the page, with no custom backend or server-side
   code required.

   ONE shared EmailJS account powers every portfolio Portlio publishes.
   The destination address is NOT hardcoded here — the code always sends
   a `to_email` param set to *that specific portfolio owner's* own email
   address (see output.html: buildContact() reads it from the portfolio's
   Firestore document, initContactForm() sends it as `to_email`).

   ⚠️ THIS ALONE IS NOT ENOUGH. EmailJS templates have their OWN, separate
   "To Email" recipient field, configured in the EmailJS dashboard (Email
   Templates > [your template] > Settings), and THAT field — not the
   template body — decides who actually receives the email. If it's set
   to a fixed address (or left as your account's default), EVERY message
   from EVERY portfolio will go to that one address, no matter what
   `to_email` value this code sends. This is the single most common cause
   of "it always emails me instead of the portfolio owner."
   To fix it: open your template in the EmailJS dashboard, and set its
   "To Email" field to exactly: {{to_email}} — then Save. Do the same
   check for "Reply To" if you want replies to go to the visitor
   (set it to {{email}}).

   This file is loaded (via <script defer>) immediately AFTER the EmailJS
   SDK script tag in output.html, so `window.emailjs` already exists by
   the time this file runs — that's what makes the emailjs.init() call
   below safe to do right here, once, for the whole page.
   ========================================================================== */
(function () {
  'use strict';

  var SERVICE_ID = 'selrvice_hktx4t';
  var TEMPLATE_ID = 'template_zdy8wqt';
  var PUBLIC_KEY = 'K_n0zF17UUndFCVRp';

  var isConfigured = [SERVICE_ID, TEMPLATE_ID, PUBLIC_KEY].every(function (value) {
    return value && value.indexOf('YOUR_EMAILJS_') === -1;
  });

  // Initialize the SDK once, globally, using the Public Key — required by
  // the official EmailJS SDK before any emailjs.send() call.
  if (isConfigured && window.emailjs && typeof window.emailjs.init === 'function') {
    window.emailjs.init({ publicKey: PUBLIC_KEY });
  }

  window.PORTLIO_EMAILJS_CONFIG = {
    serviceId: SERVICE_ID,
    templateId: TEMPLATE_ID,
    publicKey: PUBLIC_KEY,
    isConfigured: isConfigured
  };
})();
