/**
 * Portlio — injectable user-menu widget
 * -----------------------------------------------------------------------
 * Mounts a small auth-aware widget into an existing empty container
 * (e.g. <div id="portlio-auth-slot"></div>) already sitting inside
 * index.html's or builder.html's navbar — without touching anything
 * else already in that navbar.
 *
 * Usage (after firebase-auth.js has loaded):
 *   PortlioUserMenu.mount('#portlio-auth-slot', {
 *     onLogoutRedirect: 'index.html'   // where to send the user after logout
 *   });
 *
 * Requires window.PortlioAuth (assets/js/firebase-auth.js) to be present.
 */
(function () {
  'use strict';

  function initials(name, email) {
    var source = (name || '').trim();
    if (source) {
      var parts = source.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return source.slice(0, 2).toUpperCase();
    }
    return ((email || '?')[0] || '?').toUpperCase();
  }

  function render(container, user, opts) {
    container.innerHTML = '';

    if (!user) {
      if (opts.hideWhenSignedOut) return;
      var wrap = document.createElement('div');
      wrap.className = 'portlio-auth-links';
      wrap.innerHTML =
        '<a href="login.html" class="btn btn-ghost btn-sm">Log In</a>' +
        '<a href="signup.html" class="btn btn-outline btn-sm">Sign Up</a>';
      container.appendChild(wrap);
      return;
    }

    var name = user.displayName || (user.email || '').split('@')[0];
    var email = user.email || '';
    var photo = user.photoURL || '';

    var menu = document.createElement('div');
    menu.className = 'portlio-user-menu';
    menu.innerHTML =
      '<button type="button" class="portlio-user-trigger" data-user-trigger aria-haspopup="true" aria-expanded="false">' +
        '<span class="portlio-user-avatar">' + (photo ? '<img src="' + photo + '" alt="" />' : initials(user.displayName, email)) + '</span>' +
        '<span class="portlio-user-name">' + name + '</span>' +
        '<svg class="portlio-user-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>' +
      '</button>' +
      '<div class="portlio-user-dropdown" data-user-dropdown role="menu">' +
        '<div class="portlio-user-dropdown-head">' +
          '<div class="portlio-user-dropdown-name">' + name + '</div>' +
          '<div class="portlio-user-dropdown-email">' + email + '</div>' +
        '</div>' +
        '<button type="button" class="portlio-user-dropdown-item" data-user-account role="menuitem">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/></svg>' +
          'My Account' +
        '</button>' +
        '<button type="button" class="portlio-user-dropdown-item is-danger" data-user-logout role="menuitem">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>' +
          'Logout' +
        '</button>' +
      '</div>';
    container.appendChild(menu);

    var trigger = menu.querySelector('[data-user-trigger]');
    var dropdown = menu.querySelector('[data-user-dropdown]');

    function close() {
      dropdown.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
    }
    function toggle() {
      var isOpen = dropdown.classList.toggle('is-open');
      trigger.setAttribute('aria-expanded', String(isOpen));
    }

    trigger.addEventListener('click', function (e) { e.stopPropagation(); toggle(); });
    document.addEventListener('click', function (e) { if (!menu.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

    menu.querySelector('[data-user-account]').addEventListener('click', function () {
      window.location.href = 'dashboard.html';
    });

    menu.querySelector('[data-user-logout]').addEventListener('click', function () {
      var btn = menu.querySelector('[data-user-logout]');
      btn.disabled = true;
      window.PortlioAuth.logOut().then(function () {
        window.location.href = opts.onLogoutRedirect || 'index.html';
      });
    });
  }

  function mount(selector, opts) {
    opts = opts || {};
    var container = document.querySelector(selector);
    if (!container) return;

    function onReady() {
      if (!window.PortlioAuth) return;
      window.PortlioAuth.onChange(function (user) {
        render(container, user, opts);
      });
    }

    if (window.PortlioAuth) onReady();
    else window.addEventListener('portlio-auth-ready', onReady, { once: true });
  }

  window.PortlioUserMenu = { mount: mount };
})();
