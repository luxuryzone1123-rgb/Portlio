/**
 * assets/js/shared-utils.js — Portlio
 * -----------------------------------------------------------------------
 * AUDIT FIX — Medium #6: "Duplicate helper functions (such as
 * escapeHtml() and isHttpUrl()) exist in multiple files."
 *
 * These tiny, pure functions used to be copy-pasted verbatim into both
 * builder.html and output.html. This file is the single implementation
 * both pages now load and reuse — nothing about what each function does
 * has changed, only where it lives.
 *
 * Loaded as a plain (non-deferred, non-async) <script src="..."> tag
 * placed immediately before the page's own inline <script> block, so
 * window.PortlioSharedUtils is guaranteed to already exist by the time
 * that inline code runs and reads it.
 */
(function (window) {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function isHttpUrl(url) {
    return /^https?:\/\//i.test(url || '');
  }

  // Only ever emit http(s) links into innerHTML, even if a pasted-JSON
  // value or free-typed field contains something else.
  function safeUrl(url) {
    return isHttpUrl(url) ? escapeHtml(url) : '#';
  }

  // Profile photo can be either a normal http(s) URL or a base64 data URL
  // produced by the file-upload control — accept both, nothing else.
  function isImageSrc(url) {
    return isHttpUrl(url) || /^data:image\//i.test(url || '');
  }

  window.PortlioSharedUtils = {
    escapeHtml: escapeHtml,
    isHttpUrl: isHttpUrl,
    safeUrl: safeUrl,
    isImageSrc: isImageSrc
  };
})(window);
