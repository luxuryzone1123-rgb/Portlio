/**
 * api/_lib/shared-utils.js — Portlio
 * -----------------------------------------------------------------------
 * AUDIT FIX — Medium #6: "Duplicate helper functions (such as
 * escapeHtml() and isHttpUrl()) exist in multiple files."
 *
 * Single implementation of the tiny pure functions that used to be
 * copy-pasted into both api/portfolio-meta.js and api/og-image.js.
 * Behavior is unchanged — only the location moved.
 *
 * Lives in an underscore-prefixed folder (api/_lib) on purpose: Vercel's
 * file-based routing skips folders whose name starts with "_", so this
 * file is never turned into a public /api/... endpoint of its own — it's
 * only ever reachable via require() from the real serverless functions
 * in api/.
 */

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function isHttpUrl(url) {
  return /^https?:\/\//i.test(url || '');
}

// Profile photo can be a normal http(s) URL or a base64 data URL produced
// by the builder's file-upload control — accept both.
function isImageSrc(url) {
  return isHttpUrl(url) || /^data:image\//i.test(url || '');
}

module.exports = {
  escapeHtml: escapeHtml,
  isHttpUrl: isHttpUrl,
  isImageSrc: isImageSrc
};
