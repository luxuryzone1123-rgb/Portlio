/**
 * Portlio — shared Auth UI helpers
 * -----------------------------------------------------------------------
 * Small, dependency-free helpers reused by login.html / signup.html /
 * forgot-password.html / reset-password.html, and by the user-menu that
 * gets injected into builder.html and index.html once someone is signed
 * in. Ripple + toast markup/behavior intentionally mirror the ones
 * already defined inline in builder.html, so a toast looks identical
 * everywhere in the product.
 */
(function () {
  'use strict';

  function qs(sel, ctx) { return (ctx || document).querySelector(sel); }
  function qsa(sel, ctx) { return Array.from((ctx || document).querySelectorAll(sel)); }
  function createEl(tag, cls) { var el = document.createElement(tag); if (cls) el.className = cls; return el; }

  /* ------------------------------------------------------------------
     Ripple — identical behavior to builder.html's initRipple()
     ------------------------------------------------------------------ */
  function initRipple() {
    document.addEventListener('click', function (e) {
      var target = e.target.closest('.btn, [data-ripple]');
      if (!target || target.disabled) return;

      var rect = target.getBoundingClientRect();
      var size = Math.max(rect.width, rect.height);
      var ripple = createEl('span', 'ripple');
      ripple.style.width = ripple.style.height = size + 'px';
      ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
      ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';

      var prevPosition = getComputedStyle(target).position;
      if (prevPosition === 'static') target.style.position = 'relative';
      target.appendChild(ripple);
      ripple.addEventListener('animationend', function () { ripple.remove(); });
    });
  }

  /* ------------------------------------------------------------------
     Toasts — identical markup/CSS classes to builder.html's toast system
     ------------------------------------------------------------------ */
  var ToastIcons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>'
  };

  function initToastSystem() {
    var container = qs('.toast-container');
    if (!container) {
      container = createEl('div', 'toast-container');
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('role', 'status');
      document.body.appendChild(container);
    }

    function show(opts) {
      opts = opts || {};
      var type = opts.type || 'info';
      var title = opts.title || '';
      var message = opts.message || '';
      var duration = opts.duration != null ? opts.duration : 4500;

      var toast = createEl('div', 'toast toast-' + type);
      toast.innerHTML =
        (ToastIcons[type] || ToastIcons.info) +
        '<div class="toast-content">' +
          (title ? '<div class="toast-title"></div>' : '') +
          (message ? '<div class="toast-message"></div>' : '') +
        '</div>' +
        '<button class="toast-close" aria-label="Dismiss notification" type="button">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button>';

      if (title) qs('.toast-title', toast).textContent = title;
      if (message) qs('.toast-message', toast).textContent = message;

      container.appendChild(toast);

      function dismiss() {
        toast.classList.add('is-leaving');
        toast.addEventListener('animationend', function () { toast.remove(); }, { once: true });
      }
      qs('.toast-close', toast).addEventListener('click', dismiss);
      if (duration > 0) setTimeout(dismiss, duration);
      return { dismiss: dismiss };
    }

    window.PortlioToast = { show: show };
  }

  /* ------------------------------------------------------------------
     Password visibility toggle
     Markup: <div class="password-field"><input class="input" .../>
               <button type="button" class="password-toggle" data-toggle-password>
                 <svg class="icon-show">...</svg><svg class="icon-hide">...</svg>
               </button></div>
     ------------------------------------------------------------------ */
  function initPasswordToggles() {
    qsa('[data-toggle-password]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var field = btn.closest('.password-field');
        var input = field && qs('input', field);
        if (!input) return;
        var showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        btn.classList.toggle('is-visible', !showing);
        btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      });
    });
  }

  /* ------------------------------------------------------------------
     Password strength meter
     Markup: <div class="pw-strength" data-strength-for="password-input-id">
               <div class="pw-strength-track">
                 <span class="pw-strength-seg"></span> x4
               </div>
               <div class="pw-strength-label"></div>
             </div>
     ------------------------------------------------------------------ */
  function scorePassword(pw) {
    if (!pw) return 0;
    var score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    return Math.min(score, 4);
  }

  var STRENGTH_LABELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];

  function initPasswordStrength() {
    qsa('[data-strength-for]').forEach(function (meter) {
      var input = document.getElementById(meter.getAttribute('data-strength-for'));
      if (!input) return;
      var label = qs('.pw-strength-label', meter);

      function update() {
        var score = scorePassword(input.value);
        meter.setAttribute('data-level', input.value ? score : 0);
        if (label) label.textContent = input.value ? STRENGTH_LABELS[score] : '';
      }
      input.addEventListener('input', update);
      update();
    });
  }

  /* ------------------------------------------------------------------
     Field validation helpers
     ------------------------------------------------------------------ */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function setFieldState(fieldEl, state, message) {
    fieldEl.classList.remove('is-error', 'is-success');
    if (state) fieldEl.classList.add(state === 'error' ? 'is-error' : 'is-success');
    var hint = qs('.field-hint', fieldEl);
    if (hint) hint.textContent = message || hint.getAttribute('data-default-hint') || '';
  }

  function clearFieldState(fieldEl) {
    fieldEl.classList.remove('is-error', 'is-success');
    var hint = qs('.field-hint', fieldEl);
    if (hint) hint.textContent = hint.getAttribute('data-default-hint') || '';
  }

  window.PortlioAuthUI = {
    qs: qs,
    qsa: qsa,
    initRipple: initRipple,
    initToastSystem: initToastSystem,
    initPasswordToggles: initPasswordToggles,
    initPasswordStrength: initPasswordStrength,
    scorePassword: scorePassword,
    isValidEmail: function (v) { return EMAIL_RE.test(String(v || '').trim()); },
    setFieldState: setFieldState,
    clearFieldState: clearFieldState
  };

  document.addEventListener('DOMContentLoaded', function () {
    initRipple();
    initToastSystem();
    initPasswordToggles();
    initPasswordStrength();
  });
})();
